/**
 * Auth Routes — Cloudflare Workers (Hono) + D1 Edition.
 * Migrated from server/routes/auth.js (Express + MySQL).
 *
 * Middleware (requireAuth, signToken, etc.) lives at ../middleware/auth.js.
 * Mailer lives at ../services/mailer.js.
 */

import { Hono } from 'hono'
import { signToken, verifyToken, revokeToken, requireAuth } from '../middleware/auth.js'
import { sendVerificationEmail } from '../services/mailer.js'

const router = new Hono()

// ── IP rate limiter (in-memory, per-minute window) ──
// Shared across send-code, send-reset-code, and login.
// Workers: these Maps reset on cold starts but that's acceptable for rate limiting.
const ipRequestLog = new Map() // ip → [{timestamp, ...}]
const loginFailLog = new Map() // identifier → [{timestamp, ...}]

function isIpRateLimited(ip, max = 3, windowMs = 60_000) {
  const now = Date.now()
  let entries = ipRequestLog.get(ip)
  if (!entries) {
    entries = []
    ipRequestLog.set(ip, entries)
  }
  const cutoff = now - windowMs
  const recent = entries.filter(t => t > cutoff)
  if (recent.length >= max) return true
  recent.push(now)
  ipRequestLog.set(ip, recent)
  return false
}

function isAccountLoginLimited(identifier, max = 5, windowMs = 60_000) {
  const now = Date.now()
  let entries = loginFailLog.get(identifier)
  if (!entries) {
    entries = []
    loginFailLog.set(identifier, entries)
  }
  const cutoff = now - windowMs
  const recent = entries.filter(t => t > cutoff)
  if (recent.length >= max) return true
  recent.push(now)
  loginFailLog.set(identifier, recent)
  return false
}

function clearLoginFails(identifier) {
  loginFailLog.delete(identifier)
}

// Cleanup stale IPs and login-fail entries every 5 min
function cleanupRateLimiters() {
  const cutoff = Date.now() - 120_000
  for (const [ip, entries] of ipRequestLog) {
    const filtered = entries.filter(t => t > cutoff)
    if (filtered.length === 0) ipRequestLog.delete(ip)
    else ipRequestLog.set(ip, filtered)
  }
  for (const [id, entries] of loginFailLog) {
    const filtered = entries.filter(t => t > cutoff)
    if (filtered.length === 0) loginFailLog.delete(id)
    else loginFailLog.set(id, filtered)
  }
}
// Cleanup is performed lazily in isIpRateLimited / isAccountLoginLimited instead
// (Cloudflare Workers disallow setInterval at module scope)

// ── Helpers ───────────────────────────────────────

/**
 * Translate SMTP errors into user-friendly Chinese messages.
 * In Workers, the mailer throws with code/message properties.
 */
function smtpErrorMessage(err) {
  const code = err.code || ''
  const message = err.message || ''
  const response = err.response || ''
  const fullMsg = (message + ' ' + response).toLowerCase()

  if (code === 'ESMTP_NOT_CONFIGURED') return err.message
  if (code === 'EMAIL_SEND_FAILED') return err.message  // MailChannels / generic send failure — pass through untouched

  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || /getaddrinfo|enotfound|dns.*fail/i.test(fullMsg)) {
    return `无法解析邮件服务器地址(${err.hostname || 'SMTP_HOST'})：请确认 SMTP 主机地址正确，且服务器 DNS 可正常解析`
  }
  if (code === 'ETIMEDOUT' || /timed?\s*out/i.test(fullMsg)) {
    return '连接邮件服务器超时(15s)：端口可能被云服务商封禁 → 请尝试切换到 465 端口(SSL)，或检查防火墙/安全组规则'
  }
  if (code === 'ECONNREFUSED' || /connection\s+refused/i.test(fullMsg)) {
    return '邮件服务器拒绝连接：端口可能被云服务商封禁(腾讯云/阿里云常封 25/587 端口) → 请尝试切换到 465 端口(SSL)'
  }
  if (code === 'EAUTH' || /535|auth|login\s+fail|invalid\s+login/i.test(fullMsg)) {
    if (/account.*abnormal|service.*not open|登录|账号异常/i.test(fullMsg)) {
      return '邮箱账号异常或SMTP服务未开启，请登录邮箱开启SMTP服务并获取授权码'
    }
    if (/password|incorrect|wrong/i.test(fullMsg)) {
      return 'SMTP密码错误：请使用邮箱授权码（非登录密码），通常需要在邮箱设置中生成专用授权码'
    }
    if (/frequency|频繁|rate/i.test(fullMsg)) {
      return '登录频率过高，请稍后再试'
    }
    return 'SMTP认证失败，请检查授权码是否正确，以及SMTP服务是否已开启'
  }
  if (code === 'CERT_HAS_EXPIRED' || /certificate|ssl|tls|self[\s-]*signed|unable\s+to\s+verify|DEPTH_ZERO/i.test(fullMsg)) {
    return '邮件服务器证书验证失败(自签/过期证书)：请尝试使用 465 端口(SSL)，或检查邮件服务器证书配置'
  }
  if (code === 'ESOCKET' || code === 'ECONNRESET' || /socket|connect/i.test(fullMsg)) {
    return '无法连接邮件服务器：端口可能被云服务商封禁 → 请尝试切换到 465 端口(SSL)，或检查 SMTP 主机地址和防火墙规则'
  }
  if (/550|551|552|553|554/.test(code) || /mailbox|recipient|spam|blocked/i.test(fullMsg)) {
    return `邮件被服务器拒收(${code})：收件地址可能不存在、邮箱已满、或被反垃圾策略拦截`
  }
  return `${code}: ${response}`.trim().replace(/: $/, '') || '未知邮件发送错误'
}

/**
 * Check if email domain is in the allowed whitelist.
 * Whitelist is empty → all domains allowed.
 */
async function checkEmailDomain(env, email) {
  try {
    const row = await env.DB.prepare(
      "SELECT setting_value FROM settings WHERE setting_key = 'allowed_email_domains'"
    ).first()
    if (!row || !row.setting_value || !row.setting_value.trim()) {
      return { allowed: true }
    }

    const raw = row.setting_value.trim()
    const domains = raw
      .split(/[,，\s]+/)
      .map(d => d.trim().toLowerCase())
      .filter(Boolean)

    if (domains.length === 0) return { allowed: true }

    const emailDomain = email.split('@')[1]?.toLowerCase()
    if (!emailDomain) return { allowed: false, message: '邮箱格式不正确' }

    if (domains.includes(emailDomain)) {
      return { allowed: true }
    }

    return {
      allowed: false,
      message: `仅允许以下邮箱后缀注册：${domains.join('、')}`,
    }
  } catch {
    return { allowed: true }
  }
}

// ── Resolve hide_default_nav tristate ──────────────

async function resolveHideDefaultNav(env, userRow) {
  // Query global toggle
  let hideGlobalEnabled = true
  try {
    const sRow = await env.DB.prepare(
      "SELECT setting_value FROM settings WHERE setting_key = 'user_hide_default_nav_enabled'"
    ).first()
    if (sRow) hideGlobalEnabled = sRow.setting_value !== 'false'
  } catch { /* keep default true */ }

  const hideRaw = userRow.hide_default_nav  // null | 0 | 1
  const hideNavPermission = hideRaw === 1 || (hideRaw !== 0 && hideGlobalEnabled)
  const hideNavPref = userRow.hide_nav_pref  // NULL = use permission as default
  const hideDefaultNav = hideNavPref !== null ? !!hideNavPref : hideNavPermission

  return { hideDefaultNav, hideNavPermission }
}

// ── GET /api/auth/init-status ────────────────────

router.get('/init-status', async (c) => {
  try {
    const row = await c.env.DB.prepare('SELECT COUNT(*) AS total FROM users').first()
    return c.json({ needsSetup: row.total === 0 })
  } catch (err) {
    console.error('[auth/init-status]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/auth/register ──────────────────────

router.post('/register', async (c) => {
  try {
    const db = c.env.DB
    const userCountRow = await db.prepare('SELECT COUNT(*) AS total FROM users').first()
    const isFirstUser = userCountRow.total === 0

    // Check if registration is enabled (skip for initial setup)
    if (!isFirstUser) {
      const regRow = await db.prepare(
        "SELECT setting_value FROM settings WHERE setting_key = 'registration_enabled'"
      ).first()
      if (regRow && regRow.setting_value === 'false') {
        return c.json({ error: '注册功能已被管理员关闭' }, 403)
      }
    }

    const body = await c.req.json()
    const { username, email, password, code } = body

    if (!username || !email || !password) {
      return c.json({ error: isFirstUser ? '用户名、邮箱和密码为必填项' : '所有字段都是必填的' }, 400)
    }
    if (!isFirstUser && !code) {
      return c.json({ error: '所有字段都是必填的' }, 400)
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

    // Check allowed email domains (skip for first user)
    if (!isFirstUser) {
      const domainCheck = await checkEmailDomain(c.env, umail)
      if (!domainCheck.allowed) {
        return c.json({ error: domainCheck.message }, 400)
      }
    }

    if (password.length < 6 || password.length > 64) {
      return c.json({ error: '密码长度需在6-64位之间' }, 400)
    }

    // Verify code (skip for first user)
    if (!isFirstUser) {
      const codeRow = await db.prepare(
        `SELECT * FROM verification_codes
         WHERE email = ?1 AND type = 'register' AND used = 0 AND expires_at > datetime('now')
         ORDER BY created_at DESC LIMIT 1`
      ).bind(umail).first()

      if (!codeRow || codeRow.code !== code) {
        return c.json({ error: '验证码错误或已过期' }, 400)
      }

      // Mark code as used
      await db.prepare('UPDATE verification_codes SET used = 1 WHERE id = ?1')
        .bind(codeRow.id).run()
    }

    // Check uniqueness
    const existing = await db.prepare(
      'SELECT id FROM users WHERE username = ?1 OR email = ?2'
    ).bind(uname, umail).first()
    if (existing) {
      return c.json({ error: '用户名或邮箱已被注册' }, 400)
    }

    // Create user (first user = super admin)
    const { hashPassword } = await import('../middleware/auth.js')
    const passwordHash = await hashPassword(password)
    const isAdmin = isFirstUser ? 1 : 0
    const isSuperAdmin = isFirstUser ? 1 : 0

    const result = await db.prepare(
      `INSERT INTO users (username, email, password_hash, is_admin, is_super_admin, hide_nav_pref)
       VALUES (?1, ?2, ?3, ?4, ?5, 0)`
    ).bind(uname, umail, passwordHash, isAdmin, isSuperAdmin).run()

    const user = {
      id: result.meta.last_row_id,
      username: uname,
      email: umail,
      is_admin: isFirstUser,
      is_super_admin: isFirstUser,
      hide_default_nav: null,
      hide_nav_permission: true,
      can_customize: null,
      hover_enabled: true,
      hover_delay: 500,
      can_use_ai: 1,
    }
    const token = await signToken(user, c.env)

    return c.json({
      message: isFirstUser ? '超级管理员账户创建成功' : '注册成功',
      user,
      token,
    }, 201)
  } catch (err) {
    console.error('[auth/register]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/auth/login ─────────────────────────

router.post('/login', async (c) => {
  try {
    const body = await c.req.json()
    const { identifier, password } = body

    if (!identifier || !password) {
      return c.json({ error: '请输入用户名/邮箱和密码' }, 400)
    }

    // IP rate limit (10 req/min per IP)
    const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || 'unknown'
    if (isIpRateLimited(clientIp, 10, 60_000)) {
      return c.json({ error: '请求过于频繁，请稍后再试' }, 429)
    }

    const trimmed = identifier.trim()

    // Account-level rate limit (5 failed attempts per minute)
    if (isAccountLoginLimited(trimmed, 5, 60_000)) {
      return c.json({ error: '登录尝试次数过多，请1分钟后再试' }, 429)
    }

    const db = c.env.DB
    const user = await db.prepare(
      'SELECT * FROM users WHERE username = ?1 OR email = ?2'
    ).bind(trimmed, trimmed.toLowerCase()).first()

    if (!user) {
      return c.json({ error: '用户名或密码错误' }, 401)
    }

    const { verifyPassword } = await import('../middleware/auth.js')
    const passwordValid = await verifyPassword(password, user.password_hash)
    if (!passwordValid) {
      return c.json({ error: '用户名或密码错误' }, 401)
    }

    // Successful login — clear account failure log
    clearLoginFails(trimmed)

    const isAdmin = !!user.is_admin
    const isSuperAdmin = !!user.is_super_admin

    // Resolve tristate hide_default_nav
    const { hideDefaultNav, hideNavPermission } = await resolveHideDefaultNav(c.env, user)

    const canCustomize = user.can_customize
    const hoverEnabled = user.hover_enabled ?? true
    const hoverDelay = user.hover_delay ?? 500
    const canUseAI = user.can_use_ai ?? true

    const token = await signToken({
      id: user.id,
      username: user.username,
      email: user.email,
      is_admin: isAdmin,
      is_super_admin: isSuperAdmin,
      hide_default_nav: hideDefaultNav,
      can_customize: canCustomize,
      hover_enabled: hoverEnabled,
      hover_delay: hoverDelay,
      can_use_ai: canUseAI,
    }, c.env)

    return c.json({
      message: '登录成功',
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        is_admin: isAdmin,
        is_super_admin: isSuperAdmin,
        hide_default_nav: hideDefaultNav,
        hide_nav_permission: hideNavPermission,
        can_customize: canCustomize,
        hover_enabled: hoverEnabled,
        hover_delay: hoverDelay,
      },
      token,
    })
  } catch (err) {
    console.error('[auth/login]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/auth/send-code ─────────────────────

router.post('/send-code', async (c) => {
  try {
    const db = c.env.DB

    // Check if registration is enabled
    const regRow = await db.prepare(
      "SELECT setting_value FROM settings WHERE setting_key = 'registration_enabled'"
    ).first()
    if (regRow && regRow.setting_value === 'false') {
      return c.json({ error: '注册功能已被管理员关闭' }, 403)
    }

    const body = await c.req.json()
    const { email } = body
    const umail = (email || '').trim().toLowerCase()

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(umail)) {
      return c.json({ error: '邮箱格式不正确' }, 400)
    }

    // IP rate limit (3 req/min)
    const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || 'unknown'
    if (isIpRateLimited(clientIp)) {
      return c.json({ error: '请求过于频繁，请稍后再试' }, 429)
    }

    // Check allowed email domains
    const domainCheck = await checkEmailDomain(c.env, umail)
    if (!domainCheck.allowed) {
      return c.json({ error: domainCheck.message }, 400)
    }

    // Check if already registered
    const existing = await db.prepare('SELECT id FROM users WHERE email = ?1').bind(umail).first()
    if (existing) {
      return c.json({ error: '该邮箱已被注册' }, 400)
    }

    // Check cooldown (60s between sends)
    const recent = await db.prepare(
      `SELECT created_at FROM verification_codes
       WHERE email = ?1 AND type = 'register' AND created_at > datetime('now', '-60 seconds')
       ORDER BY created_at DESC LIMIT 1`
    ).bind(umail).first()
    if (recent) {
      return c.json({ error: '发送过于频繁，请60秒后再试' }, 429)
    }

    // Generate a 6-digit code
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    const code = String((buf[0] % 900000) + 100000).padStart(6, '0')

    // Send email FIRST — if SMTP fails, don't waste the code
    try {
      await sendVerificationEmail(c.env, umail, code, 'register')
    } catch (mailErr) {
      console.error('[auth/send-code] Mail error:', mailErr.code, mailErr.response || mailErr.message)
      const mailError = smtpErrorMessage(mailErr)
      return c.json({ error: `邮件发送失败：${mailError}` }, 500)
    }

    await db.prepare(
      `INSERT INTO verification_codes (email, code, type, expires_at)
       VALUES (?1, ?2, 'register', datetime('now', '+5 minutes'))`
    ).bind(umail, code).run()

    return c.json({ message: '验证码已发送', cooldown: 60 })
  } catch (err) {
    console.error('[auth/send-code]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/auth/send-reset-code ───────────────

router.post('/send-reset-code', async (c) => {
  try {
    const db = c.env.DB

    const body = await c.req.json()
    const { email } = body
    const umail = (email || '').trim().toLowerCase()

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(umail)) {
      return c.json({ error: '邮箱格式不正确' }, 400)
    }

    // IP rate limit (3 req/min)
    const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || 'unknown'
    if (isIpRateLimited(clientIp)) {
      return c.json({ error: '请求过于频繁，请稍后再试' }, 429)
    }

    // Check cooldown first (before checking email — prevents enumeration timing)
    const recent = await db.prepare(
      `SELECT created_at FROM verification_codes
       WHERE email = ?1 AND type = 'reset' AND created_at > datetime('now', '-60 seconds')
       ORDER BY created_at DESC LIMIT 1`
    ).bind(umail).first()
    if (recent) {
      return c.json({ message: '验证码已发送', cooldown: 60 })
    }

    // Check if email is registered
    const existing = await db.prepare('SELECT id FROM users WHERE email = ?1').bind(umail).first()
    if (!existing) {
      return c.json({ error: '该邮箱未注册' }, 400)
    }

    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    const code = String((buf[0] % 900000) + 100000).padStart(6, '0')

    try {
      await sendVerificationEmail(c.env, umail, code, 'reset')
    } catch (mailErr) {
      console.error('[auth/send-reset-code] Mail error:', mailErr.code, mailErr.response || mailErr.message)
      const mailError = smtpErrorMessage(mailErr)
      return c.json({ error: `邮件发送失败：${mailError}` }, 500)
    }

    await db.prepare(
      `INSERT INTO verification_codes (email, code, type, expires_at)
       VALUES (?1, ?2, 'reset', datetime('now', '+5 minutes'))`
    ).bind(umail, code).run()

    return c.json({ message: '验证码已发送', cooldown: 60 })
  } catch (err) {
    console.error('[auth/send-reset-code]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/auth/reset-password ────────────────

router.post('/reset-password', async (c) => {
  try {
    const db = c.env.DB
    const body = await c.req.json()
    const { email, password, code } = body
    const umail = (email || '').trim().toLowerCase()

    if (!password || password.length < 6 || password.length > 64) {
      return c.json({ error: '密码长度需在6-64位之间' }, 400)
    }

    // Verify code
    const codeRow = await db.prepare(
      `SELECT * FROM verification_codes
       WHERE email = ?1 AND type = 'reset' AND used = 0 AND expires_at > datetime('now')
       ORDER BY created_at DESC LIMIT 1`
    ).bind(umail).first()

    if (!codeRow || codeRow.code !== code) {
      return c.json({ error: '验证码错误或已过期' }, 400)
    }

    // Mark code as used
    await db.prepare('UPDATE verification_codes SET used = 1 WHERE id = ?1')
      .bind(codeRow.id).run()

    // Update password
    const { hashPassword } = await import('../middleware/auth.js')
    const passwordHash = await hashPassword(password)
    await db.prepare('UPDATE users SET password_hash = ?1 WHERE email = ?2')
      .bind(passwordHash, umail).run()

    return c.json({ message: '密码重置成功，请重新登录' })
  } catch (err) {
    console.error('[auth/reset-password]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── GET /api/auth/me ─────────────────────────────

router.get('/me', async (c) => {
  try {
    const db = c.env.DB
    const authHeader = c.req.header('Authorization')
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ error: '未登录' }, 401)
    }

    const tokenStr = authHeader.slice(7)
    const user = await verifyToken(tokenStr, c.env)
    if (!user) {
      return c.json({ error: '登录已过期，请重新登录' }, 401)
    }

    // Re-query DB for role + permission + preference columns
    try {
      const row = await db.prepare(
        'SELECT is_admin, is_super_admin, hide_default_nav, hide_nav_pref, can_customize, hover_enabled, hover_delay, can_use_ai FROM users WHERE id = ?1'
      ).bind(user.id).first()

      if (row) {
        user.is_admin = !!row.is_admin
        user.is_super_admin = !!row.is_super_admin

        const { hideDefaultNav, hideNavPermission } = await resolveHideDefaultNav(c.env, row)
        user.hide_default_nav = hideDefaultNav
        user.hide_nav_permission = hideNavPermission
        user.can_customize = row.can_customize
        user.hover_enabled = row.hover_enabled ?? true
        user.hover_delay = row.hover_delay ?? 500
        user.can_use_ai = row.can_use_ai ?? true
      }
    } catch { /* ignore — non-critical */ }

    // Fetch review status counts for user's links & categories
    try {
      const linkCounts = await db.prepare(
        `SELECT review_status, COUNT(*) AS cnt FROM nav_links
         WHERE user_id = ?1 AND review_status IN ('pending','approved','rejected','banned')
         GROUP BY review_status`
      ).bind(user.id).all()
      user.linkReview = {}
      for (const row of linkCounts.results) {
        user.linkReview[row.review_status] = row.cnt
      }

      const catCounts = await db.prepare(
        `SELECT review_status, COUNT(*) AS cnt FROM categories
         WHERE user_id = ?1 AND review_status IN ('pending','approved','rejected','banned')
         GROUP BY review_status`
      ).bind(user.id).all()
      user.categoryReview = {}
      for (const row of catCounts.results) {
        user.categoryReview[row.review_status] = row.cnt
      }
    } catch { /* ignore — non-critical */ }

    return c.json({ user })
  } catch (err) {
    console.error('[auth/me]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── PUT /api/auth/me/preferences ─────────────────

router.put('/me/preferences', requireAuth, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')
    const body = await c.req.json()
    const { hide_default_nav, hover_enabled, hover_delay } = body

    // Check permission for hide_default_nav (tristate: NULL=follow global, 1=force allow, 0=force deny)
    if (hide_default_nav !== undefined && hide_default_nav) {
      // Query global toggle
      let hideGlobalEnabled = true
      try {
        const sRow = await db.prepare(
          "SELECT setting_value FROM settings WHERE setting_key = 'user_hide_default_nav_enabled'"
        ).first()
        if (sRow) hideGlobalEnabled = sRow.setting_value !== 'false'
      } catch { /* keep true */ }

      const userRow = await db.prepare(
        'SELECT hide_default_nav FROM users WHERE id = ?1'
      ).bind(user.id).first()
      if (userRow) {
        const hideRaw = userRow.hide_default_nav
        const allowed = hideRaw === 1 || (hideRaw !== 0 && hideGlobalEnabled)
        if (!allowed) {
          return c.json({ error: '你暂无权限隐藏默认导航，请联系管理员开启此权限' }, 403)
        }
      }
    }

    const updates = []
    const params = []
    let paramIdx = 1

    if (hide_default_nav !== undefined) {
      updates.push(`hide_nav_pref = ?${paramIdx}`)
      params.push(hide_default_nav ? 1 : 0)
      paramIdx++
    }
    if (hover_enabled !== undefined) {
      updates.push(`hover_enabled = ?${paramIdx}`)
      params.push(hover_enabled ? 1 : 0)
      paramIdx++
    }
    if (hover_delay !== undefined) {
      const delay = Math.max(200, Math.min(2000, Number(hover_delay) || 500))
      updates.push(`hover_delay = ?${paramIdx}`)
      params.push(delay)
      paramIdx++
    }

    if (updates.length === 0) {
      return c.json({ error: '无更新字段' }, 400)
    }

    params.push(user.id)
    const sql = `UPDATE users SET ${updates.join(', ')} WHERE id = ?${paramIdx}`
    await db.prepare(sql).bind(...params).run()

    // Return updated preferences
    const row = await db.prepare(
      'SELECT hide_default_nav, hide_nav_pref, can_customize, hover_enabled, hover_delay FROM users WHERE id = ?1'
    ).bind(user.id).first()

    let hideGlobalEnabled = true
    try {
      const sRow = await db.prepare(
        "SELECT setting_value FROM settings WHERE setting_key = 'user_hide_default_nav_enabled'"
      ).first()
      if (sRow) hideGlobalEnabled = sRow.setting_value !== 'false'
    } catch { /* keep true */ }

    const hideRaw = row?.hide_default_nav
    const hideNavPermission = hideRaw === 1 || (hideRaw !== 0 && hideGlobalEnabled)
    const hideNavPref = row?.hide_nav_pref
    const effectiveHide = hideNavPref !== null ? !!hideNavPref : hideNavPermission

    return c.json({
      message: '偏好已保存',
      preferences: {
        hide_default_nav: effectiveHide,
        hide_nav_permission: hideNavPermission,
        can_customize: row?.can_customize,
        hover_enabled: row?.hover_enabled ?? true,
        hover_delay: row?.hover_delay ?? 500,
      },
    })
  } catch (err) {
    console.error('[auth/preferences]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/auth/logout ────────────────────────

router.post('/logout', (c) => {
  const authHeader = c.req.header('Authorization')
  if (authHeader && authHeader.startsWith('Bearer ')) {
    revokeToken(authHeader.slice(7))
  }
  return c.json({ message: '已退出登录' })
})

export default router
