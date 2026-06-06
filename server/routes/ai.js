import { Router } from 'express'
import pool from '../db.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

/**
 * Load AI configuration from settings table.
 * Returns defaults if nothing is configured.
 */
async function loadAIConfig() {
  const [rows] = await pool.query(
    "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('ai_provider', 'ai_api_key', 'ai_api_base', 'ai_model', 'ai_autocomplete_enabled')"
  )
  const cfg = {}
  for (const r of rows) {
    cfg[r.setting_key] = r.setting_value
  }
  return {
    enabled: cfg.ai_autocomplete_enabled === 'true',
    provider: cfg.ai_provider || 'deepseek',
    apiKey: cfg.ai_api_key || '',
    apiBase: cfg.ai_api_base || 'https://api.deepseek.com',
    model: cfg.ai_model || 'deepseek-v4-flash',
  }
}

/**
 * Normalize the API base URL to include /v1 if not present.
 * OpenAI-compatible endpoints all use /v1/chat/completions.
 */
function normalizeBaseURL(base) {
  let url = base.trim().replace(/\/+$/, '')
  if (!url.endsWith('/v1')) {
    url += '/v1'
  }
  return url
}

/**
 * POST /api/ai/autocomplete
 * Body: { link_id?, title?, url?, categories: string[] }
 * Calls configured AI provider to fill in missing link fields.
 * Requires auth + admin must have enabled ai_autocomplete_enabled in settings.
 */
router.post('/autocomplete', requireAuth, async (req, res) => {
  try {
    // 0. Check user AI permission
    if (!req.user.can_use_ai) {
      return res.status(403).json({ error: '您的 AI 使用权限已被管理员关闭' })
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
    const { link_id, title, url, categories } = req.body

    if (!link_id && !title && !url) {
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

    // 3. Call AI provider (OpenAI-compatible API)
    const apiBase = normalizeBaseURL(config.apiBase)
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
      // Try to extract JSON from markdown code block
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
