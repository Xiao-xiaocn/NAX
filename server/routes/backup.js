import { Router } from 'express'
import db, { createSession } from '../db.js'
import { requireSuperAdmin } from '../middleware/auth.js'

const router = Router()

router.use(requireSuperAdmin)

const USER_COLUMNS = [
  'id', 'username', 'email', 'is_admin', 'is_super_admin',
  'max_categories', 'max_links', 'hide_default_nav', 'hide_nav_pref',
  'can_customize', 'can_use_ai', 'hover_enabled', 'hover_delay',
  'password_hash', 'created_at', 'updated_at',
]
const CATEGORY_COLUMNS = [
  'id', 'label', 'icon', 'sort_order', 'user_id', 'is_public',
  'review_status', 'review_reason', 'reviewed_by', 'reviewed_at',
  'created_at', 'updated_at',
]
const LINK_COLUMNS = [
  'id', 'title', 'description', 'url', 'icon', 'tags', 'category_id',
  'sort_order', 'user_id', 'is_public', 'review_status', 'review_reason',
  'reviewed_by', 'reviewed_at', 'created_at', 'updated_at',
]
const CLICK_COLUMNS = ['id', 'link_id', 'user_id', 'ip_address', 'country', 'user_agent', 'created_at']
const SETTINGS_COLUMNS = ['setting_key', 'setting_value', 'updated_at']

const DATE_FIELDS = new Set(['created_at', 'updated_at', 'reviewed_at'])

function toDateTime(value) {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function normalizeRow(raw, columns, { tags = false } = {}) {
  const row = {}
  for (const column of columns) {
    if (raw[column] !== undefined) row[column] = raw[column]
  }
  for (const key of Object.keys(row)) {
    if (DATE_FIELDS.has(key)) row[key] = toDateTime(row[key])
  }
  if (tags) {
    if (row.tags === undefined) {
      row.tags = '[]'
    } else if (typeof row.tags === 'string') {
      try { JSON.parse(row.tags) } catch { row.tags = '[]' }
    } else {
      row.tags = JSON.stringify(row.tags ?? [])
    }
  }
  return row
}

async function insertRows(session, table, columns, rows, options) {
  for (const raw of rows) {
    const row = normalizeRow(raw, columns, options)
    const keys = Object.keys(row)
    if (keys.length === 0) continue
    const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`
    await session.query(sql, keys.map((key) => row[key]))
  }
}

router.get('/export', async (_req, res) => {
  try {
    const [users] = await db.query('SELECT * FROM users ORDER BY id')
    const [categories] = await db.query('SELECT * FROM categories ORDER BY id')
    const [navLinks] = await db.query('SELECT * FROM nav_links ORDER BY id')
    const [clicks] = await db.query('SELECT * FROM clicks ORDER BY id')
    const [settings] = await db.query('SELECT * FROM settings ORDER BY setting_key')

    for (const link of navLinks) {
      if (typeof link.tags === 'string') {
        try { link.tags = JSON.parse(link.tags) } catch { link.tags = [] }
      }
    }

    const payload = {
      format: 'nax-full-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      dialect: db.dialect,
      counts: {
        users: users.length,
        categories: categories.length,
        navLinks: navLinks.length,
        clicks: clicks.length,
        settings: settings.length,
      },
      data: { users, categories, navLinks, clicks, settings },
    }

    const filename = `nax-full-backup-${new Date().toISOString().slice(0, 10)}.json`
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(JSON.stringify(payload, null, 2))
  } catch (err) {
    console.error('[admin/backup/export]', err)
    res.status(500).json({ error: '导出备份失败' })
  }
})

router.post('/restore', async (req, res) => {
  const body = req.body || {}
  const data = body.data && typeof body.data === 'object' ? body.data : body

  const users = Array.isArray(data.users) ? data.users : null
  const categories = Array.isArray(data.categories) ? data.categories : null
  const navLinks = Array.isArray(data.navLinks)
    ? data.navLinks
    : Array.isArray(data.nav_links) ? data.nav_links : null
  const clicks = Array.isArray(data.clicks) ? data.clicks : []
  const settings = Array.isArray(data.settings) ? data.settings : []

  if (!users || !categories || !navLinks) {
    return res.status(400).json({ error: '备份格式无效：缺少 users / categories / navLinks' })
  }
  if (users.length === 0) {
    return res.status(400).json({ error: '备份中没有用户，已拒绝恢复' })
  }
  if (!users.some((user) => Number(user.is_super_admin) === 1)) {
    return res.status(400).json({ error: '备份中缺少超级管理员，已拒绝恢复' })
  }

  const badUser = users.find((user) => user.id === undefined || !user.username || !user.email || !user.password_hash)
  if (badUser) {
    return res.status(400).json({ error: `用户数据缺少必填字段：${badUser.username || badUser.id || '未知'}` })
  }
  const badCategory = categories.find((category) => !category.id || !category.label)
  if (badCategory) {
    return res.status(400).json({ error: '分类数据缺少 id 或 label' })
  }
  const badLink = navLinks.find((link) => !link.id || !link.title || !link.url || !link.category_id)
  if (badLink) {
    return res.status(400).json({ error: `链接数据缺少必填字段：${badLink.id || '未知'}` })
  }

  let session = null
  try {
    session = await createSession()

    await session.query('BEGIN')
    await session.query('DELETE FROM clicks')
    await session.query('DELETE FROM nav_links')
    await session.query('DELETE FROM categories')
    await session.query('DELETE FROM users')
    await session.query('DELETE FROM settings')

    await insertRows(session, 'users', USER_COLUMNS, users)
    await insertRows(session, 'categories', CATEGORY_COLUMNS, categories)
    await insertRows(session, 'nav_links', LINK_COLUMNS, navLinks, { tags: true })
    await insertRows(session, 'settings', SETTINGS_COLUMNS, settings)
    await insertRows(session, 'clicks', CLICK_COLUMNS, clicks)

    if (session.dialect === 'postgres') {
      await session.query(
        `SELECT setval(pg_get_serial_sequence('users', 'id'),
         COALESCE((SELECT MAX(id) FROM users), 1), (SELECT COUNT(*) > 0 FROM users))`,
      )
      await session.query(
        `SELECT setval(pg_get_serial_sequence('clicks', 'id'),
         COALESCE((SELECT MAX(id) FROM clicks), 1), (SELECT COUNT(*) > 0 FROM clicks))`,
      )
    }

    await session.query('COMMIT')

    res.json({
      message: `恢复完成：${users.length} 个用户、${categories.length} 个分类、${navLinks.length} 个链接、${clicks.length} 条点击记录`,
      counts: {
        users: users.length,
        categories: categories.length,
        navLinks: navLinks.length,
        clicks: clicks.length,
        settings: settings.length,
      },
    })
  } catch (err) {
    if (session) {
      try { await session.query('ROLLBACK') } catch { /* ignore rollback failure */ }
    }
    console.error('[admin/backup/restore]', err)
    res.status(500).json({ error: `恢复失败，已回滚：${err.message}` })
  } finally {
    if (session) {
      try { await session.close() } catch { /* ignore close failure */ }
    }
  }
})

export default router
