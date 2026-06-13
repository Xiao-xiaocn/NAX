/**
 * AI Autocomplete API Routes — Cloudflare Workers + D1 Edition
 * ───────────────────────────────────────────────────────────
 * AI-powered link field completion using OpenAI-compatible API.
 * Requires auth + can_use_ai permission. Rate limited per user (5 req/min).
 */

import { Hono } from 'hono'
import { requireAuth } from '../middleware/auth.js'

const router = new Hono()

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
// Workers may reuse the same isolate, so setInterval is appropriate
setInterval(() => {
  const now = Date.now()
  for (const [key, val] of rateLimitMap) {
    if (now > val.resetAt) rateLimitMap.delete(key)
  }
}, 300_000)

// ── AI config loader ─────────────────────────────

async function loadAIConfig(db) {
  const rows = await db
    .prepare(
      `SELECT setting_key, setting_value FROM settings WHERE setting_key IN (
        'ai_provider', 'ai_api_key', 'ai_api_base', 'ai_model', 'ai_autocomplete_enabled'
      )`
    )
    .all()

  const cfg = {}
  if (rows.results) {
    for (const r of rows.results) {
      cfg[r.setting_key] = r.setting_value
    }
  }

  return {
    enabled: cfg.ai_autocomplete_enabled === 'true',
    provider: cfg.ai_provider || 'deepseek',
    apiKey: cfg.ai_api_key || '',
    apiBase: cfg.ai_api_base || 'https://api.deepseek.com',
    model: cfg.ai_model || 'deepseek-v4-flash',
  }
}

// ── SSRF-safe URL normalization ──────────────────

// Private / reserved IP ranges that must never be targeted
const BLOCKED_HOST_PATTERNS = [
  /^127\./,                    // loopback
  /^10\./,                     // class A private
  /^172\.(1[6-9]|2\d|3[01])\./, // class B private
  /^192\.168\./,               // class C private
  /^169\.254\./,               // link-local
  /^0\.0\.0\.0$/,
  /^localhost$/i,
  /^\[?::1\]?$/,
  /^\[?fc00:/i,                // IPv6 unique local
  /^\[?fe80:/i,                // IPv6 link-local
]

function isBlockedHost(hostname) {
  return BLOCKED_HOST_PATTERNS.some(p => p.test(hostname))
}

function normalizeBaseURL(base) {
  let url = base.trim().replace(/\/+$/, '')

  // Require HTTPS
  if (!/^https:\/\//i.test(url)) {
    throw new Error('AI API Base URL 必须使用 HTTPS 协议')
  }

  // Parse and validate hostname
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('AI API Base URL 格式无效')
  }

  if (isBlockedHost(parsed.hostname)) {
    throw new Error('AI API Base URL 不允许指向内网地址')
  }

  if (!url.endsWith('/v1')) {
    url += '/v1'
  }
  return url
}

// ── POST /api/ai/autocomplete ────────────────────

router.post('/autocomplete', requireAuth, async (c) => {
  try {
    const currentUser = c.get('user')
    const db = c.env.DB

    // 0. Verify can_use_ai from database (not trusting JWT)
    const userRow = await db
      .prepare('SELECT can_use_ai FROM users WHERE id = ?')
      .bind(currentUser.id)
      .first()

    if (!userRow || !userRow.can_use_ai) {
      return c.json({ error: '您的 AI 使用权限已被管理员关闭' }, 403)
    }

    // 0.5 Rate limit check
    const rateCheck = checkRateLimit(currentUser.id)
    if (!rateCheck.allowed) {
      return c.json(
        { error: `请求过于频繁，请 ${rateCheck.retryAfter} 秒后重试` },
        429,
        { 'Retry-After': String(rateCheck.retryAfter) }
      )
    }

    // 1. Load config from DB
    const config = await loadAIConfig(db)
    if (!config.enabled) {
      return c.json({ error: 'AI 补全功能未开启' }, 403)
    }
    if (!config.apiKey) {
      return c.json({ error: '未配置 AI API Key，请在管理面板 AI 设置中配置' }, 500)
    }

    // 2. Build prompt from provided fields
    const body = await c.req.json()
    const { link_id, title, url, categories } = body

    if (!link_id && !title && !url) {
      return c.json({
        error: '请至少填写链接ID、标题或URL中的一项',
      }, 400)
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
      apiBase = normalizeBaseURL(config.apiBase)
    } catch (err) {
      return c.json({ error: err.message }, 500)
    }

    const response = await fetch(`${apiBase}/chat/completions`, {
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
    })

    if (!response.ok) {
      const errText = await response.text()
      console.error(`[ai/autocomplete] ${config.provider} API error:`, response.status, errText)
      return c.json({ error: `AI 服务请求失败 (${response.status})，请检查 API 配置` }, 502)
    }

    const data = await response.json()
    const content = data.choices?.[0]?.message?.content

    if (!content) {
      console.error('[ai/autocomplete] Empty response from AI provider')
      return c.json({ error: 'AI 返回为空，请重试' }, 502)
    }

    // 4. Parse JSON response
    let result
    try {
      result = JSON.parse(content)
    } catch {
      // Try extracting from markdown code block
      const match = content.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/)
      if (match) {
        try {
          result = JSON.parse(match[1])
        } catch {
          return c.json({ error: 'AI 返回格式异常，请重试' }, 502)
        }
      } else {
        return c.json({ error: 'AI 返回格式异常，请重试' }, 502)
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

    return c.json({ suggestion, model: config.model, provider: config.provider })
  } catch (err) {
    console.error('[ai/autocomplete]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

export default router
