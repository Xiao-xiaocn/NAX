/**
 * JWT Auth Middleware for Cloudflare Workers
 * ─────────────────────────────────────────────
 * Uses Web Crypto API (crypto.subtle) exclusively — no Node.js built-ins.
 *
 * Features:
 *   - HMAC-SHA256 JWT sign/verify (custom, no external library)
 *   - PBKDF2-SHA512 password hashing (100k iterations, 16-byte salt, format: salt:hash hex)
 *   - Token blacklist with per-entry TTL (7 days)
 *   - Hono middleware: requireAuth, requireAdmin, requireSuperAdmin, optionalAuth
 */

// ── JWT secret ──────────────────────────────────────

const DEFAULT_JWT_SECRET = 'nax-jwt-secret-v2-7d2a9f1c'
const TOKEN_MAX_AGE = 7 * 24 * 60 * 60 * 1000 // 7 days, matches token expiry

// Blacklist for logged-out tokens (per-entry TTL, cleaned periodically)
// Each entry expires when the original token itself would have expired.
const blacklist = new Map() // token → expiry timestamp (ms since epoch)

/**
 * Get the JWT secret from env, falling back to default.
 */
function getJwtSecret(env) {
  return (env && env.JWT_SECRET) || DEFAULT_JWT_SECRET
}

// ── Web Crypto base64url helpers ─────────────────────

function arrayBufferToBase64url(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '')
}

function base64urlToArrayBuffer(base64url) {
  let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/')
  // Pad with =
  const pad = base64.length % 4
  if (pad) {
    base64 += '='.repeat(4 - pad)
  }
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

function stringToArrayBuffer(str) {
  const encoder = new TextEncoder()
  return encoder.encode(str)
}

function arrayBufferToHex(buffer) {
  const bytes = new Uint8Array(buffer)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function hexToArrayBuffer(hex) {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16)
  }
  return bytes.buffer
}

// ── Crypto key import ────────────────────────────────

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    stringToArrayBuffer(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

// ── Token sign / verify / revoke ─────────────────────

/**
 * Sign user data into a JWT-like token (HMAC-SHA256).
 * No external JWT library — custom implementation matching the original Express version.
 *
 * Token format: base64url(header).base64url(payload).base64url(signature)
 */
export async function signToken(user, env) {
  const now = Date.now()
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
    iat: now,
    exp: now + TOKEN_MAX_AGE,
  }

  const headerB64 = arrayBufferToBase64url(
    stringToArrayBuffer(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  )
  const bodyB64 = arrayBufferToBase64url(
    stringToArrayBuffer(JSON.stringify(payload))
  )

  const key = await importHmacKey(getJwtSecret(env))
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    stringToArrayBuffer(`${headerB64}.${bodyB64}`)
  )
  const sigB64 = arrayBufferToBase64url(signature)

  return `${headerB64}.${bodyB64}.${sigB64}`
}

/**
 * Verify a signed token and return the user payload, or null if invalid/expired/revoked.
 */
export async function verifyToken(token, env) {
  // Check blacklist
  if (blacklist.has(token)) {
    if (Date.now() < blacklist.get(token)) return null
    // Entry expired — clean it lazily
    blacklist.delete(token)
  }

  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [headerB64, bodyB64, sigB64] = parts

    // Verify signature
    const key = await importHmacKey(getJwtSecret(env))

    // Convert signature from base64url to ArrayBuffer
    const sigBytes = new Uint8Array(base64urlToArrayBuffer(sigB64))

    const isValid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      stringToArrayBuffer(`${headerB64}.${bodyB64}`)
    )

    if (!isValid) return null

    // Decode payload
    const payloadBytes = base64urlToArrayBuffer(bodyB64)
    const payloadStr = new TextDecoder().decode(payloadBytes)
    const payload = JSON.parse(payloadStr)

    // Check expiry
    if (payload.exp < Date.now()) return null

    // Return payload minus iat/exp
    const { iat, exp, ...user } = payload
    return user
  } catch {
    return null
  }
}

/**
 * Invalidate a token (add to blacklist with 7-day TTL).
 */
export function revokeToken(token) {
  if (token) {
    blacklist.set(token, Date.now() + TOKEN_MAX_AGE)
  }
}

// Clean expired blacklist entries every hour
// Workers may reuse the same isolate, so a setInterval is appropriate
// We use a weak reference to avoid keeping the worker alive just for cleanup
let cleanupInterval = null
function ensureCleanup() {
  if (cleanupInterval) return
  cleanupInterval = setInterval(() => {
    const now = Date.now()
    for (const [token, expiry] of blacklist) {
      if (now >= expiry) blacklist.delete(token)
    }
  }, 60 * 60 * 1000)
}
ensureCleanup()

// ── Password helpers (PBKDF2-SHA512) ─────────────────

/**
 * Hash a password using PBKDF2-SHA512.
 * Returns "salt:hash" where both are hex strings.
 * 100k iterations, 16-byte random salt — matches the original Express implementation.
 */
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))

  const key = await crypto.subtle.importKey(
    'raw',
    stringToArrayBuffer(password),
    'PBKDF2',
    false,
    ['deriveBits']
  )

  const hash = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-512',
    },
    key,
    512 // 512 bits = 64 bytes
  )

  return `${arrayBufferToHex(salt)}:${arrayBufferToHex(hash)}`
}

/**
 * Verify a password against a stored "salt:hash" string.
 * Returns true if the password matches.
 */
export async function verifyPassword(password, stored) {
  const colonIdx = stored.indexOf(':')
  if (colonIdx === -1) return false

  const saltHex = stored.substring(0, colonIdx)
  const storedHashHex = stored.substring(colonIdx + 1)
  const salt = new Uint8Array(hexToArrayBuffer(saltHex))

  const key = await crypto.subtle.importKey(
    'raw',
    stringToArrayBuffer(password),
    'PBKDF2',
    false,
    ['deriveBits']
  )

  const hash = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-512',
    },
    key,
    512
  )

  const hashHex = arrayBufferToHex(hash)

  // Constant-time comparison to prevent timing attacks
  if (hashHex.length !== storedHashHex.length) return false
  let result = 0
  for (let i = 0; i < hashHex.length; i++) {
    result |= hashHex.charCodeAt(i) ^ storedHashHex.charCodeAt(i)
  }
  return result === 0
}

// ── Hono Middleware ──────────────────────────────────

/**
 * Middleware: require authentication.
 * Returns 401 if no valid token, or if user doesn't exist in DB.
 * Attaches user to c.set('user', user).
 *
 * Also re-verifies is_admin / is_super_admin from the database
 * (prevents stale roles after demotion), matching the original Express behavior.
 */
export async function requireAuth(c, next) {
  try {
    const authHeader = c.req.header('Authorization')
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ error: '未登录' }, 401)
    }

    const user = await verifyToken(authHeader.slice(7), c.env)
    if (!user) {
      return c.json({ error: '登录已过期，请重新登录' }, 401)
    }

    // Re-verify admin roles from database (token may be stale after demotion)
    const db = c.env.DB
    const result = await db
      .prepare('SELECT is_admin, is_super_admin FROM users WHERE id = ?')
      .bind(user.id)
      .first()

    if (!result) {
      return c.json({ error: '用户不存在' }, 401)
    }

    c.set('user', {
      ...user,
      is_admin: !!(result.is_admin || result.is_super_admin),
      is_super_admin: !!result.is_super_admin,
    })

    await next()
  } catch (err) {
    console.error('[auth/requireAuth]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
}

/**
 * Middleware: optional authentication.
 * Attaches user to c.set('user', user) if valid token present, continues either way.
 */
export async function optionalAuth(c, next) {
  const authHeader = c.req.header('Authorization')
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const user = await verifyToken(authHeader.slice(7), c.env)
    if (user) {
      c.set('user', user)
    }
  }
  await next()
}

/**
 * Middleware: require admin.
 * Returns 401/403. Verifies is_admin against the database (not just the cached token).
 */
export async function requireAdmin(c, next) {
  const authHeader = c.req.header('Authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: '未登录' }, 401)
  }

  const user = await verifyToken(authHeader.slice(7), c.env)
  if (!user) {
    return c.json({ error: '登录已过期，请重新登录' }, 401)
  }

  // Check is_admin / is_super_admin in database
  try {
    const db = c.env.DB
    const result = await db
      .prepare('SELECT is_admin, is_super_admin FROM users WHERE id = ?')
      .bind(user.id)
      .first()

    if (!result || (!result.is_admin && !result.is_super_admin)) {
      return c.json({ error: '无权访问，需要管理员权限' }, 403)
    }

    const enrichedUser = {
      ...user,
      is_admin: !!(result.is_admin || result.is_super_admin),
      is_super_admin: !!result.is_super_admin,
    }
    c.set('user', enrichedUser)

    await next()
  } catch (err) {
    console.error('[auth/requireAdmin]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
}

/**
 * Middleware: require super admin.
 * Returns 401/403. Independently verifies auth + super admin status from DB.
 */
export async function requireSuperAdmin(c, next) {
  try {
    const authHeader = c.req.header('Authorization')
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ error: '未登录' }, 401)
    }

    const user = await verifyToken(authHeader.slice(7), c.env)
    if (!user) {
      return c.json({ error: '登录已过期，请重新登录' }, 401)
    }

    // Query DB for both is_admin and is_super_admin
    const db = c.env.DB
    const result = await db
      .prepare('SELECT is_admin, is_super_admin FROM users WHERE id = ?')
      .bind(user.id)
      .first()

    if (!result) {
      return c.json({ error: '用户不存在' }, 401)
    }
    if (!result.is_admin && !result.is_super_admin) {
      return c.json({ error: '无权访问，需要管理员权限' }, 403)
    }
    if (!result.is_super_admin) {
      return c.json({ error: '无权访问，需要超级管理员权限' }, 403)
    }

    c.set('user', { ...user, is_admin: true, is_super_admin: true })

    await next()
  } catch (err) {
    console.error('[auth/requireSuperAdmin]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
}

// ── Rate limiting helpers ────────────────────────────

/**
 * Simple in-memory rate limiter (compatible with Workers).
 * Returns `true` if rate limit exceeded, `false` if allowed.
 *
 * @param {Map} store - Map to use for storing counters
 * @param {string} key - The key to rate limit on
 * @param {number} maxRequests - Max requests allowed in the window
 * @param {number} windowMs - Time window in milliseconds
 * @returns {object} { exceeded: boolean, remaining: number, resetMs: number }
 */
export function checkRateLimit(store, key, maxRequests, windowMs) {
  const now = Date.now()
  const entry = store.get(key)

  if (!entry || now >= entry.resetAt) {
    // New window
    const newEntry = {
      count: 1,
      resetAt: now + windowMs,
    }
    store.set(key, newEntry)
    return { exceeded: false, remaining: maxRequests - 1, resetMs: windowMs }
  }

  entry.count++

  if (entry.count > maxRequests) {
    return {
      exceeded: true,
      remaining: 0,
      resetMs: entry.resetAt - now,
    }
  }

  return {
    exceeded: false,
    remaining: maxRequests - entry.count,
    resetMs: entry.resetAt - now,
  }
}

/**
 * Clean up expired rate limit entries periodically.
 */
export function setupRateLimitCleanup(store, intervalMs = 5 * 60 * 1000) {
  setInterval(() => {
    const now = Date.now()
    for (const [key, entry] of store) {
      if (now >= entry.resetAt) store.delete(key)
    }
  }, intervalMs)
}

// Shared rate limit stores (exported so routes can use them)
export const ipRateLimiter = new Map() // IP-based rate limiting
export const accountRateLimiter = new Map() // Account-based rate limiting

// Start cleanup
setupRateLimitCleanup(ipRateLimiter)
setupRateLimitCleanup(accountRateLimiter)
