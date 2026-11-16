import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { loadAIConfig, normalizeBaseURL } from '../services/ai.js'
import pool from '../db.js'

const router = Router()

// ── Rate limiter (per-user, in-memory) ──────────

const rateLimitMap = new Map()   // userId → { count, resetAt }
const RATE_LIMIT = 5             // max requests
const RATE_WINDOW = 60_000       // per 60 seconds

function checkRateLimit(userId) {
  const now = Date.now()
  let entry = rateLimitMap.get(userId)
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_WINDOW }
    rateLimitMap.set(userId, entry)
  }
  if (entry.count >= RATE_LIMIT) {
    return { allowed: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) }
  }
  entry.count++
  return { allowed: true }
}

// Clean up expired entries every 5 minutes
setInterval(() => {
  const now = Date.now()
  for (const [key, val] of rateLimitMap) {
    if (now > val.resetAt) rateLimitMap.delete(key)
  }
}, 300_000)

// ── POST /api/ai/autocomplete ────────────────────

router.post('/autocomplete', requireAuth, async (req, res) => {
  try {
    // 0. Verify can_use_ai from database (not trusting JWT)
    const [userRows] = await pool.query(
      'SELECT can_use_ai FROM users WHERE id = ?',
      [req.user.id]
    )
    if (userRows.length === 0 || !userRows[0].can_use_ai) {
      return res.status(403).json({ error: '您的 AI 使用权限已被管理员关闭' })
    }

    // 0.5 Rate limit check
    const rateCheck = checkRateLimit(req.user.id)
    if (!rateCheck.allowed) {
      res.set('Retry-After', String(rateCheck.retryAfter))
      return res.status(429).json({
        error: `请求过于频繁，请 ${rateCheck.retryAfter} 秒后重试`,
      })
    }

    // 1. Load config from DB
    const config = await loadAIConfig()
    if (!config.enabled) {
      return res.status(403).json({ error: 'AI 补全功能未开启' })
    }
    if (!config.apiKey) {
      return res.status(500).json({ error: '未配置 AI API Key，请在管理面板 AI 设置中配置' })
    }

    // 2. Build prompt from provided fields
    const { link_id, title, url, categories } = req.body || {}

    if (![link_id, title, url].some(v => typeof v === 'string' && v.trim())) {
      return res.status(400).json({
        error: '请至少填写链接ID、标题或URL中的一项',
      })
    }

    const categoryList = (Array.isArray(categories) && categories.length > 0)
      ? categories.map(c => c.id || c).join(', ')
      : '任意合适分类'

    const given = []
    if (link_id) given.push(`ID: ${link_id}`)
    if (title) given.push(`标题: ${title}`)
    if (url) given.push(`URL: ${url}`)

    const systemPrompt = `你是一个导航站链接信息补全助手。用户会提供链接的部分信息（ID、标题、URL中的一项或多项），你需要补全剩余字段。

请返回严格JSON格式（不要markdown代码块），包含以下字段：
{
  "id": "英文小写+数字+连字符的简短ID，如 github, chatgpt, vscode",
  "title": "链接显示标题（中文）",
  "url": "完整URL（包含https://）",
  "description": "简短中文描述（20-80字）",
  "tags": ["标签1", "标签2", "标签3"],
  "category_id": "${categoryList}"
}

规则：
- 已有值的字段可以返回相同值或改进值
- ID必须是小写英文，使用连字符分隔，长度5-30字符
- URL必须是有效可访问的网址
- 标签3-5个，使用中文
- 分类从给定列表中选最合适的
- 如果是知名网站，URL要准确`

    const userPrompt = `已知信息：
${given.join('\n')}

可用分类：${categoryList}

请补全链接的完整信息。`

    // 3. Call AI provider (SSRF-protected, HTTPS-enforced)
    let apiBase
    try {
      apiBase = await normalizeBaseURL(config.apiBase)
    } catch (err) {
      return res.status(500).json({ error: err.message })
    }

    let response
    try {
      response = await fetch(`${apiBase}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 1024,
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(30000),
        redirect: 'manual',
      })
    } catch (err) {
      return res.status(502).json({
        error: `无法连接 AI 服务：${err.name === 'TimeoutError' ? '请求超时（30s）' : err.message}`,
      })
    }

    if (response.status >= 300 && response.status < 400) {
      return res.status(502).json({ error: 'AI 服务返回重定向，已拒绝（SSRF 防护）' })
    }

    if (!response.ok) {
      const errText = await response.text()
      console.error(`[ai/autocomplete] ${config.provider} API error:`, response.status, errText)
      return res.status(502).json({ error: `AI 服务请求失败 (${response.status})，请检查 API 配置` })
    }

    const data = await response.json()
    const content = data.choices?.[0]?.message?.content

    if (!content) {
      console.error('[ai/autocomplete] Empty response from AI provider')
      return res.status(502).json({ error: 'AI 返回为空，请重试' })
    }

    // 4. Parse JSON response
    let result
    try {
      result = JSON.parse(content)
    } catch {
      const match = content.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/)
      if (match) {
        try { result = JSON.parse(match[1]) } catch {
          return res.status(502).json({ error: 'AI 返回格式异常，请重试' })
        }
      } else {
        return res.status(502).json({ error: 'AI 返回格式异常，请重试' })
      }
    }

    // 5. Validate and sanitize
    const suggestion = {
      id: result.id || '',
      title: result.title || '',
      url: result.url || '',
      description: result.description || '',
      tags: Array.isArray(result.tags) ? result.tags : [],
      category_id: result.category_id || '',
    }

    res.json({ suggestion, model: config.model, provider: config.provider })
  } catch (err) {
    console.error('[ai/autocomplete]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

export default router
