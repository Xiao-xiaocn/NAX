/**
 * Admin API Routes — Cloudflare Workers + D1 Edition
 * ─────────────────────────────────────────────────
 * User management, analytics, click logs, review system, settings.
 * All routes require admin authentication (router-level middleware).
 */

import { Hono } from 'hono'
import { requireAdmin, requireSuperAdmin, hashPassword } from '../middleware/auth.js'
import { resolveCountry } from '../services/geoip.js'

const router = new Hono()

// All admin routes require admin authentication
router.use('*', requireAdmin)

// ── Sensitive Settings Keys ───────────────────────

const SENSITIVE_KEYS = new Set([
  'ai_api_key',
  'smtp_host',
  'smtp_user',
  'smtp_pass',
])

function maskSensitive(key, value) {
  if (!SENSITIVE_KEYS.has(key) || !value) return value
  return value.length <= 7
    ? '****'
    : value.slice(0, 3) + '****' + value.slice(-4)
}

// ── Timeline Gap Fillers ──────────────────────────

/**
 * Fill gaps in hourly timeline (0-23 hours).
 * Shifts to show last 24h from current hour.
 */
function fillHourlyGaps(rows) {
  const map = {}
  for (const r of rows) {
    map[r.hour] = r.count
  }

  const now = new Date()
  const currentHour = now.getHours()
  const result = []

  // Last 24 hours: from (currentHour + 1) yesterday to currentHour today
  for (let i = 0; i < 24; i++) {
    const h = (currentHour - 23 + i + 24) % 24
    result.push({
      hour: h,
      count: map[h] || 0,
    })
  }

  return result
}

/**
 * Fill gaps in daily timeline (last 7 days).
 */
function fillDailyGaps(rows) {
  const map = {}
  for (const r of rows) {
    const d = typeof r.date === 'string' ? r.date.slice(0, 10) : String(r.date).slice(0, 10)
    map[d] = r.count
  }

  const result = []
  const now = new Date()
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now)
    d.setDate(d.getDate() - i)
    const key = d.toISOString().slice(0, 10)
    result.push({
      date: key,
      count: map[key] || 0,
    })
  }

  return result
}

// ═══════════════════════════════════════════════════
//  USER MANAGEMENT
// ═══════════════════════════════════════════════════

// ── GET /api/admin/users ──────────────────────────

router.get('/users', async (c) => {
  try {
    const db = c.env.DB
    const result = await db
      .prepare(
        'SELECT id, username, email, is_admin, is_super_admin, max_categories, max_links, hide_default_nav, can_customize, created_at, updated_at FROM users ORDER BY created_at DESC'
      )
      .all()

    return c.json({ users: result.results || [] })
  } catch (err) {
    console.error('[admin/users]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/admin/users ──────────────────────────

router.post('/users', requireSuperAdmin, async (c) => {
  try {
    const body = await c.req.json()
    const { username, email, password, is_admin, is_super_admin } = body

    // Protect super admin uniqueness
    if (is_super_admin) {
      const db = c.env.DB
      const existing = await db
        .prepare('SELECT id, username FROM users WHERE is_super_admin = 1')
        .first()
      if (existing) {
        return c.json({
          error: `超级管理员已存在 (${existing.username})，不能创建第二个超管`,
        }, 400)
      }
    }

    // Validate required fields
    if (!username || !email || !password) {
      return c.json({ error: '用户名、邮箱和密码为必填项' }, 400)
    }

    const uname = username.trim()
    const umail = email.trim().toLowerCase()

    if (uname.length < 2 || uname.length > 50) {
      return c.json({ error: '用户名需在2-50个字符之间' }, 400)
    }
    if (!/^[a-zA-Z0-9_一-鿿]+$/.test(uname)) {
      return c.json({ error: '用户名只能包含中英文、数字和下划线' }, 400)
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(umail)) {
      return c.json({ error: '邮箱格式不正确' }, 400)
    }
    if (password.length < 6 || password.length > 64) {
      return c.json({ error: '密码长度需在6-64位之间' }, 400)
    }

    // Check uniqueness
    const db = c.env.DB
    const existing = await db
      .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
      .bind(uname, umail)
      .first()
    if (existing) {
      return c.json({ error: '用户名或邮箱已被使用' }, 400)
    }

    // Create user
    const passwordHash = await hashPassword(password)
    const adminFlag = is_admin ? 1 : 0
    const superFlag = is_super_admin ? 1 : 0

    const result = await db
      .prepare(
        `INSERT INTO users (username, email, password_hash, is_admin, is_super_admin) VALUES (?, ?, ?, ?, ?)`
      )
      .bind(uname, umail, passwordHash, adminFlag, superFlag)
      .run()

    const user = {
      id: result.meta?.last_row_id,
      username: uname,
      email: umail,
      is_admin: adminFlag,
      is_super_admin: superFlag,
    }

    return c.json({ message: '用户创建成功', user }, 201)
  } catch (err) {
    console.error('[admin/users/create]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── DELETE /api/admin/users/:id ───────────────────

router.delete('/users/:id', requireSuperAdmin, async (c) => {
  try {
    const id = c.req.param('id')
    const user = c.get('user')

    // Prevent deleting yourself
    if (String(user.id) === String(id)) {
      return c.json({ error: '不能删除自己的账户' }, 400)
    }

    const db = c.env.DB
    const result = await db
      .prepare('DELETE FROM users WHERE id = ?')
      .bind(id)
      .run()

    if (result.meta?.changes === 0) {
      return c.json({ error: '用户不存在' }, 404)
    }

    return c.json({ message: '用户已删除' })
  } catch (err) {
    console.error('[admin/users/delete]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/admin/users/:id/promote ─────────────

router.post('/users/:id/promote', requireSuperAdmin, async (c) => {
  try {
    const id = c.req.param('id')
    const db = c.env.DB

    const result = await db
      .prepare('UPDATE users SET is_admin = 1 WHERE id = ?')
      .bind(id)
      .run()

    if (result.meta?.changes === 0) {
      return c.json({ error: '用户不存在' }, 404)
    }

    return c.json({ message: '已提升为管理员' })
  } catch (err) {
    console.error('[admin/users/promote]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/admin/users/:id/demote ──────────────

router.post('/users/:id/demote', requireSuperAdmin, async (c) => {
  try {
    const id = c.req.param('id')
    const currentUser = c.get('user')

    // Prevent demoting yourself
    if (String(currentUser.id) === String(id)) {
      return c.json({ error: '不能降级自己的账户' }, 400)
    }

    const db = c.env.DB

    // Prevent demoting super admin
    const target = await db
      .prepare('SELECT is_super_admin, username FROM users WHERE id = ?')
      .bind(id)
      .first()

    if (!target) {
      return c.json({ error: '用户不存在' }, 404)
    }
    if (target.is_super_admin) {
      return c.json({ error: '不能降级超级管理员' }, 400)
    }

    const result = await db
      .prepare('UPDATE users SET is_admin = 0 WHERE id = ? AND is_super_admin = 0')
      .bind(id)
      .run()

    if (result.meta?.changes === 0) {
      return c.json({ error: '操作失败，用户可能不存在或是超级管理员' }, 400)
    }

    return c.json({ message: `已降级用户 "${target.username}" 为普通用户` })
  } catch (err) {
    console.error('[admin/users/demote]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── GET /api/admin/users/:id/permissions ──────────

router.get('/users/:id/permissions', async (c) => {
  try {
    const id = c.req.param('id')
    const db = c.env.DB

    const row = await db
      .prepare(
        'SELECT id, username, email, is_admin, is_super_admin, max_categories, max_links, hide_default_nav, can_customize, can_use_ai FROM users WHERE id = ?'
      )
      .bind(id)
      .first()

    if (!row) {
      return c.json({ error: '用户不存在' }, 404)
    }

    return c.json({ user: row })
  } catch (err) {
    console.error('[admin/permissions]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── PUT /api/admin/users/:id/permissions ──────────

router.put('/users/:id/permissions', async (c) => {
  try {
    const id = c.req.param('id')
    const body = await c.req.json()
    const { max_categories, max_links, hide_default_nav, can_customize, can_use_ai } = body
    const currentUser = c.get('user')

    const db = c.env.DB

    // Prevent privilege escalation: only super admin can modify admins/super admins
    const target = await db
      .prepare('SELECT id, username, is_admin, is_super_admin FROM users WHERE id = ?')
      .bind(id)
      .first()

    if (!target) {
      return c.json({ error: '用户不存在' }, 404)
    }
    if (!currentUser.is_super_admin) {
      if (target.is_super_admin) {
        return c.json({ error: '无权修改超级管理员的权限' }, 403)
      }
      if (target.is_admin) {
        return c.json({ error: '无权修改管理员的权限，仅超级管理员可操作' }, 403)
      }
    }

    const updates = []
    const params = []

    if (max_categories !== undefined && max_categories !== null) {
      updates.push('max_categories = ?')
      params.push(Number(max_categories))
    }
    if (max_links !== undefined && max_links !== null) {
      updates.push('max_links = ?')
      params.push(Number(max_links))
    }
    if (hide_default_nav !== undefined) {
      // Accept null (follow global), 1 (force allow), or 0 (force deny)
      updates.push('hide_default_nav = ?')
      params.push(hide_default_nav === null || hide_default_nav === undefined ? null : (hide_default_nav ? 1 : 0))
    }
    if (can_customize !== undefined) {
      // Accept null, 0, or 1 — null means "follow global"
      updates.push('can_customize = ?')
      params.push(can_customize === null || can_customize === undefined ? null : (can_customize ? 1 : 0))
    }
    if (can_use_ai !== undefined) {
      updates.push('can_use_ai = ?')
      params.push(can_use_ai ? 1 : 0)
    }

    if (updates.length === 0) {
      return c.json({ error: '无更新字段' }, 400)
    }

    params.push(id)
    await db
      .prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`)
      .bind(...params)
      .run()

    const updated = await db
      .prepare(
        'SELECT id, username, email, is_admin, is_super_admin, max_categories, max_links, hide_default_nav, can_customize, can_use_ai FROM users WHERE id = ?'
      )
      .bind(id)
      .first()

    return c.json({ user: updated, message: '权限已更新' })
  } catch (err) {
    console.error('[admin/permissions]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════
//  ANALYTICS
// ═══════════════════════════════════════════════════

// ── GET /api/admin/analytics ──────────────────────
// Comprehensive click analytics

router.get('/analytics', async (c) => {
  try {
    const db = c.env.DB

    // 1. Total clicks
    const totalRow = await db
      .prepare('SELECT COUNT(*) AS total FROM clicks')
      .first()

    // 2. Today's clicks
    const todayRow = await db
      .prepare(
        "SELECT COUNT(*) AS total FROM clicks WHERE date(created_at) = date('now')"
      )
      .first()

    // 3. This week's clicks
    const weekRow = await db
      .prepare(
        "SELECT COUNT(*) AS total FROM clicks WHERE created_at >= datetime('now', '-7 days')"
      )
      .first()

    // 4. Per-link click counts
    const linkStats = await db
      .prepare(
        `SELECT link_id, COUNT(*) AS count
         FROM clicks
         GROUP BY link_id
         ORDER BY count DESC`
      )
      .all()

    // 5. Hourly timeline (last 24 hours)
    const hourly = await db
      .prepare(
        `SELECT cast(strftime('%H', created_at) as integer) AS hour, COUNT(*) AS count
         FROM clicks
         WHERE created_at >= datetime('now', '-24 hours')
         GROUP BY cast(strftime('%H', created_at) as integer)
         ORDER BY hour`
      )
      .all()

    // 6. Daily timeline (last 7 days)
    const daily = await db
      .prepare(
        `SELECT date(created_at) AS date, COUNT(*) AS count
         FROM clicks
         WHERE created_at >= datetime('now', '-7 days')
         GROUP BY date(created_at)
         ORDER BY date`
      )
      .all()

    // 7. Country distribution — from clicks that have country cached
    const countryRaw = await db
      .prepare(
        `SELECT country, COUNT(*) AS count
         FROM clicks
         WHERE country != ''
         GROUP BY country
         ORDER BY count DESC
         LIMIT 20`
      )
      .all()

    // 8. Unique IPs today
    const uniqueIPs = await db
      .prepare(
        "SELECT COUNT(DISTINCT ip_address) AS total FROM clicks WHERE date(created_at) = date('now')"
      )
      .first()

    // 9. Top IPs
    const topIPs = await db
      .prepare(
        `SELECT ip_address, country, COUNT(*) AS count
         FROM clicks
         GROUP BY ip_address, country
         ORDER BY count DESC
         LIMIT 20`
      )
      .all()

    // 10. User count
    const userCount = await db
      .prepare('SELECT COUNT(*) AS total FROM users')
      .first()

    return c.json({
      overview: {
        totalClicks: totalRow?.total || 0,
        todayClicks: todayRow?.total || 0,
        weekClicks: weekRow?.total || 0,
        totalUsers: userCount?.total || 0,
        uniqueIPsToday: uniqueIPs?.total || 0,
      },
      linkStats: linkStats.results || [],
      hourlyTimeline: fillHourlyGaps(hourly.results || []),
      dailyTimeline: fillDailyGaps(daily.results || []),
      countryDistribution: countryRaw.results || [],
      topIPs: topIPs.results || [],
    })
  } catch (err) {
    console.error('[admin/analytics]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── GET /api/admin/analytics/enrich-countries ─────
// Resolve countries for unresolved IPs (async enhancement)

router.get('/analytics/enrich-countries', async (c) => {
  try {
    const db = c.env.DB

    // Find IPs without country info (up to 100)
    const unresolved = await db
      .prepare(
        `SELECT DISTINCT ip_address
         FROM clicks
         WHERE country = '' AND ip_address NOT IN ('127.0.0.1', '::1', 'localhost', '')
         LIMIT 100`
      )
      .all()

    if (!unresolved.results || unresolved.results.length === 0) {
      return c.json({ message: '所有IP已解析', resolved: 0, total: 0 })
    }

    let resolved = 0
    for (const row of unresolved.results) {
      const ip = row.ip_address
      // Strip IPv6 prefix
      const cleanIP = ip.startsWith('::ffff:') ? ip.slice(7) : ip
      const country = await resolveCountry(cleanIP)
      if (country !== '未知') {
        await db
          .prepare('UPDATE clicks SET country = ? WHERE ip_address = ?')
          .bind(country, ip)
          .run()
        resolved++
      }
    }

    return c.json({
      message: `已解析 ${resolved}/${unresolved.results.length} 个IP`,
      resolved,
      total: unresolved.results.length,
    })
  } catch (err) {
    console.error('[admin/enrich]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════
//  CLICK LOGS
// ═══════════════════════════════════════════════════

// ── GET /api/admin/clicks?limit=50&offset=0&link_id=xxx ──

router.get('/clicks', async (c) => {
  try {
    const limit = Math.min(Math.max(1, parseInt(c.req.query('limit') || '50', 10) || 50), 200)
    const offset = Math.max(0, parseInt(c.req.query('offset') || '0', 10) || 0)
    const link_id = c.req.query('link_id')

    const db = c.env.DB

    let whereClause = ''
    const params = []

    if (link_id) {
      whereClause = ' WHERE link_id = ?'
      params.push(link_id)
    }

    const clicksResult = await db
      .prepare(
        `SELECT id, link_id, ip_address, country, user_agent, created_at FROM clicks${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all()

    const totalCount = await db
      .prepare(`SELECT COUNT(*) AS total FROM clicks${whereClause}`)
      .bind(...params)
      .first()

    return c.json({
      clicks: clicksResult.results || [],
      total: totalCount?.total || 0,
      limit,
      offset,
    })
  } catch (err) {
    console.error('[admin/clicks]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── GET /api/admin/clicks/per-link/:linkId ─────────
// Detailed click records for a specific link

router.get('/clicks/per-link/:linkId', async (c) => {
  try {
    const linkId = c.req.param('linkId')
    const limit = Math.min(Math.max(1, parseInt(c.req.query('limit') || '50', 10) || 50), 200)
    const offset = Math.max(0, parseInt(c.req.query('offset') || '0', 10) || 0)

    const db = c.env.DB

    const clicksResult = await db
      .prepare(
        `SELECT c.id, c.link_id, c.user_id, u.username, c.ip_address, c.country, c.user_agent, c.created_at
         FROM clicks c
         LEFT JOIN users u ON c.user_id = u.id
         WHERE c.link_id = ?
         ORDER BY c.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(linkId, limit, offset)
      .all()

    const totalCount = await db
      .prepare('SELECT COUNT(*) AS total FROM clicks WHERE link_id = ?')
      .bind(linkId)
      .first()

    // Per-link stats: daily breakdown (last 7 days)
    const daily = await db
      .prepare(
        `SELECT date(created_at) AS date, COUNT(*) AS count
         FROM clicks
         WHERE link_id = ? AND created_at >= datetime('now', '-7 days')
         GROUP BY date(created_at)
         ORDER BY date`
      )
      .bind(linkId)
      .all()

    return c.json({
      clicks: clicksResult.results || [],
      total: totalCount?.total || 0,
      dailyTimeline: daily.results || [],
      limit,
      offset,
    })
  } catch (err) {
    console.error('[admin/clicks/per-link]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── GET /api/admin/clicks/by-user/:userId ──────────
// Click records for a specific user

router.get('/clicks/by-user/:userId', async (c) => {
  try {
    const userId = c.req.param('userId')
    const limit = Math.min(Math.max(1, parseInt(c.req.query('limit') || '50', 10) || 50), 200)
    const offset = Math.max(0, parseInt(c.req.query('offset') || '0', 10) || 0)

    const db = c.env.DB

    const clicksResult = await db
      .prepare(
        `SELECT c.id, c.link_id, c.ip_address, c.country, c.user_agent, c.created_at
         FROM clicks c
         WHERE c.user_id = ?
         ORDER BY c.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(userId, limit, offset)
      .all()

    const totalCount = await db
      .prepare('SELECT COUNT(*) AS total FROM clicks WHERE user_id = ?')
      .bind(userId)
      .first()

    // Aggregate: most-clicked links for this user
    const topLinks = await db
      .prepare(
        `SELECT link_id, COUNT(*) AS count
         FROM clicks
         WHERE user_id = ?
         GROUP BY link_id
         ORDER BY count DESC
         LIMIT 10`
      )
      .bind(userId)
      .all()

    return c.json({
      clicks: clicksResult.results || [],
      total: totalCount?.total || 0,
      topLinks: topLinks.results || [],
      limit,
      offset,
    })
  } catch (err) {
    console.error('[admin/clicks/by-user]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════
//  LINK REVIEW
// ═══════════════════════════════════════════════════

// ── GET /api/admin/links/review ──────────────────────
// List all links with review info (admin only)

router.get('/links/review', async (c) => {
  try {
    const status = c.req.query('status')
    const user_id = c.req.query('user_id')
    const validStatuses = ['pending', 'approved', 'rejected', 'banned']

    const db = c.env.DB

    let query = `
      SELECT l.*, u.username AS owner_username,
             r.username AS reviewer_username,
             COALESCE(c.click_count, 0) AS click_count
      FROM nav_links l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN users r ON l.reviewed_by = r.id
      LEFT JOIN (
        SELECT link_id, COUNT(*) AS click_count
        FROM clicks
        GROUP BY link_id
      ) c ON l.id = c.link_id
    `
    const conditions = []
    const params = []

    if (status && validStatuses.includes(status)) {
      conditions.push('l.review_status = ?')
      params.push(status)
    }

    if (user_id) {
      conditions.push('l.user_id = ?')
      params.push(Number(user_id))
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ')
    }

    query += ' ORDER BY l.review_status ASC, l.created_at DESC'

    const linksResult = await db.prepare(query).bind(...params).all()

    // Parse tags JSON
    const links = (linksResult.results || []).map(link => {
      if (typeof link.tags === 'string') {
        try { link.tags = JSON.parse(link.tags) } catch { link.tags = [] }
      }
      return link
    })

    // Count by status
    const counts = await db
      .prepare('SELECT review_status, COUNT(*) AS count FROM nav_links GROUP BY review_status')
      .all()
    const statusCounts = {}
    if (counts.results) {
      for (const r of counts.results) {
        statusCounts[r.review_status] = r.count
      }
    }

    return c.json({
      links,
      statusCounts: {
        pending: statusCounts.pending || 0,
        approved: statusCounts.approved || 0,
        rejected: statusCounts.rejected || 0,
        banned: statusCounts.banned || 0,
      },
    })
  } catch (err) {
    console.error('[admin/links/review]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── PUT /api/admin/links/review/:linkId ──────────────
// Approve, reject, or ban a link

router.put('/links/review/:linkId', async (c) => {
  try {
    const linkId = c.req.param('linkId')
    const body = await c.req.json()
    const { action, reason } = body
    const currentUser = c.get('user')

    const validActions = ['approve', 'reject', 'ban']
    if (!validActions.includes(action)) {
      return c.json({ error: 'action 必须为 approve, reject 或 ban' }, 400)
    }

    const db = c.env.DB

    // Verify link exists
    const existing = await db
      .prepare('SELECT * FROM nav_links WHERE id = ?')
      .bind(linkId)
      .first()
    if (!existing) {
      return c.json({ error: '链接不存在' }, 404)
    }

    const reviewStatus = action === 'approve' ? 'approved' : (action === 'reject' ? 'rejected' : 'banned')

    // Build UPDATE: reject/ban also set is_public = 0 (auto-private)
    const updateFields = ['review_status = ?', 'review_reason = ?', 'reviewed_by = ?', "reviewed_at = datetime('now')"]
    const updateParams = [reviewStatus, reason || null, currentUser.id]
    if (action === 'reject' || action === 'ban') {
      updateFields.push('is_public = 0')
    }

    await db
      .prepare(
        `UPDATE nav_links SET ${updateFields.join(', ')} WHERE id = ?`
      )
      .bind(...updateParams, linkId)
      .run()

    // Fetch updated link
    const updated = await db
      .prepare(
        `SELECT l.*, u.username AS owner_username,
                r.username AS reviewer_username,
                COALESCE(c.click_count, 0) AS click_count
         FROM nav_links l
         LEFT JOIN users u ON l.user_id = u.id
         LEFT JOIN users r ON l.reviewed_by = r.id
         LEFT JOIN (
           SELECT link_id, COUNT(*) AS click_count
           FROM clicks
           GROUP BY link_id
         ) c ON l.id = c.link_id
         WHERE l.id = ?`
      )
      .bind(linkId)
      .first()

    if (updated && typeof updated.tags === 'string') {
      try { updated.tags = JSON.parse(updated.tags) } catch { updated.tags = [] }
    }

    const actionLabels = { approve: '已批准', reject: '已打回', ban: '已封禁' }
    return c.json({
      message: `链接 "${existing.title}" ${actionLabels[action]}`,
      link: updated,
    })
  } catch (err) {
    console.error('[admin/links/review]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════
//  CATEGORY REVIEW
// ═══════════════════════════════════════════════════

// ── GET /api/admin/categories/review ──────────────────

router.get('/categories/review', async (c) => {
  try {
    const status = c.req.query('status')
    const user_id = c.req.query('user_id')
    const validStatuses = ['pending', 'approved', 'rejected', 'banned']

    const db = c.env.DB

    let query = `
      SELECT c.*, u.username AS owner_username,
             r.username AS reviewer_username,
             (SELECT COUNT(*) FROM nav_links WHERE category_id = c.id) AS link_count
      FROM categories c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN users r ON c.reviewed_by = r.id
    `
    const conditions = ['c.user_id IS NOT NULL']  // Only user-owned categories
    const params = []

    if (status && validStatuses.includes(status)) {
      conditions.push('c.review_status = ?')
      params.push(status)
    }

    if (user_id) {
      conditions.push('c.user_id = ?')
      params.push(Number(user_id))
    }

    query += ' WHERE ' + conditions.join(' AND ')
    query += ' ORDER BY c.review_status ASC, c.created_at DESC'

    const categoriesResult = await db.prepare(query).bind(...params).all()

    // Count by status
    const counts = await db
      .prepare('SELECT review_status, COUNT(*) AS count FROM categories WHERE user_id IS NOT NULL GROUP BY review_status')
      .all()
    const statusCounts = {}
    if (counts.results) {
      for (const r of counts.results) {
        statusCounts[r.review_status] = r.count
      }
    }

    return c.json({
      categories: categoriesResult.results || [],
      statusCounts: {
        pending: statusCounts.pending || 0,
        approved: statusCounts.approved || 0,
        rejected: statusCounts.rejected || 0,
        banned: statusCounts.banned || 0,
      },
    })
  } catch (err) {
    console.error('[admin/categories/review]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── PUT /api/admin/categories/review/:categoryId ───────

router.put('/categories/review/:categoryId', async (c) => {
  try {
    const categoryId = c.req.param('categoryId')
    const body = await c.req.json()
    const { action, reason } = body
    const currentUser = c.get('user')

    const validActions = ['approve', 'reject', 'ban']
    if (!validActions.includes(action)) {
      return c.json({ error: 'action 必须为 approve, reject 或 ban' }, 400)
    }

    const db = c.env.DB

    // Verify category exists
    const existing = await db
      .prepare('SELECT * FROM categories WHERE id = ?')
      .bind(categoryId)
      .first()
    if (!existing) {
      return c.json({ error: '分类不存在' }, 404)
    }

    const reviewStatus = action === 'approve' ? 'approved' : (action === 'reject' ? 'rejected' : 'banned')

    // Build UPDATE: reject/ban also set is_public = 0 (auto-private)
    const updateFields = ['review_status = ?', 'review_reason = ?', 'reviewed_by = ?', "reviewed_at = datetime('now')"]
    const updateParams = [reviewStatus, reason || null, currentUser.id]
    if (action === 'reject' || action === 'ban') {
      updateFields.push('is_public = 0')
    }

    await db
      .prepare(
        `UPDATE categories SET ${updateFields.join(', ')} WHERE id = ?`
      )
      .bind(...updateParams, categoryId)
      .run()

    // Fetch updated category
    const updated = await db
      .prepare(
        `SELECT c.*, u.username AS owner_username,
                r.username AS reviewer_username,
                (SELECT COUNT(*) FROM nav_links WHERE category_id = c.id) AS link_count
         FROM categories c
         LEFT JOIN users u ON c.user_id = u.id
         LEFT JOIN users r ON c.reviewed_by = r.id
         WHERE c.id = ?`
      )
      .bind(categoryId)
      .first()

    const actionLabels = { approve: '已批准', reject: '已打回', ban: '已封禁' }
    return c.json({
      message: `分类 "${existing.label}" ${actionLabels[action]}`,
      category: updated,
    })
  } catch (err) {
    console.error('[admin/categories/review]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════
//  SETTINGS
// ═══════════════════════════════════════════════════

// ── GET /api/admin/settings ────────────────────

router.get('/settings', async (c) => {
  try {
    const db = c.env.DB
    const rows = await db
      .prepare('SELECT setting_key, setting_value FROM settings')
      .all()

    const settings = {}
    if (rows.results) {
      for (const r of rows.results) {
        settings[r.setting_key] = maskSensitive(r.setting_key, r.setting_value)
      }
    }

    return c.json({ settings })
  } catch (err) {
    console.error('[admin/settings]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── PUT /api/admin/settings ────────────────────

router.put('/settings', requireSuperAdmin, async (c) => {
  try {
    const body = await c.req.json()
    const {
      leaderboard_visibility,
      registration_enabled,
      allowed_email_domains,
      user_customization_enabled,
      user_hide_default_nav_enabled,
      search_enabled,
      ai_autocomplete_enabled,
      ai_provider,
      ai_api_key,
      ai_api_base,
      ai_model,
      favicon_priority,
      site_name, site_tagline, site_icon,
      default_theme,
      smtp_host, smtp_port, smtp_secure, smtp_user, smtp_pass, smtp_from,
    } = body

    const db = c.env.DB
    const updates = []

    if (leaderboard_visibility !== undefined) {
      if (!['public', 'admin', 'off'].includes(leaderboard_visibility)) {
        return c.json({ error: 'leaderboard_visibility 必须为 public, admin 或 off' }, 400)
      }
      updates.push(['leaderboard_visibility', leaderboard_visibility])
    }

    if (registration_enabled !== undefined) {
      updates.push(['registration_enabled', registration_enabled ? 'true' : 'false'])
    }

    if (allowed_email_domains !== undefined) {
      updates.push(['allowed_email_domains', String(allowed_email_domains).trim()])
    }

    if (user_customization_enabled !== undefined) {
      updates.push(['user_customization_enabled', user_customization_enabled ? 'true' : 'false'])
    }

    if (user_hide_default_nav_enabled !== undefined) {
      updates.push(['user_hide_default_nav_enabled', user_hide_default_nav_enabled ? 'true' : 'false'])
    }

    if (search_enabled !== undefined) {
      updates.push(['search_enabled', search_enabled ? 'true' : 'false'])
    }

    if (ai_autocomplete_enabled !== undefined) {
      updates.push(['ai_autocomplete_enabled', ai_autocomplete_enabled ? 'true' : 'false'])
    }

    if (ai_provider !== undefined) {
      if (!['deepseek', 'openai', 'custom'].includes(ai_provider)) {
        return c.json({ error: 'ai_provider 必须为 deepseek, openai 或 custom' }, 400)
      }
      updates.push(['ai_provider', ai_provider])
    }
    if (ai_api_key !== undefined && ai_api_key.trim() !== '') {
      updates.push(['ai_api_key', ai_api_key.trim()])
    }
    if (ai_api_base !== undefined) {
      updates.push(['ai_api_base', String(ai_api_base).slice(0, 500)])
    }
    if (ai_model !== undefined) {
      updates.push(['ai_model', String(ai_model).slice(0, 200)])
    }

    if (favicon_priority !== undefined) {
      const validSources = ['direct', 'google', 'favicon-im']
      if (!Array.isArray(favicon_priority) || !favicon_priority.every(s => validSources.includes(s))) {
        return c.json({ error: 'favicon_priority 必须是由 direct, google, favicon-im 组成的数组' }, 400)
      }
      if (favicon_priority.length !== 3) {
        return c.json({ error: 'favicon_priority 必须包含全部3个源' }, 400)
      }
      updates.push(['favicon_priority', JSON.stringify(favicon_priority)])
    }

    // Site branding — empty values delete the row so defaults take effect
    const brandingFields = [
      { key: 'site_name', value: site_name, maxLen: 100 },
      { key: 'site_tagline', value: site_tagline, maxLen: 200 },
      { key: 'site_icon', value: site_icon, maxLen: 500 },
    ]
    for (const { key, value, maxLen } of brandingFields) {
      if (value !== undefined) {
        const trimmed = String(value).trim()
        if (trimmed === '') {
          // Delete row so defaults kick in
          await db
            .prepare('DELETE FROM settings WHERE setting_key = ?')
            .bind(key)
            .run()
        } else {
          updates.push([key, trimmed.slice(0, maxLen)])
        }
      }
    }

    // Default theme
    if (default_theme !== undefined) {
      const validThemes = ['apple', 'sakura', 'mint', 'obsidian', 'glass', 'glass-light', 'midnight', 'cyberpunk', 'forest', 'brutal']
      if (!validThemes.includes(default_theme)) {
        return c.json({
          error: 'default_theme 必须为 apple, sakura, mint, obsidian, glass, glass-light, midnight, cyberpunk, forest 或 brutal'
        }, 400)
      }
      updates.push(['default_theme', default_theme])
    }

    // SMTP settings
    if (smtp_host !== undefined) updates.push(['smtp_host', smtp_host])
    if (smtp_port !== undefined) updates.push(['smtp_port', String(smtp_port)])
    if (smtp_secure !== undefined) updates.push(['smtp_secure', smtp_secure ? 'true' : 'false'])
    if (smtp_user !== undefined) updates.push(['smtp_user', smtp_user])
    if (smtp_pass !== undefined && smtp_pass !== '') updates.push(['smtp_pass', smtp_pass])
    if (smtp_from !== undefined) updates.push(['smtp_from', smtp_from])

    // UPSERT all settings
    for (const [key, value] of updates) {
      // D1 uses INSERT OR REPLACE which is equivalent to upsert
      await db
        .prepare(
          `INSERT OR REPLACE INTO settings (setting_key, setting_value, updated_at) VALUES (?, ?, datetime('now'))`
        )
        .bind(key, value)
        .run()
    }

    // Return all settings
    const rows = await db
      .prepare('SELECT setting_key, setting_value FROM settings')
      .all()

    const settings = {}
    if (rows.results) {
      for (const r of rows.results) {
        settings[r.setting_key] = r.setting_value
      }
    }

    return c.json({ settings, message: '设置已保存' })
  } catch (err) {
    console.error('[admin/settings]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/admin/settings/test-email ─────────────

router.post('/settings/test-email', requireSuperAdmin, async (c) => {
  try {
    const db = c.env.DB

    // Load SMTP settings from DB
    const rows = await db
      .prepare(
        "SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'smtp_%' OR setting_key = 'site_name'"
      )
      .all()

    const settings = {}
    if (rows.results) {
      for (const r of rows.results) {
        settings[r.setting_key] = r.setting_value
      }
    }

    const host = settings.smtp_host || c.env.SMTP_HOST || ''
    const port = parseInt(settings.smtp_port || c.env.SMTP_PORT || '587', 10)
    const user = settings.smtp_user || c.env.SMTP_USER || ''
    const pass = settings.smtp_pass || c.env.SMTP_PASS || ''
    const secure = (settings.smtp_secure || c.env.SMTP_SECURE || 'false') === 'true'
    const from = settings.smtp_from || c.env.SMTP_FROM || user || 'noreply@nax-nav.local'
    const siteName = settings.site_name || 'NAX'

    if (!host) {
      return c.json({ error: '邮件服务未配置：请先填写 SMTP 服务器地址' }, 500)
    }

    // Extract email from "Name <email>" or use as-is
    const emailMatch = from.match(/<([^>]+)>/)
    const targetEmail = emailMatch ? emailMatch[1] : from

    if (!targetEmail || !targetEmail.includes('@')) {
      return c.json({ error: '无法获取发件人邮箱，请先填写 SMTP 用户名或发件人地址' }, 400)
    }

    // In Cloudflare Workers, we can't use nodemailer.
    // We use MailChannels (free for Workers) or a direct SMTP fetch.
    // For this implementation, we use MailChannels' send API (available free for Cloudflare Workers)
    // as the most common approach. If SMTP_HOST is set to a non-MailChannels server,
    // we still attempt via fetch-based SMTP or provide a clear error.

    try {
      // Attempt to send via fetch-based email
      // MailChannels integration (free on Cloudflare Workers):
      // POST https://api.mailchannels.net/tx/v1/send
      // As an alternative, we can construct a raw SMTP request via TCP
      // For a Cloudflare Worker, the simplest approach is MailChannels

      const sendRequest = new Request('https://api.mailchannels.net/tx/v1/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: targetEmail }] }],
          from: { email: from, name: siteName },
          subject: `【${siteName}】SMTP 配置测试 — 验证码`,
          content: [
            {
              type: 'text/plain',
              value: `【${siteName}】SMTP 配置测试\n\n这是一封由管理员手动发送的 SMTP 配置测试邮件。\n\n如果您收到此邮件，说明邮件发送功能正常工作。\n\n—— ${siteName} · 安全认证系统`,
            },
            {
              type: 'text/html',
              value: `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"></head><body style="margin:0;padding:0;background-color:#0F0F12;font-family:-apple-system,sans-serif;"><table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 0;"><tr><td align="center"><table width="480" cellpadding="0" cellspacing="0" style="background-color:#1A1A1F;border-radius:16px;border:1px solid #27272A;"><tr><td style="padding:32px 40px 24px;text-align:center;"><h1 style="margin:0;font-size:24px;font-weight:800;color:#F5F5F5;">⚡ ${siteName}</h1></td></tr><tr><td style="padding:0 40px 32px;"><p style="margin:0 0 16px;font-size:16px;font-weight:600;color:#E5E5E5;">SMTP 配置测试</p><p style="margin:0 0 24px;font-size:14px;color:#A1A1AA;line-height:1.6;">您正在验证 SMTP 邮件服务配置。</p><table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 20px;background-color:rgba(34,197,94,0.08);border-radius:10px;border:1px solid rgba(34,197,94,0.2);"><span style="font-size:40px;line-height:1;">✅</span><p style="margin:12px 0 0;font-size:16px;font-weight:700;color:#22C55E;">邮件服务配置成功！</p><p style="margin:8px 0 0;font-size:12px;color:#71717A;">如果您收到此邮件，说明 SMTP 配置正确，邮件发送功能正常工作。</p></td></tr></table><p style="margin:24px 0 0;font-size:12px;color:#71717A;line-height:1.5;">这是一封由管理员手动发送的 SMTP 配置测试邮件。</p></td></tr><tr><td style="padding:20px 40px;background-color:#0F0F12;border-top:1px solid #27272A;"><p style="margin:0;font-size:11px;color:#52525B;text-align:center;">${siteName} · 安全认证系统</p></td></tr></table></td></tr></table></body></html>`,
            },
          ],
        }),
      })

      const mailResponse = await fetch(sendRequest)

      if (!mailResponse.ok) {
        const errText = await mailResponse.text()
        console.error('[admin/test-email] MailChannels error:', mailResponse.status, errText)
        return c.json({ error: `邮件发送失败：${mailResponse.status} ${errText.slice(0, 200)}` }, 500)
      }

      return c.json({ message: `测试邮件已发送至 ${targetEmail}，请检查收件箱` })
    } catch (mailErr) {
      console.error('[admin/test-email]', mailErr)
      return c.json({ error: `邮件发送失败：${mailErr.message}` }, 500)
    }
  } catch (err) {
    console.error('[admin/test-email]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

export default router
