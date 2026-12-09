import { Router } from 'express'
import pool from '../db.js'
import { config } from '../env.js'
import { optionalAuth, requireAuth, requireAdmin } from '../middleware/auth.js'
import { getClientIP } from '../utils/client-ip.js'
import { resolveAndPersistCountry } from '../services/geoip.js'

const router = Router()

// ── Click rate limiting (in-memory) ───────────────

const clickRateLog = new Map() // key → { count, resetAt }

function isClickRateLimited(key, max, windowMs) {
  const now = Date.now()
  let entry = clickRateLog.get(key)
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs }
    clickRateLog.set(key, entry)
  }
  if (entry.count >= max) return true
  entry.count++
  return false
}

setInterval(() => {
  const now = Date.now()
  for (const [key, entry] of clickRateLog) {
    if (now > entry.resetAt) clickRateLog.delete(key)
  }
}, 300_000)

// ── Link visibility cache (60s) ───────────────────

const linkCache = new Map()

async function getCachedLink(linkId) {
  const now = Date.now()
  const cached = linkCache.get(linkId)
  if (cached && cached.expiresAt > now) return cached.link

  const [rows] = await pool.query(
    'SELECT id, user_id, is_public, review_status FROM nav_links WHERE id = ? LIMIT 1',
    [linkId],
  )
  const link = rows[0] || null
  if (linkCache.size >= 2000) linkCache.clear()
  linkCache.set(linkId, { link, expiresAt: now + 60_000 })
  return link
}

// Only re-check the DB when the token claims admin, so demoted admins lose access
async function tokenAdminStillValid(user) {
  if (!user?.is_admin) return false
  try {
    const [rows] = await pool.query(
      'SELECT is_admin, is_super_admin FROM users WHERE id = ?',
      [user.id],
    )
    return rows.length > 0 && !!(rows[0].is_admin || rows[0].is_super_admin)
  } catch {
    return false
  }
}

function canAccessLink(link, user, isAdmin) {
  if (!link) return false
  if (isAdmin) return true
  const visibility = Number(link.is_public) || 0
  if (user) {
    const isOwn = link.user_id !== null && link.user_id !== undefined &&
      String(link.user_id) === String(user.id)
    if (isOwn) return link.review_status !== 'banned'
    return visibility > 0 && link.review_status === 'approved'
  }
  return visibility === 1 && link.review_status === 'approved'
}

// ── POST /api/clicks ──────────────────────────────

router.post('/', optionalAuth, async (req, res) => {
  try {
    const rawLinkId = req.body?.link_id
    if (typeof rawLinkId !== 'string' || !rawLinkId.trim() || rawLinkId.length > 50) {
      return res.status(400).json({ error: 'link_id 不合法' })
    }

    const linkId = rawLinkId.trim()
    const ip = getClientIP(req) || 'unknown'
    const userId = req.user?.id || null

    // Per-IP / per-user click rate limits
    if (isClickRateLimited(`ip:${ip}`, 60, 60_000)) {
      return res.status(429).json({ error: '点击过于频繁，请稍后再试' })
    }
    if (userId && isClickRateLimited(`user:${userId}`, 120, 60_000)) {
      return res.status(429).json({ error: '点击过于频繁，请稍后再试' })
    }

    const link = await getCachedLink(linkId)
    if (!link) {
      return res.status(404).json({ error: '链接不存在' })
    }
    const isAdmin = await tokenAdminStillValid(req.user)
    if (!canAccessLink(link, req.user, isAdmin)) {
      return res.status(404).json({ error: '链接不存在' })
    }

    const userAgent = (req.headers['user-agent'] || '').slice(0, 512)

    const [result] = await pool.query(
      'INSERT INTO clicks (link_id, user_id, ip_address, user_agent) VALUES (?, ?, ?, ?) RETURNING id',
      [linkId, userId, ip, userAgent],
    )

    res.status(201).json({ ok: true })

    // Resolve geolocation asynchronously — never block the click response
    void resolveAndPersistCountry(ip, result.insertId).catch(() => {})
  } catch (err) {
    console.error('[clicks]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/clicks/stats ─────────────────────────
// Returns click counts grouped by link_id.

router.get('/stats', optionalAuth, async (req, res) => {
  try {
    const isAdmin = await tokenAdminStillValid(req.user)
    let linkFilter
    const params = []
    if (isAdmin) {
      linkFilter = '1=1'
    } else if (req.user) {
      linkFilter = "((l.user_id = ? AND l.review_status <> 'banned') OR (l.is_public > 0 AND l.review_status = 'approved'))"
      params.push(req.user.id)
    } else {
      linkFilter = "l.is_public = 1 AND l.review_status = 'approved'"
    }

    const [rows] = await pool.query(
      `SELECT c.link_id, COUNT(*) AS count
       FROM clicks c
       JOIN nav_links l ON l.id = c.link_id
       WHERE ${linkFilter}
       GROUP BY c.link_id
       ORDER BY count DESC`,
      params,
    )

    // Build a map of link_id → count
    const stats = {}
    for (const row of rows) {
      stats[row.link_id] = row.count
    }

    // Also return total clicks and recent 24h counts
    const [totalRow] = await pool.query('SELECT COUNT(*) AS total FROM clicks')
    const [recentRow] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks WHERE created_at > ?',
      [new Date(Date.now() - 24 * 60 * 60_000)],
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
      "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('leaderboard_visibility', 'registration_enabled', 'user_customization_enabled', 'user_hide_default_nav_enabled', 'user_ai_enabled', 'search_enabled', 'ai_autocomplete_enabled', 'ai_provider', 'ai_model', 'site_name', 'site_tagline', 'site_icon', 'default_theme', 'default_light_theme', 'default_dark_theme')"
    )
    const settings = {}
    for (const r of rows) {
      settings[r.setting_key] = r.setting_value
    }

    const LIGHT_THEME_IDS = ['apple', 'sakura', 'mint', 'glass-light', 'brutal']
    const DARK_THEME_IDS = ['midnight', 'obsidian', 'glass', 'cyberpunk', 'forest']
    const legacyDefault = settings.default_theme
    const fallbackLight = LIGHT_THEME_IDS.includes(legacyDefault) ? legacyDefault : 'apple'
    const fallbackDark = DARK_THEME_IDS.includes(legacyDefault) ? legacyDefault : 'midnight'

    res.json({
      leaderboard_visibility: settings.leaderboard_visibility || 'public',
      registration_enabled: settings.registration_enabled !== 'false',
      user_customization_enabled: settings.user_customization_enabled !== 'false',
      user_hide_default_nav_enabled: settings.user_hide_default_nav_enabled !== 'false',
      user_ai_enabled: settings.user_ai_enabled !== 'false',
      search_enabled: settings.search_enabled !== 'false',
      ai_autocomplete_enabled: settings.ai_autocomplete_enabled === 'true',
      ai_provider: settings.ai_provider || 'deepseek',
      ai_model: settings.ai_model || '',
      site_name: settings.site_name || config.branding.siteName,
      site_tagline: settings.site_tagline || config.branding.siteTagline,
      site_icon: settings.site_icon || '',
      default_theme: settings.default_theme || 'apple',
      default_light_theme: settings.default_light_theme || fallbackLight,
      default_dark_theme: settings.default_dark_theme || fallbackDark,
    })
  } catch (err) {
    console.error('[clicks/settings/public]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/clicks/recent?link_id=xxx&limit=20 ───
// Returns recent click records for a specific link (or all).

router.get('/recent', requireAdmin, async (req, res) => {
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
    const { link_id, reason } = req.body || {}

    if (typeof link_id !== 'string' || !link_id.trim() || link_id.length > 50) {
      return res.status(400).json({ error: 'link_id 不合法' })
    }

    const linkId = link_id.trim()

    // Verify link exists and can be reported
    const [links] = await pool.query(
      'SELECT id, title, user_id, is_public, review_status FROM nav_links WHERE id = ?',
      [linkId],
    )
    if (links.length === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }

    const link = links[0]

    if (link.user_id === req.user.id) {
      return res.status(400).json({ error: '不能举报自己创建的链接' })
    }
    if (!link.is_public) {
      return res.status(400).json({ error: '只能举报公开链接' })
    }

    // Don't re-report already pending/approved links
    if (link.review_status === 'pending') {
      return res.json({ message: '该链接已在审核队列中，感谢您的举报' })
    }
    if (link.review_status === 'banned') {
      return res.json({ message: '该链接已被封禁' })
    }
    if (link.review_status !== 'approved') {
      return res.json({ message: '该链接已被打回，无需举报' })
    }

    // Throttle reports: max 5 per user per hour
    if (isClickRateLimited(`report:${req.user.id}`, 5, 60 * 60_000)) {
      return res.status(429).json({ error: '举报过于频繁，请稍后再试' })
    }

    const safeReason = String(reason || `用户 ${req.user.username} 举报`).slice(0, 500)

    // Set to pending with reason from user
    await pool.query(
      `UPDATE nav_links
       SET review_status = 'pending', review_reason = ?, reviewed_by = NULL, reviewed_at = NULL
       WHERE id = ?`,
      [safeReason, linkId],
    )

    res.json({ message: `链接 "${link.title}" 已提交审核，感谢您的举报` })
  } catch (err) {
    console.error('[clicks/report]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

export default router
