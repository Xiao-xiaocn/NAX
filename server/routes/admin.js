import { Router } from 'express'
import pool, { upsert } from '../db.js'
import { requireAdmin, requireSuperAdmin } from '../middleware/auth.js'
import { getMailConfig, sendVerificationEmail } from '../mailer.js'
import { loadAIConfig, normalizeBaseURL, AI_PERMISSION_FOLLOW_GLOBAL } from '../services/ai.js'
import { hashPassword } from '../services/password.js'

const router = Router()

// All admin routes require admin authentication
router.use(requireAdmin)

// ── GET /api/admin/users ──────────────────────────

router.get('/users', async (req, res) => {
  try {
    const [users] = await pool.query(
      'SELECT id, username, email, is_admin, is_super_admin, max_categories, max_links, hide_default_nav, can_customize, can_use_ai, created_at, updated_at FROM users ORDER BY created_at DESC',
    )
    res.json({ users })
  } catch (err) {
    console.error('[admin/users]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/admin/users ──────────────────────────

router.post('/users', requireSuperAdmin, async (req, res) => {
  try {
    const { username, email, password, is_admin, is_super_admin } = req.body

    // Protect super admin uniqueness
    if (is_super_admin) {
      const [existing] = await pool.query(
        'SELECT id, username FROM users WHERE is_super_admin = 1'
      )
      if (existing.length > 0) {
        return res.status(400).json({
          error: `超级管理员已存在 (${existing[0].username})，不能创建第二个超管`,
        })
      }
    }

    // Validate required fields
    if (!username || !email || !password) {
      return res.status(400).json({ error: '用户名、邮箱和密码为必填项' })
    }

    const uname = username.trim()
    const umail = email.trim().toLowerCase()

    if (uname.length < 2 || uname.length > 50) {
      return res.status(400).json({ error: '用户名需在2-50个字符之间' })
    }
    if (!/^[a-zA-Z0-9_一-鿿]+$/.test(uname)) {
      return res.status(400).json({ error: '用户名只能包含中英文、数字和下划线' })
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(umail)) {
      return res.status(400).json({ error: '邮箱格式不正确' })
    }
    if (password.length < 6 || password.length > 64) {
      return res.status(400).json({ error: '密码长度需在6-64位之间' })
    }

    // Check uniqueness
    const [existing] = await pool.query(
      'SELECT id FROM users WHERE username = ? OR email = ?',
      [uname, umail],
    )
    if (existing.length > 0) {
      return res.status(400).json({ error: '用户名或邮箱已被使用' })
    }

    // Create user
    const passwordHash = await hashPassword(password)
    const adminFlag = is_admin ? 1 : 0
    const superFlag = is_super_admin ? 1 : 0
    const [result] = await pool.query(
      `INSERT INTO users (username, email, password_hash, is_admin, is_super_admin, can_use_ai) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
      [uname, umail, passwordHash, adminFlag, superFlag, AI_PERMISSION_FOLLOW_GLOBAL],
    )

    const user = {
      id: result.insertId,
      username: uname,
      email: umail,
      is_admin: adminFlag,
      is_super_admin: superFlag,
    }

    res.status(201).json({ message: '用户创建成功', user })
  } catch (err) {
    console.error('[admin/users/create]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── DELETE /api/admin/users/:id ───────────────────

router.delete('/users/:id', requireSuperAdmin, async (req, res) => {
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

router.post('/users/:id/promote', requireSuperAdmin, async (req, res) => {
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

// ── POST /api/admin/users/:id/demote ──────────────

router.post('/users/:id/demote', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params

    // Prevent demoting yourself
    if (req.user && String(req.user.id) === String(id)) {
      return res.status(400).json({ error: '不能降级自己的账户' })
    }

    // Prevent demoting super admin
    const [target] = await pool.query(
      'SELECT is_super_admin, username FROM users WHERE id = ?',
      [id],
    )
    if (target.length === 0) {
      return res.status(404).json({ error: '用户不存在' })
    }
    if (target[0].is_super_admin) {
      return res.status(400).json({ error: '不能降级超级管理员' })
    }

    const [result] = await pool.query(
      'UPDATE users SET is_admin = 0 WHERE id = ? AND is_super_admin = 0',
      [id],
    )
    if (result.affectedRows === 0) {
      return res.status(400).json({ error: '操作失败，用户可能不存在或是超级管理员' })
    }

    res.json({ message: `已降级用户 "${target[0].username}" 为普通用户` })
  } catch (err) {
    console.error('[admin/users/demote]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/admin/analytics ──────────────────────
// Comprehensive click analytics

router.get('/analytics', async (req, res) => {
  try {
    // 时间范围（用参数传递，避免各数据库日期函数差异）
    const now = new Date()
    const dayStart = new Date(now)
    dayStart.setHours(0, 0, 0, 0)
    const dayEnd = new Date(dayStart)
    dayEnd.setDate(dayEnd.getDate() + 1)
    const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60_000)
    const dayWindowStart = new Date(now.getTime() - 24 * 60 * 60_000)

    // 1. Total clicks
    const [totalRow] = await pool.query('SELECT COUNT(*) AS total FROM clicks')
    const totalClicks = totalRow[0]?.total || 0

    // 2. Today's clicks
    const [todayRow] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks WHERE created_at >= ? AND created_at < ?',
      [dayStart, dayEnd],
    )
    const todayClicks = todayRow[0]?.total || 0

    // 3. This week's clicks
    const [weekRow] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks WHERE created_at >= ?',
      [weekStart],
    )
    const weekClicks = weekRow[0]?.total || 0

    // 4. Per-link click counts（关联 nav_links 返回可读标题）
    const [linkStats] = await pool.query(
      `SELECT c.link_id,
              MAX(l.title) AS link_title,
              MAX(l.url) AS link_url,
              COUNT(*) AS count
       FROM clicks c
       LEFT JOIN nav_links l ON l.id = c.link_id
       GROUP BY c.link_id
       ORDER BY count DESC`,
    )

    // 5 & 6. 时间序列（最近 7 天）— 在 JS 内聚合，避免 HOUR()/DATE() 的方言差异
    const [timelineRows] = await pool.query(
      'SELECT created_at FROM clicks WHERE created_at >= ?',
      [weekStart],
    )
    const hourlyMap = new Map()
    const dailyMap = new Map()
    for (const row of timelineRows) {
      const created = row.created_at instanceof Date ? row.created_at : new Date(row.created_at)
      if (Number.isNaN(created.getTime())) continue

      if (created >= dayWindowStart) {
        const hour = created.getHours()
        hourlyMap.set(hour, (hourlyMap.get(hour) || 0) + 1)
      }

      const dateKey = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}-${String(created.getDate()).padStart(2, '0')}`
      dailyMap.set(dateKey, (dailyMap.get(dateKey) || 0) + 1)
    }
    const hourly = [...hourlyMap].map(([hour, count]) => ({ hour, count }))
    const daily = [...dailyMap].map(([date, count]) => ({ date, count }))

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
       WHERE created_at >= ? AND created_at < ?`,
      [dayStart, dayEnd],
    )

    // 8.1 环比数据：昨日点击数/独立 IP、前 7 天点击数
    const yesterdayStart = new Date(dayStart)
    yesterdayStart.setDate(yesterdayStart.getDate() - 1)
    const [yesterdayRow] = await pool.query(
      `SELECT COUNT(*) AS total, COUNT(DISTINCT ip_address) AS ips
       FROM clicks
       WHERE created_at >= ? AND created_at < ?`,
      [yesterdayStart, dayStart],
    )
    const prevWeekStart = new Date(weekStart.getTime() - 7 * 24 * 60 * 60_000)
    const [prevWeekRow] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks WHERE created_at >= ? AND created_at < ?',
      [prevWeekStart, weekStart],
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
        yesterdayClicks: yesterdayRow[0]?.total || 0,
        yesterdayUniqueIPs: yesterdayRow[0]?.ips || 0,
        prevWeekClicks: prevWeekRow[0]?.total || 0,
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

// ── GET /api/admin/clicks?limit=50&offset=0&link_id=&q= ───────

router.get('/clicks', async (req, res) => {
  try {
    const { limit = 50, offset = 0, link_id, q } = req.query
    const numLimit = Math.min(Math.max(1, parseInt(limit, 10) || 50), 200)
    const numOffset = Math.max(0, parseInt(offset, 10) || 0)

    const fromClause = 'FROM clicks c LEFT JOIN nav_links l ON l.id = c.link_id'
    const filters = []
    const filterParams = []

    if (link_id) {
      filters.push('c.link_id = ?')
      filterParams.push(link_id)
    }
    if (q) {
      const keyword = `%${String(q).toLowerCase()}%`
      filters.push('(LOWER(c.link_id) LIKE ? OR LOWER(l.title) LIKE ? OR LOWER(l.url) LIKE ?)')
      filterParams.push(keyword, keyword, keyword)
    }
    const whereClause = filters.length ? ` WHERE ${filters.join(' AND ')}` : ''

    const [clicks] = await pool.query(
      `SELECT c.id, c.link_id, l.title AS link_title, l.url AS link_url,
              c.ip_address, c.country, c.user_agent, c.created_at
       ${fromClause}${whereClause}
       ORDER BY c.created_at DESC
       LIMIT ? OFFSET ?`,
      [...filterParams, numLimit, numOffset],
    )

    const [total] = await pool.query(
      `SELECT COUNT(*) AS total ${fromClause}${whereClause}`,
      filterParams,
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

// ── User Permissions ──────────────────────────────

// GET /api/admin/users/:id/permissions
router.get('/users/:id/permissions', async (req, res) => {
  try {
    const { id } = req.params
    const [rows] = await pool.query(
      'SELECT id, username, email, is_admin, is_super_admin, max_categories, max_links, hide_default_nav, can_customize, can_use_ai FROM users WHERE id = ?',
      [id],
    )
    if (rows.length === 0) {
      return res.status(404).json({ error: '用户不存在' })
    }
    res.json({ user: rows[0] })
  } catch (err) {
    console.error('[admin/permissions]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// PUT /api/admin/users/:id/permissions
router.put('/users/:id/permissions', async (req, res) => {
  try {
    const { id } = req.params
    const { max_categories, max_links, hide_default_nav, can_customize, can_use_ai } = req.body

    // Prevent privilege escalation: only super admin can modify admins/super admins
    const [target] = await pool.query(
      'SELECT id, username, is_admin, is_super_admin FROM users WHERE id = ?',
      [id],
    )
    if (target.length === 0) {
      return res.status(404).json({ error: '用户不存在' })
    }
    if (!req.user.is_super_admin) {
      if (target[0].is_super_admin) {
        return res.status(403).json({ error: '无权修改超级管理员的权限' })
      }
      if (target[0].is_admin) {
        return res.status(403).json({ error: '无权修改管理员的权限，仅超级管理员可操作' })
      }
    }

    const updates = []
    const params = []
    if (max_categories !== undefined) { updates.push('max_categories = ?'); params.push(Number(max_categories)) }
    if (max_links !== undefined) { updates.push('max_links = ?'); params.push(Number(max_links)) }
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
      // 三态：null/2=跟随全局，1=允许，0=禁止
      updates.push('can_use_ai = ?')
      params.push(
        can_use_ai === null || Number(can_use_ai) === AI_PERMISSION_FOLLOW_GLOBAL
          ? AI_PERMISSION_FOLLOW_GLOBAL
          : (can_use_ai ? 1 : 0),
      )
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: '无更新字段' })
    }

    params.push(id)
    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params)

    const [rows] = await pool.query(
      'SELECT id, username, email, is_admin, is_super_admin, max_categories, max_links, hide_default_nav, can_customize, can_use_ai FROM users WHERE id = ?',
      [id],
    )
    res.json({ user: rows[0], message: '权限已更新' })
  } catch (err) {
    console.error('[admin/permissions]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/admin/clicks/per-link/:linkId ─────────
// Detailed click records for a specific link

router.get('/clicks/per-link/:linkId', async (req, res) => {
  try {
    const { linkId } = req.params
    const { limit = 50, offset = 0 } = req.query
    const numLimit = Math.min(Math.max(1, parseInt(limit, 10) || 50), 200)
    const numOffset = Math.max(0, parseInt(offset, 10) || 0)

    const [clicks] = await pool.query(
      `SELECT c.id, c.link_id, c.user_id, u.username, c.ip_address, c.country, c.user_agent, c.created_at
       FROM clicks c
       LEFT JOIN users u ON c.user_id = u.id
       WHERE c.link_id = ?
       ORDER BY c.created_at DESC
       LIMIT ? OFFSET ?`,
      [linkId, numLimit, numOffset],
    )

    const [total] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks WHERE link_id = ?',
      [linkId],
    )

    // Per-link stats: daily breakdown (last 7 days)
    const [dailyRows] = await pool.query(
      'SELECT created_at FROM clicks WHERE link_id = ? AND created_at >= ?',
      [linkId, new Date(Date.now() - 7 * 24 * 60 * 60_000)],
    )
    const dailyMap = new Map()
    for (const row of dailyRows) {
      const created = row.created_at instanceof Date ? row.created_at : new Date(row.created_at)
      if (Number.isNaN(created.getTime())) continue
      const dateKey = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}-${String(created.getDate()).padStart(2, '0')}`
      dailyMap.set(dateKey, (dailyMap.get(dateKey) || 0) + 1)
    }
    const daily = [...dailyMap]
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date))

    res.json({
      clicks,
      total: total[0]?.total || 0,
      dailyTimeline: daily,
      limit: numLimit,
      offset: numOffset,
    })
  } catch (err) {
    console.error('[admin/clicks/per-link]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/admin/clicks/by-user/:userId ──────────
// Click records for a specific user

router.get('/clicks/by-user/:userId', async (req, res) => {
  try {
    const { userId } = req.params
    const { limit = 50, offset = 0 } = req.query
    const numLimit = Math.min(Math.max(1, parseInt(limit, 10) || 50), 200)
    const numOffset = Math.max(0, parseInt(offset, 10) || 0)

    const [clicks] = await pool.query(
      `SELECT c.id, c.link_id, c.ip_address, c.country, c.user_agent, c.created_at
       FROM clicks c
       WHERE c.user_id = ?
       ORDER BY c.created_at DESC
       LIMIT ? OFFSET ?`,
      [userId, numLimit, numOffset],
    )

    const [total] = await pool.query(
      'SELECT COUNT(*) AS total FROM clicks WHERE user_id = ?',
      [userId],
    )

    // Aggregate: most-clicked links for this user
    const [topLinks] = await pool.query(
      `SELECT link_id, COUNT(*) AS count
       FROM clicks
       WHERE user_id = ?
       GROUP BY link_id
       ORDER BY count DESC
       LIMIT 10`,
      [userId],
    )

    res.json({
      clicks,
      total: total[0]?.total || 0,
      topLinks,
      limit: numLimit,
      offset: numOffset,
    })
  } catch (err) {
    console.error('[admin/clicks/by-user]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET/PUT /api/admin/settings ────────────────────
// Leaderboard visibility & other app config

// Sensitive keys that should never be returned in full to any admin
const SENSITIVE_KEYS = new Set([
  'ai_api_key',
  'smtp_pass',
  'resend_api_key',
])

function maskSensitive(key, value) {
  if (!SENSITIVE_KEYS.has(key) || !value) return value
  // Show first 3 + last 4 chars, mask the rest (enough to distinguish keys)
  return value.length <= 7
    ? '****'
    : value.slice(0, 3) + '****' + value.slice(-4)
}

router.get('/settings', requireSuperAdmin, async (_req, res) => {
  try {
    const [rows] = await pool.query('SELECT setting_key, setting_value FROM settings')
    const settings = {}
    for (const r of rows) {
      settings[r.setting_key] = maskSensitive(r.setting_key, r.setting_value)
    }
    res.json({ settings })
  } catch (err) {
    console.error('[admin/settings]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.put('/settings', requireSuperAdmin, async (req, res) => {
  try {
    const {
      leaderboard_visibility,
      registration_enabled,
      allowed_email_domains,
      user_customization_enabled,
      user_hide_default_nav_enabled,
      user_ai_enabled,
      search_enabled,
      ai_autocomplete_enabled,
      ai_provider,
      ai_api_key,
      ai_api_base,
      ai_model,
      favicon_priority,
      site_name, site_tagline, site_icon,
      default_theme,
      default_light_theme, default_dark_theme,
      smtp_host, smtp_port, smtp_secure, smtp_user, smtp_pass, smtp_from,
      mail_provider, resend_api_key, resend_from,
    } = req.body

    const updates = []

    if (leaderboard_visibility !== undefined) {
      if (!['public', 'admin', 'off'].includes(leaderboard_visibility)) {
        return res.status(400).json({ error: 'leaderboard_visibility 必须为 public, admin 或 off' })
      }
      updates.push(['leaderboard_visibility', leaderboard_visibility])
    }

    if (registration_enabled !== undefined) {
      updates.push(['registration_enabled', registration_enabled ? 'true' : 'false'])
    }

    if (allowed_email_domains !== undefined) {
      // 逗号分割，去空格，去空项，存入原始用户输入（不强制格式化，方便用户自行编辑）
      updates.push(['allowed_email_domains', String(allowed_email_domains).trim()])
    }

    if (user_customization_enabled !== undefined) {
      updates.push(['user_customization_enabled', user_customization_enabled ? 'true' : 'false'])
    }

    if (user_hide_default_nav_enabled !== undefined) {
      updates.push(['user_hide_default_nav_enabled', user_hide_default_nav_enabled ? 'true' : 'false'])
    }

    if (user_ai_enabled !== undefined) {
      updates.push(['user_ai_enabled', user_ai_enabled ? 'true' : 'false'])
    }

    if (search_enabled !== undefined) {
      updates.push(['search_enabled', search_enabled ? 'true' : 'false'])
    }

    if (ai_autocomplete_enabled !== undefined) {
      updates.push(['ai_autocomplete_enabled', ai_autocomplete_enabled ? 'true' : 'false'])
    }

    if (ai_provider !== undefined) {
      if (!['deepseek', 'custom'].includes(ai_provider)) {
        return res.status(400).json({ error: 'ai_provider 必须为 deepseek 或 custom' })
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
        return res.status(400).json({ error: 'favicon_priority 必须是由 direct, google, favicon-im 组成的数组' })
      }
      if (favicon_priority.length !== 3) {
        return res.status(400).json({ error: 'favicon_priority 必须包含全部3个源' })
      }
      updates.push(['favicon_priority', JSON.stringify(favicon_priority)])
    }

    // Site branding — empty values delete the row so .env defaults take effect
    const brandingFields = [
      { key: 'site_name', value: site_name, maxLen: 100 },
      { key: 'site_tagline', value: site_tagline, maxLen: 200 },
      { key: 'site_icon', value: site_icon, maxLen: 500 },
    ]
    for (const { key, value, maxLen } of brandingFields) {
      if (value !== undefined) {
        const trimmed = String(value).trim()
        if (trimmed === '') {
          // Delete row so .env / code defaults kick in
          await pool.query('DELETE FROM settings WHERE setting_key = ?', [key])
        } else {
          updates.push([key, trimmed.slice(0, maxLen)])
        }
      }
    }

    // Default theme
    // Default theme (legacy single value) + separate light/dark defaults
    const LIGHT_THEME_IDS = ['apple', 'sakura', 'mint', 'glass-light', 'brutal']
    const DARK_THEME_IDS = ['midnight', 'obsidian', 'glass', 'cyberpunk', 'forest']

    if (default_theme !== undefined) {
      if (![...LIGHT_THEME_IDS, ...DARK_THEME_IDS].includes(default_theme)) {
        return res.status(400).json({ error: 'default_theme 值不合法' })
      }
      updates.push(['default_theme', default_theme])
    }
    if (default_light_theme !== undefined) {
      if (!LIGHT_THEME_IDS.includes(default_light_theme)) {
        return res.status(400).json({ error: `default_light_theme 必须为 ${LIGHT_THEME_IDS.join(', ')}` })
      }
      updates.push(['default_light_theme', default_light_theme])
    }
    if (default_dark_theme !== undefined) {
      if (!DARK_THEME_IDS.includes(default_dark_theme)) {
        return res.status(400).json({ error: `default_dark_theme 必须为 ${DARK_THEME_IDS.join(', ')}` })
      }
      updates.push(['default_dark_theme', default_dark_theme])
    }

    // SMTP settings (store as-is, mailer reads from DB)
    if (smtp_host !== undefined) updates.push(['smtp_host', smtp_host])
    if (smtp_port !== undefined) updates.push(['smtp_port', String(smtp_port)])
    if (smtp_secure !== undefined) updates.push(['smtp_secure', smtp_secure ? 'true' : 'false'])
    if (smtp_user !== undefined) updates.push(['smtp_user', smtp_user])
    if (smtp_pass !== undefined && smtp_pass !== '') updates.push(['smtp_pass', smtp_pass])
    if (smtp_from !== undefined) updates.push(['smtp_from', smtp_from])

    // Mail provider selection (smtp | resend)
    if (mail_provider !== undefined) {
      if (!['smtp', 'resend'].includes(mail_provider)) {
        return res.status(400).json({ error: 'mail_provider 必须为 smtp 或 resend' })
      }
      updates.push(['mail_provider', mail_provider])
    }
    if (resend_api_key !== undefined && String(resend_api_key).trim() !== '') {
      updates.push(['resend_api_key', String(resend_api_key).trim()])
    }
    if (resend_from !== undefined) {
      updates.push(['resend_from', String(resend_from).trim().slice(0, 200)])
    }

    for (const [key, value] of updates) {
      await upsert('settings', { setting_key: key, setting_value: value }, ['setting_key'])
    }

    // Reset mailer transporter/cache if mail settings changed
    if (updates.some(([k]) => k.startsWith('smtp_') || k.startsWith('resend_') || k === 'mail_provider')) {
      try {
        const { resetTransporter } = await import('../mailer.js')
        resetTransporter()
      } catch { /* non-critical */ }
    }

    const [rows] = await pool.query('SELECT setting_key, setting_value FROM settings')
    const settings = {}
    for (const r of rows) {
      settings[r.setting_key] = maskSensitive(r.setting_key, r.setting_value)
    }
    res.json({ settings, message: '设置已保存' })
  } catch (err) {
    console.error('[admin/settings]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/admin/settings/test-email ─────────────

router.post('/settings/test-email', requireSuperAdmin, async (req, res) => {
  try {
    // Reset cached config so it picks up any newly-saved settings
    const { resetTransporter } = await import('../mailer.js')
    resetTransporter()

    const cfg = await getMailConfig()
    const targetEmail = req.user?.email || ''

    if (!targetEmail || !targetEmail.includes('@')) {
      return res.status(400).json({ error: '无法获取当前管理员邮箱，请重新登录后重试' })
    }

    await sendVerificationEmail(targetEmail, '000000', 'test')

    const providerLabel = cfg.provider === 'resend' ? 'Resend' : 'SMTP'
    const isStub = (cfg.provider === 'resend' && !cfg.apiKey) || (cfg.provider === 'smtp' && !cfg.host)
    if (isStub) {
      return res.json({
        message: `开发模式：${providerLabel} 未配置，测试邮件未真实发送，内容已输出到 API 控制台`,
      })
    }
    res.json({ message: `测试邮件已通过 ${providerLabel} 发送至 ${targetEmail}，请检查收件箱` })
  } catch (err) {
    console.error('[admin/test-email]', err)
    const code = err.code || ''
    const response = err.response || err.message || ''
    if (code === 'ESMTP_NOT_CONFIGURED' || code === 'ERESEND_NOT_CONFIGURED' || code.startsWith('ERESEND_')) {
      return res.status(500).json({ error: err.message })
    }
    if (code === 'EAUTH' || /535|auth|login fail/i.test(response)) {
      return res.status(500).json({ error: `SMTP认证失败：${response}` })
    }
    if (code === 'ECONNECTION' || code === 'ETIMEDOUT' || /connect|timeout|socket/i.test(response)) {
      return res.status(500).json({ error: `无法连接邮件服务器：${response}` })
    }
    res.status(500).json({ error: `邮件发送失败：${response || err.message}` })
  }
})

// ── POST /api/admin/ai/test ───────────────────────
// Verify the saved AI provider configuration.

router.post('/ai/test', requireSuperAdmin, async (req, res) => {
  try {
    const cfg = await loadAIConfig()

    if (!cfg.apiKey) {
      return res.status(400).json({ error: '未配置 AI API Key，请先填写并保存' })
    }

    let apiBase
    try {
      apiBase = await normalizeBaseURL(cfg.apiBase)
    } catch (err) {
      return res.status(400).json({ error: err.message })
    }

    const startedAt = Date.now()
    let response
    try {
      response = await fetch(`${apiBase}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(20000),
        redirect: 'manual',
      })
    } catch (err) {
      return res.status(502).json({
        error: `无法连接 AI 服务：${err.name === 'TimeoutError' ? '请求超时（20s）' : err.message}`,
      })
    }

    const latency = Date.now() - startedAt

    if (response.status >= 300 && response.status < 400) {
      return res.status(502).json({ error: 'AI 服务返回了重定向，已拒绝（SSRF 防护）' })
    }
    if (!response.ok) {
      const raw = await response.text().catch(() => '')
      let detail = ''
      try {
        const data = JSON.parse(raw)
        detail = data.error?.message || data.message || ''
      } catch {
        detail = raw.slice(0, 200)
      }
      return res.status(502).json({
        error: `AI 服务返回 ${response.status}${detail ? `：${detail}` : ''}`,
      })
    }

    await response.json().catch(() => null)

    res.json({
      ok: true,
      provider: cfg.provider,
      model: cfg.model,
      latency,
      message: `连接成功（${latency}ms）`,
    })
  } catch (err) {
    console.error('[admin/ai-test]', err)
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
 * 与 dailyMap 一致使用服务器本地日期，避免 UTC 换算导致日期错位。
 */
function localDateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function fillDailyGaps(rows) {
  const map = {}
  for (const r of rows) {
    const d = r.date instanceof Date ? localDateKey(r.date) : String(r.date).slice(0, 10)
    map[d] = r.count
  }

  const result = []
  const now = new Date()
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now)
    d.setDate(d.getDate() - i)
    const key = localDateKey(d)
    result.push({
      date: key,
      count: map[key] || 0,
    })
  }

  return result
}

// ── GET /api/admin/links/review ──────────────────────
// List all links with review info (admin only)

router.get('/links/review', async (req, res) => {
  try {
    const { status, user_id } = req.query
    const validStatuses = ['pending', 'approved', 'rejected', 'banned']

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

    const [links] = await pool.query(query, params)

    // Parse tags JSON
    for (const link of links) {
      if (typeof link.tags === 'string') {
        try { link.tags = JSON.parse(link.tags) } catch { link.tags = [] }
      }
    }

    // Count by status
    const [counts] = await pool.query(
      'SELECT review_status, COUNT(*) AS count FROM nav_links GROUP BY review_status'
    )
    const statusCounts = {}
    for (const r of counts) {
      statusCounts[r.review_status] = r.count
    }

    res.json({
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
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── PUT /api/admin/links/review/:linkId ──────────────
// Approve, reject, or ban a link

router.put('/links/review/:linkId', async (req, res) => {
  try {
    const { linkId } = req.params
    const { action, reason } = req.body

    const validActions = ['approve', 'reject', 'ban']
    if (!validActions.includes(action)) {
      return res.status(400).json({ error: 'action 必须为 approve, reject 或 ban' })
    }

    // Verify link exists
    const [existing] = await pool.query('SELECT * FROM nav_links WHERE id = ?', [linkId])
    if (existing.length === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }

    const reviewStatus = action === 'approve' ? 'approved' : (action === 'reject' ? 'rejected' : 'banned')

    // Build UPDATE: reject/ban also set is_public = 0 (auto-private)
    const updateFields = ['review_status = ?', 'review_reason = ?', 'reviewed_by = ?', 'reviewed_at = ?']
    const updateParams = [reviewStatus, reason || null, req.user.id, new Date()]
    if (action === 'reject' || action === 'ban') {
      updateFields.push('is_public = 0')
    }

    await pool.query(
      `UPDATE nav_links SET ${updateFields.join(', ')} WHERE id = ?`,
      [...updateParams, linkId],
    )

    // Fetch updated link
    const [rows] = await pool.query(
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
       WHERE l.id = ?`,
      [linkId],
    )
    if (typeof rows[0]?.tags === 'string') {
      try { rows[0].tags = JSON.parse(rows[0].tags) } catch { rows[0].tags = [] }
    }

    const actionLabels = { approve: '已批准', reject: '已打回', ban: '已封禁' }
    res.json({
      message: `链接 "${existing[0].title}" ${actionLabels[action]}`,
      link: rows[0],
    })
  } catch (err) {
    console.error('[admin/links/review]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ═══════════════════════════════════════════════════════
//  CATEGORY REVIEW (admin)
// ═══════════════════════════════════════════════════════

// ── GET /api/admin/categories/review ──────────────────

router.get('/categories/review', async (req, res) => {
  try {
    const { status, user_id } = req.query
    const validStatuses = ['pending', 'approved', 'rejected', 'banned']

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

    const [categories] = await pool.query(query, params)

    // Count by status
    const [counts] = await pool.query(
      'SELECT review_status, COUNT(*) AS count FROM categories WHERE user_id IS NOT NULL GROUP BY review_status'
    )
    const statusCounts = {}
    for (const r of counts) {
      statusCounts[r.review_status] = r.count
    }

    res.json({
      categories,
      statusCounts: {
        pending: statusCounts.pending || 0,
        approved: statusCounts.approved || 0,
        rejected: statusCounts.rejected || 0,
        banned: statusCounts.banned || 0,
      },
    })
  } catch (err) {
    console.error('[admin/categories/review]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── PUT /api/admin/categories/review/:categoryId ───────

router.put('/categories/review/:categoryId', async (req, res) => {
  try {
    const { categoryId } = req.params
    const { action, reason } = req.body

    const validActions = ['approve', 'reject', 'ban']
    if (!validActions.includes(action)) {
      return res.status(400).json({ error: 'action 必须为 approve, reject 或 ban' })
    }

    // Verify category exists
    const [existing] = await pool.query('SELECT * FROM categories WHERE id = ?', [categoryId])
    if (existing.length === 0) {
      return res.status(404).json({ error: '分类不存在' })
    }

    const reviewStatus = action === 'approve' ? 'approved' : (action === 'reject' ? 'rejected' : 'banned')

    // Build UPDATE: reject/ban also set is_public = 0 (auto-private)
    const updateFields = ['review_status = ?', 'review_reason = ?', 'reviewed_by = ?', 'reviewed_at = ?']
    const updateParams = [reviewStatus, reason || null, req.user.id, new Date()]
    if (action === 'reject' || action === 'ban') {
      updateFields.push('is_public = 0')
    }

    await pool.query(
      `UPDATE categories SET ${updateFields.join(', ')} WHERE id = ?`,
      [...updateParams, categoryId],
    )

    // Fetch updated category
    const [rows] = await pool.query(
      `SELECT c.*, u.username AS owner_username,
              r.username AS reviewer_username,
              (SELECT COUNT(*) FROM nav_links WHERE category_id = c.id) AS link_count
       FROM categories c
       LEFT JOIN users u ON c.user_id = u.id
       LEFT JOIN users r ON c.reviewed_by = r.id
       WHERE c.id = ?`,
      [categoryId],
    )

    const actionLabels = { approve: '已批准', reject: '已打回', ban: '已封禁' }
    res.json({
      message: `分类 "${existing[0].label}" ${actionLabels[action]}`,
      category: rows[0],
    })
  } catch (err) {
    console.error('[admin/categories/review]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

export default router
