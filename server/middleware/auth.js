import crypto from 'crypto'
import pool from '../db.js'
import { config } from '../env.js'
import { resolveCanUseAi } from '../services/ai.js'

// ── JWT-style signed tokens ──────────────────────
// Tokens are HMAC-SHA256 signed, survive server restarts.
// Secret from env or a persistent default (change JWT_SECRET in .env for production).

const JWT_SECRET = config.jwtSecret

// Blacklist for logged-out tokens (per-entry TTL, cleaned periodically)
// Each entry expires when the original token itself would have expired (7 days from issue).
// Previously: Set + blacklist.clear() every hour → revoked tokens "resurrected" after the top of the hour.
const TOKEN_MAX_AGE = 7 * 24 * 60 * 60 * 1000 // 7 days — matches token expiry
const blacklist = new Map() // token → expiry timestamp

/**
 * Sign user data into a token (JWT-like, no external dependency).
 * Token contains: user payload + expiry + HMAC signature.
 */
export function signToken(user) {
  const payload = {
    id: user.id,
    username: user.username,
    email: user.email,
    is_admin: user.is_admin || false,
    is_super_admin: user.is_super_admin || false,
    hide_default_nav: user.hide_default_nav || false,
    can_customize: user.can_customize ?? null,
    hover_enabled: user.hover_enabled ?? true,
    hover_delay: user.hover_delay ?? 500,
    can_use_ai: user.can_use_ai ?? true,
    iat: Date.now(),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
  }
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature = crypto.createHmac('sha256', JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url')
  return `${header}.${body}.${signature}`
}

/**
 * Verify a signed token and return the user payload, or null if invalid/expired.
 */
export function verifyToken(token) {
  if (blacklist.has(token)) {
    // Check if the blacklist entry has expired (token would be expired anyway at this point)
    if (Date.now() < blacklist.get(token)) return null
    // Entry expired — clean it lazily
    blacklist.delete(token)
  }
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [headerB64, bodyB64, sigB64] = parts

    const expected = crypto.createHmac('sha256', JWT_SECRET)
      .update(`${headerB64}.${bodyB64}`)
      .digest()
    let actual
    try {
      actual = Buffer.from(sigB64, 'base64url')
    } catch {
      return null
    }
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null

    const payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString())
    if (payload.exp < Date.now()) return null

    const { iat, exp, ...user } = payload
    return user
  } catch {
    return null
  }
}

/**
 * Invalidate a token (add to blacklist).
 */
export function revokeToken(token) {
  if (token) blacklist.set(token, Date.now() + TOKEN_MAX_AGE)
}

// Clean expired blacklist entries every hour (delete only entries past TTL, not all)
setInterval(() => {
  const now = Date.now()
  for (const [token, expiry] of blacklist) {
    if (now >= expiry) blacklist.delete(token)
  }
}, 60 * 60 * 1000)

// ── Middleware: require authentication ────────────

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: '未登录' })
    }

    const user = verifyToken(authHeader.slice(7))
    if (!user) {
      return res.status(401).json({ error: '登录已过期，请重新登录' })
    }

    // Re-verify permission flags from database (token may be stale after permission changes)
    const [rows] = await pool.query(
      `SELECT u.is_admin, u.is_super_admin, u.can_customize, u.can_use_ai,
              s.setting_value AS user_ai_enabled
       FROM users u
       LEFT JOIN settings s ON s.setting_key = 'user_ai_enabled'
       WHERE u.id = ?`,
      [user.id],
    )
    if (rows.length === 0) {
      return res.status(401).json({ error: '用户不存在' })
    }

    req.user = {
      ...user,
      is_admin: !!(rows[0].is_admin || rows[0].is_super_admin),
      is_super_admin: !!rows[0].is_super_admin,
      can_customize: rows[0].can_customize,
      can_use_ai: await resolveCanUseAi(rows[0].can_use_ai, rows[0].user_ai_enabled !== 'false'),
    }
    next()
  } catch (err) {
    console.error('[auth/requireAuth]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
}

// ── Middleware: require super admin ────────────────
// Independently verifies auth + super admin status

export async function requireSuperAdmin(req, res, next) {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: '未登录' })
    }

    const user = verifyToken(authHeader.slice(7))
    if (!user) {
      return res.status(401).json({ error: '登录已过期，请重新登录' })
    }

    // Query DB for both is_admin and is_super_admin
    const [rows] = await pool.query(
      `SELECT u.is_admin, u.is_super_admin, u.can_customize, u.can_use_ai,
              s.setting_value AS user_ai_enabled
       FROM users u
       LEFT JOIN settings s ON s.setting_key = 'user_ai_enabled'
       WHERE u.id = ?`,
      [user.id],
    )
    if (rows.length === 0) {
      return res.status(401).json({ error: '用户不存在' })
    }
    if (!rows[0].is_admin && !rows[0].is_super_admin) {
      return res.status(403).json({ error: '无权访问，需要管理员权限' })
    }
    if (!rows[0].is_super_admin) {
      return res.status(403).json({ error: '无权访问，需要超级管理员权限' })
    }

    req.user = {
      ...user,
      is_admin: true,
      is_super_admin: true,
      can_customize: rows[0].can_customize,
      can_use_ai: await resolveCanUseAi(rows[0].can_use_ai, rows[0].user_ai_enabled !== 'false'),
    }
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
    const user = verifyToken(authHeader.slice(7))
    if (user) req.user = user
  }
  next()
}

// ── Middleware: require admin ─────────────────────

export async function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录' })
  }

  const user = verifyToken(authHeader.slice(7))
  if (!user) {
    return res.status(401).json({ error: '登录已过期，请重新登录' })
  }

  // Check is_admin / is_super_admin in database
  try {
    const [rows] = await pool.query(
      `SELECT u.is_admin, u.is_super_admin, u.can_customize, u.can_use_ai,
              s.setting_value AS user_ai_enabled
       FROM users u
       LEFT JOIN settings s ON s.setting_key = 'user_ai_enabled'
       WHERE u.id = ?`,
      [user.id],
    )
    if (rows.length === 0 || (!rows[0].is_admin && !rows[0].is_super_admin)) {
      return res.status(403).json({ error: '无权访问，需要管理员权限' })
    }
    req.user = user
    req.user.is_admin = !!(rows[0].is_admin || rows[0].is_super_admin)
    req.user.is_super_admin = !!rows[0].is_super_admin
    req.user.can_customize = rows[0].can_customize
    req.user.can_use_ai = await resolveCanUseAi(rows[0].can_use_ai, rows[0].user_ai_enabled !== 'false')
    next()
  } catch (err) {
    console.error('[auth/requireAdmin]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
}
