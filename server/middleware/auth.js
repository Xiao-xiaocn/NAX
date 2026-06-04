import crypto from 'crypto'
import pool from '../db.js'

// ── In-memory token store ────────────────────────
// Tokens are valid for 7 days. Cleaned every 10 min.

const tokenStore = new Map()

function generateToken() {
  return crypto.randomBytes(32).toString('hex')
}

export function setToken(token, user) {
  tokenStore.set(token, { user, expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000 })
}

export function getUserByToken(token) {
  const entry = tokenStore.get(token)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    tokenStore.delete(token)
    return null
  }
  return entry.user
}

export function removeToken(token) {
  tokenStore.delete(token)
}

// Clean expired tokens every 10 minutes
setInterval(() => {
  const now = Date.now()
  for (const [token, entry] of tokenStore) {
    if (now > entry.expiresAt) tokenStore.delete(token)
  }
}, 10 * 60 * 1000)

// ── Middleware: require authentication ────────────

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录' })
  }

  const user = getUserByToken(authHeader.slice(7))
  if (!user) {
    return res.status(401).json({ error: '登录已过期，请重新登录' })
  }

  req.user = user
  next()
}

// ── Middleware: require super admin ────────────────
// Independently verifies auth + super admin status (does not rely on requireAdmin having run first)

export async function requireSuperAdmin(req, res, next) {
  try {
    // 1. Check Authorization header independently
    const authHeader = req.headers.authorization
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: '未登录' })
    }

    const user = getUserByToken(authHeader.slice(7))
    if (!user) {
      return res.status(401).json({ error: '登录已过期，请重新登录' })
    }

    // 2. Query DB for both is_admin and is_super_admin
    const [rows] = await pool.query(
      'SELECT is_admin, is_super_admin FROM users WHERE id = ?',
      [user.id],
    )
    if (rows.length === 0) {
      return res.status(401).json({ error: '用户不存在' })
    }
    if (!rows[0].is_admin) {
      return res.status(403).json({ error: '无权访问，需要管理员权限' })
    }
    if (!rows[0].is_super_admin) {
      return res.status(403).json({ error: '无权访问，需要超级管理员权限' })
    }

    // 3. Merge full user data
    req.user = { ...user, is_admin: true, is_super_admin: true }
    next()
  } catch (err) {
    console.error('[auth/requireSuperAdmin]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
}

// ── Middleware: optional auth (no rejection) ────────

export function optionalAuth(req, _res, next) {
  const authHeader = req.headers.authorization
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const user = getUserByToken(authHeader.slice(7))
    if (user) req.user = user
  }
  next()
}

// ── Middleware: require admin ─────────────────────

export async function requireAdmin(req, res, next) {
  // First authenticate
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录' })
  }

  const user = getUserByToken(authHeader.slice(7))
  if (!user) {
    return res.status(401).json({ error: '登录已过期，请重新登录' })
  }

  // Check is_admin in database
  try {
    const [rows] = await pool.query(
      'SELECT is_admin FROM users WHERE id = ?',
      [user.id],
    )
    if (rows.length === 0 || !rows[0].is_admin) {
      return res.status(403).json({ error: '无权访问，需要管理员权限' })
    }
    req.user = user
    req.user.is_admin = true
    next()
  } catch (err) {
    console.error('[auth/requireAdmin]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
}
