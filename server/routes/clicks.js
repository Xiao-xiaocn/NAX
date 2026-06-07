import { Router } from 'express'
import pool from '../db.js'
import { optionalAuth, requireAuth } from '../middleware/auth.js'
import { config } from '../env.js'

const router = Router()

/**
 * Get the real client IP, handling nginx/FRP reverse proxies.
 * Priority: X-Real-IP > first non-local X-Forwarded-For > req.ip (trusted)
 */
function getClientIP(req) {
  // X-Real-IP (commonly set by nginx with proxy_set_header)
  const realIp = req.headers['x-real-ip']
  if (realIp && !isLocalIP(realIp)) return realIp.trim()

  // X-Forwarded-For chain — find the first non-local IP
  const forwarded = req.headers['x-forwarded-for']
  if (forwarded) {
    for (const ip of forwarded.split(',')) {
      const clean = ip.trim()
      if (clean && !isLocalIP(clean)) return clean
    }
    // All are local — return the first one anyway
    return forwarded.split(',')[0].trim()
  }

  // Fallback: req.ip (works correctly when trust proxy is set)
  const ip = req.ip || req.socket?.remoteAddress || ''
  return isLocalIP(ip) ? ip : ip.replace(/^::ffff:/, '')
}

function isLocalIP(ip) {
  const clean = ip.replace(/^::ffff:/, '')
  return clean === '127.0.0.1' || clean === '::1' || clean === 'localhost'
}

// ── POST /api/clicks ──────────────────────────────

router.post('/', optionalAuth, async (req, res) => {
  try {
    const { link_id } = req.body

    if (!link_id) {
      return res.status(400).json({ error: 'link_id is required' })
    }

    const ip = getClientIP(req)
    const userAgent = (req.headers['user-agent'] || '').slice(0, 512)
    const userId = req.user?.id || null

    await pool.query(
      'INSERT INTO clicks (link_id, user_id, ip_address, user_agent) VALUES (?, ?, ?, ?)',
      [link_id, userId, ip, userAgent],
    )

    res.status(201).json({ ok: true })
  } catch (err) {
    console.error('[clicks]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/clicks/stats ─────────────────────────
// Returns click counts grouped by link_id.

router.get('/stats', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT link_id, COUNT(*) AS count
       FROM clicks
       GROUP BY link_id
       ORDER BY count DESC`,
    )

    // Build a map of link_id → count
    const stats = {}
    for (const row of rows) {
      stats[row.link_id] = row.count
    }

    // Also return total clicks and recent 24h counts
    const [totalRow] = await pool.query('SELECT COUNT(*) AS total FROM clicks')
    const [recentRow] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks WHERE created_at > DATE_SUB(NOW(), INTERVAL 24 HOUR)',
    )

    res.json({
      linkStats: stats,
      totalClicks: totalRow[0]?.total || 0,
      recent24h: recentRow[0]?.total || 0,
    })
  } catch (err) {
    console.error('[clicks/stats]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/clicks/settings/public ──────────────
// Public: get leaderboard visibility setting (no auth needed)

router.get('/settings/public', async (_req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('leaderboard_visibility', 'registration_enabled', 'user_customization_enabled', 'user_hide_default_nav_enabled', 'search_enabled', 'ai_autocomplete_enabled', 'ai_provider', 'ai_model', 'site_name', 'site_tagline', 'site_icon', 'default_theme')"
    )
    const settings = {}
    for (const r of rows) {
      settings[r.setting_key] = r.setting_value
    }
    res.json({
      leaderboard_visibility: settings.leaderboard_visibility || 'public',
      registration_enabled: settings.registration_enabled !== 'false',
      user_customization_enabled: settings.user_customization_enabled !== 'false',
      user_hide_default_nav_enabled: settings.user_hide_default_nav_enabled !== 'false',
      search_enabled: settings.search_enabled !== 'false',
      ai_autocomplete_enabled: settings.ai_autocomplete_enabled === 'true',
      ai_provider: settings.ai_provider || 'deepseek',
      ai_model: settings.ai_model || '',
      site_name: settings.site_name || config.branding.siteName,
      site_tagline: settings.site_tagline || config.branding.siteTagline,
      site_icon: settings.site_icon || '',
      default_theme: settings.default_theme || 'apple',
    })
  } catch (err) {
    console.error('[clicks/settings/public]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/clicks/recent?link_id=xxx&limit=20 ───
// Returns recent click records for a specific link (or all).

router.get('/recent', async (req, res) => {
  try {
    const { link_id, limit = 50 } = req.query
    const numLimit = Math.min(Math.max(1, parseInt(limit, 10) || 50), 200)

    let query = 'SELECT link_id, ip_address, user_agent, created_at FROM clicks'
    const params = []

    if (link_id) {
      query += ' WHERE link_id = ?'
      params.push(link_id)
    }

    query += ' ORDER BY created_at DESC LIMIT ?'
    params.push(numLimit)

    const [rows] = await pool.query(query, params)

    res.json({ clicks: rows })
  } catch (err) {
    console.error('[clicks/recent]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/clicks/report ────────────────────────
// Users can report a link for admin review
// Sets review_status to 'pending' and stores the reason

router.post('/report', requireAuth, async (req, res) => {
  try {
    const { link_id, reason } = req.body

    if (!link_id) {
      return res.status(400).json({ error: 'link_id is required' })
    }

    // Verify link exists
    const [links] = await pool.query('SELECT id, title, review_status FROM nav_links WHERE id = ?', [link_id])
    if (links.length === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }

    const link = links[0]

    // Don't re-report already pending/approved links
    if (link.review_status === 'pending') {
      return res.json({ message: '该链接已在审核队列中，感谢您的举报' })
    }

    // If already banned, don't allow re-reporting
    if (link.review_status === 'banned') {
      return res.json({ message: '该链接已被封禁' })
    }

    // Set to pending with reason from user
    await pool.query(
      `UPDATE nav_links
       SET review_status = 'pending', review_reason = ?, reviewed_by = NULL, reviewed_at = NULL
       WHERE id = ?`,
      [reason || `用户 ${req.user.username} 举报`, link_id],
    )

    res.json({ message: `链接 "${link.title}" 已提交审核，感谢您的举报` })
  } catch (err) {
    console.error('[clicks/report]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

export default router
