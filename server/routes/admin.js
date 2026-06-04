import { Router } from 'express'
import pool from '../db.js'
import { requireAdmin } from '../middleware/auth.js'
import { resolveAndPersistCountry, resolveCountry } from '../services/geoip.js'

const router = Router()

// All admin routes require admin authentication
router.use(requireAdmin)

// ── GET /api/admin/users ──────────────────────────

router.get('/users', async (req, res) => {
  try {
    const [users] = await pool.query(
      'SELECT id, username, email, is_admin, created_at, updated_at FROM users ORDER BY created_at DESC',
    )
    res.json({ users })
  } catch (err) {
    console.error('[admin/users]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── DELETE /api/admin/users/:id ───────────────────

router.delete('/users/:id', async (req, res) => {
  try {
    const { id } = req.params

    // Prevent deleting yourself
    if (req.user && String(req.user.id) === String(id)) {
      return res.status(400).json({ error: '不能删除自己的账户' })
    }

    const [result] = await pool.query('DELETE FROM users WHERE id = ?', [id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '用户不存在' })
    }

    res.json({ message: '用户已删除' })
  } catch (err) {
    console.error('[admin/users/delete]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/admin/users/:id/promote ─────────────

router.post('/users/:id/promote', async (req, res) => {
  try {
    const { id } = req.params

    const [result] = await pool.query(
      'UPDATE users SET is_admin = 1 WHERE id = ?',
      [id],
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '用户不存在' })
    }

    res.json({ message: '已提升为管理员' })
  } catch (err) {
    console.error('[admin/users/promote]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/admin/analytics ──────────────────────
// Comprehensive click analytics

router.get('/analytics', async (req, res) => {
  try {
    // 1. Total clicks
    const [totalRow] = await pool.query('SELECT COUNT(*) AS total FROM clicks')
    const totalClicks = totalRow[0]?.total || 0

    // 2. Today's clicks
    const [todayRow] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks WHERE DATE(created_at) = CURDATE()',
    )
    const todayClicks = todayRow[0]?.total || 0

    // 3. This week's clicks
    const [weekRow] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)',
    )
    const weekClicks = weekRow[0]?.total || 0

    // 4. Per-link click counts
    const [linkStats] = await pool.query(
      `SELECT link_id, COUNT(*) AS count
       FROM clicks
       GROUP BY link_id
       ORDER BY count DESC`,
    )

    // 5. Hourly timeline (last 24 hours)
    const [hourly] = await pool.query(
      `SELECT HOUR(created_at) AS hour, COUNT(*) AS count
       FROM clicks
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
       GROUP BY HOUR(created_at)
       ORDER BY hour`,
    )

    // 6. Daily timeline (last 7 days)
    const [daily] = await pool.query(
      `SELECT DATE(created_at) AS date, COUNT(*) AS count
       FROM clicks
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       GROUP BY DATE(created_at)
       ORDER BY date`,
    )

    // 7. Country distribution — from clicks that have country cached
    const [countryRaw] = await pool.query(
      `SELECT country, COUNT(*) AS count
       FROM clicks
       WHERE country != ''
       GROUP BY country
       ORDER BY count DESC
       LIMIT 20`,
    )

    // 8. Unique IPs today
    const [uniqueIPs] = await pool.query(
      `SELECT COUNT(DISTINCT ip_address) AS total
       FROM clicks
       WHERE DATE(created_at) = CURDATE()`,
    )

    // 9. Top IPs
    const [topIPs] = await pool.query(
      `SELECT ip_address, country, COUNT(*) AS count
       FROM clicks
       GROUP BY ip_address, country
       ORDER BY count DESC
       LIMIT 20`,
    )

    // 10. User count
    const [userCount] = await pool.query('SELECT COUNT(*) AS total FROM users')

    res.json({
      overview: {
        totalClicks,
        todayClicks,
        weekClicks,
        totalUsers: userCount[0]?.total || 0,
        uniqueIPsToday: uniqueIPs[0]?.total || 0,
      },
      linkStats,
      hourlyTimeline: fillHourlyGaps(hourly),
      dailyTimeline: fillDailyGaps(daily),
      countryDistribution: countryRaw,
      topIPs,
    })
  } catch (err) {
    console.error('[admin/analytics]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/admin/analytics/enrich-countries ─────
// Resolve countries for unresolved IPs (async enhancement)

router.get('/analytics/enrich-countries', async (req, res) => {
  try {
    // Find IPs without country info
    const [unresolved] = await pool.query(
      `SELECT DISTINCT ip_address
       FROM clicks
       WHERE country = '' AND ip_address NOT IN ('127.0.0.1', '::1', 'localhost', '')
       LIMIT 100`,
    )

    if (unresolved.length === 0) {
      return res.json({ message: '所有IP已解析', resolved: 0, total: 0 })
    }

    let resolved = 0
    for (const row of unresolved) {
      const ip = row.ip_address
      // Strip IPv6 prefix
      const cleanIP = ip.startsWith('::ffff:') ? ip.slice(7) : ip
      const country = await resolveCountry(cleanIP)
      if (country !== '未知') {
        await pool.query(
          'UPDATE clicks SET country = ? WHERE ip_address = ?',
          [country, ip],
        )
        resolved++
      }
    }

    res.json({
      message: `已解析 ${resolved}/${unresolved.length} 个IP`,
      resolved,
      total: unresolved.length,
    })
  } catch (err) {
    console.error('[admin/enrich]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/admin/clicks?limit=50&offset=0 ───────

router.get('/clicks', async (req, res) => {
  try {
    const { limit = 50, offset = 0, link_id } = req.query
    const numLimit = Math.min(Math.max(1, parseInt(limit, 10) || 50), 200)
    const numOffset = Math.max(0, parseInt(offset, 10) || 0)

    let query = 'SELECT id, link_id, ip_address, country, user_agent, created_at FROM clicks'
    const params = []

    if (link_id) {
      query += ' WHERE link_id = ?'
      params.push(link_id)
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?'
    params.push(numLimit, numOffset)

    const [clicks] = await pool.query(query, params)
    const [total] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks' + (link_id ? ' WHERE link_id = ?' : ''),
      link_id ? [link_id] : [],
    )

    res.json({
      clicks,
      total: total[0]?.total || 0,
      limit: numLimit,
      offset: numOffset,
    })
  } catch (err) {
    console.error('[admin/clicks]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── Helpers ───────────────────────────────────────

/**
 * Fill gaps in hourly timeline (0-23 hours).
 */
function fillHourlyGaps(rows) {
  const map = {}
  for (const r of rows) map[r.hour] = r.count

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
    const d = r.date instanceof Date
      ? r.date.toISOString().slice(0, 10)
      : String(r.date).slice(0, 10)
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

export default router
