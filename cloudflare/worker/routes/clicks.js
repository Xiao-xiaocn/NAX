/**
 * Clicks API Routes — Cloudflare Workers + D1 Edition
 * ──────────────────────────────────────────────────
 * Handles click recording, statistics, public settings, recent clicks, and link reporting.
 */

import { Hono } from 'hono'
import { optionalAuth, requireAuth } from '../middleware/auth.js'

const router = new Hono()

// ── Helpers ───────────────────────────────────────

function getClientIP(c) {
  // Priority: CF-Connecting-IP (Cloudflare's trusted IP) > X-Real-IP > X-Forwarded-For
  const cfIP = c.req.header('cf-connecting-ip')
  if (cfIP) return cfIP.trim()

  const realIp = c.req.header('x-real-ip')
  if (realIp && !isLocalIP(realIp)) return realIp.trim()

  const forwarded = c.req.header('x-forwarded-for')
  if (forwarded) {
    for (const ip of forwarded.split(',')) {
      const clean = ip.trim()
      if (clean && !isLocalIP(clean)) return clean
    }
    return forwarded.split(',')[0].trim()
  }

  return ''
}

function isLocalIP(ip) {
  const clean = ip.replace(/^::ffff:/, '')
  return clean === '127.0.0.1' || clean === '::1' || clean === 'localhost'
}

// ── POST /api/clicks ──────────────────────────────

router.post('/', optionalAuth, async (c) => {
  try {
    const body = await c.req.json()
    const { link_id } = body

    if (!link_id) {
      return c.json({ error: 'link_id is required' }, 400)
    }

    const ip = getClientIP(c)
    const userAgent = (c.req.header('user-agent') || '').slice(0, 512)
    const userId = c.get('user')?.id || null

    const db = c.env.DB
    await db
      .prepare(
        'INSERT INTO clicks (link_id, user_id, ip_address, user_agent) VALUES (?, ?, ?, ?)'
      )
      .bind(link_id, userId, ip, userAgent)
      .run()

    return c.json({ ok: true }, 201)
  } catch (err) {
    console.error('[clicks]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── GET /api/clicks/stats ─────────────────────────
// Returns click counts grouped by link_id.

router.get('/stats', async (c) => {
  try {
    const db = c.env.DB

    // Per-link click counts
    const linkRows = await db
      .prepare(
        `SELECT link_id, COUNT(*) AS count
         FROM clicks
         GROUP BY link_id
         ORDER BY count DESC`
      )
      .all()

    // Build a map of link_id → count
    const stats = {}
    if (linkRows.results) {
      for (const row of linkRows.results) {
        stats[row.link_id] = row.count
      }
    }

    // Total clicks
    const totalRow = await db
      .prepare('SELECT COUNT(*) AS total FROM clicks')
      .first()

    // Recent 24h clicks
    const recentRow = await db
      .prepare(
        "SELECT COUNT(*) AS total FROM clicks WHERE created_at > datetime('now', '-24 hours')"
      )
      .first()

    return c.json({
      linkStats: stats,
      totalClicks: totalRow?.total || 0,
      recent24h: recentRow?.total || 0,
    })
  } catch (err) {
    console.error('[clicks/stats]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── GET /api/clicks/settings/public ──────────────
// Public: get site settings (no auth needed)

router.get('/settings/public', async (c) => {
  try {
    const db = c.env.DB
    const rows = await db
      .prepare(
        `SELECT setting_key, setting_value FROM settings WHERE setting_key IN (
          'leaderboard_visibility', 'registration_enabled',
          'user_customization_enabled', 'user_hide_default_nav_enabled',
          'search_enabled', 'ai_autocomplete_enabled', 'ai_provider', 'ai_model',
          'site_name', 'site_tagline', 'site_icon', 'default_theme'
        )`
      )
      .all()

    const settings = {}
    if (rows.results) {
      for (const r of rows.results) {
        settings[r.setting_key] = r.setting_value
      }
    }

    return c.json({
      leaderboard_visibility: settings.leaderboard_visibility || 'public',
      registration_enabled: settings.registration_enabled !== 'false',
      user_customization_enabled: settings.user_customization_enabled !== 'false',
      user_hide_default_nav_enabled: settings.user_hide_default_nav_enabled !== 'false',
      search_enabled: settings.search_enabled !== 'false',
      ai_autocomplete_enabled: settings.ai_autocomplete_enabled === 'true',
      ai_provider: settings.ai_provider || 'deepseek',
      ai_model: settings.ai_model || '',
      site_name: settings.site_name || 'NAX',
      site_tagline: settings.site_tagline || '极客全栈导航站',
      site_icon: settings.site_icon || '',
      default_theme: settings.default_theme || 'apple',
    })
  } catch (err) {
    console.error('[clicks/settings/public]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── GET /api/clicks/recent?link_id=xxx&limit=20 ───
// Returns recent click records for a specific link (or all).

router.get('/recent', async (c) => {
  try {
    const link_id = c.req.query('link_id')
    const limit = Math.min(Math.max(1, parseInt(c.req.query('limit') || '50', 10) || 50), 200)

    const db = c.env.DB

    let query = 'SELECT link_id, ip_address, user_agent, created_at FROM clicks'
    const params = []

    if (link_id) {
      query += ' WHERE link_id = ?'
      params.push(link_id)
    }

    query += ' ORDER BY created_at DESC LIMIT ?'
    params.push(limit)

    const result = await db.prepare(query).bind(...params).all()

    return c.json({ clicks: result.results || [] })
  } catch (err) {
    console.error('[clicks/recent]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/clicks/report ────────────────────────
// Users can report a link for admin review
// Sets review_status to 'pending' and stores the reason

router.post('/report', requireAuth, async (c) => {
  try {
    const body = await c.req.json()
    const { link_id, reason } = body

    if (!link_id) {
      return c.json({ error: 'link_id is required' }, 400)
    }

    const db = c.env.DB
    const user = c.get('user')

    // Verify link exists
    const link = await db
      .prepare('SELECT id, title, review_status FROM nav_links WHERE id = ?')
      .bind(link_id)
      .first()

    if (!link) {
      return c.json({ error: '链接不存在' }, 404)
    }

    // Don't re-report already pending/approved links
    if (link.review_status === 'pending') {
      return c.json({ message: '该链接已在审核队列中，感谢您的举报' })
    }

    // If already banned, don't allow re-reporting
    if (link.review_status === 'banned') {
      return c.json({ message: '该链接已被封禁' })
    }

    // Set to pending with reason from user
    await db
      .prepare(
        `UPDATE nav_links
         SET review_status = 'pending', review_reason = ?, reviewed_by = NULL, reviewed_at = NULL
         WHERE id = ?`
      )
      .bind(reason || `用户 ${user.username} 举报`, link_id)
      .run()

    return c.json({ message: `链接 "${link.title}" 已提交审核，感谢您的举报` })
  } catch (err) {
    console.error('[clicks/report]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

export default router
