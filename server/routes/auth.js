import { Router } from 'express'
import crypto from 'crypto'
import pool from '../db.js'
import { sendVerificationEmail } from '../mailer.js'
import { hashPassword, verifyPassword } from '../services/password.js'
import { resolveCanUseAi, getGlobalUserAiEnabled, AI_PERMISSION_FOLLOW_GLOBAL } from '../services/ai.js'
import { getClientIP } from '../utils/client-ip.js'
import { signToken, verifyToken, revokeToken, requireAuth } from '../middleware/auth.js'

const router = Router()

// ── IP rate limiter (in-memory, per-minute window) ─
// Shared across send-code, send-reset-code, and login.
const ipRequestLog = new Map() // "bucket:ip" → [timestamp, ...]

function isIpRateLimited(bucket, ip, max = 3, windowMs = 60_000) {
  const now = Date.now()
  const key = `${bucket}:${ip}`
  let entries = ipRequestLog.get(key)
  if (!entries) {
    entries = []
    ipRequestLog.set(key, entries)
  }
  const cutoff = now - windowMs
  const recent = entries.filter(t => t > cutoff)
  if (recent.length >= max) return true
  recent.push(now)
  ipRequestLog.set(key, recent)
  return false
}

// ── Account-level login failure tracker (per-account, per-minute) ─
const loginFailLog = new Map() // identifier → [timestamp, ...]

function recentLoginFails(identifier, windowMs = 60_000) {
  const cutoff = Date.now() - windowMs
  return (loginFailLog.get(identifier) || []).filter(t => t > cutoff)
}

function isAccountLoginLimited(identifier, max = 5, windowMs = 60_000) {
  return recentLoginFails(identifier, windowMs).length >= max
}

function recordLoginFailure(identifier) {
  const recent = recentLoginFails(identifier)
  recent.push(Date.now())
  loginFailLog.set(identifier, recent)
}

function clearLoginFails(identifier) {
  loginFailLog.delete(identifier)
}

// ── Verification code attempt limiter (per type + email, 10 min) ─
const codeFailLog = new Map()

function isCodeVerifyLimited(type, email, max = 5, windowMs = 10 * 60_000) {
  const cutoff = Date.now() - windowMs
  const key = `${type}:${email}`
  const recent = (codeFailLog.get(key) || []).filter(t => t > cutoff)
  codeFailLog.set(key, recent)
  return recent.length >= max
}

function recordCodeFailure(type, email) {
  const cutoff = Date.now() - 10 * 60_000
  const key = `${type}:${email}`
  const recent = (codeFailLog.get(key) || []).filter(t => t > cutoff)
  recent.push(Date.now())
  codeFailLog.set(key, recent)
}

function clearCodeFailures(type, email) {
  codeFailLog.delete(`${type}:${email}`)
}

/** Constant-time comparison for numeric verification codes. */
function safeCodeEqual(a, b) {
  const bufA = Buffer.from(String(a ?? ''))
  const bufB = Buffer.from(String(b ?? ''))
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)
}

function clearStaleRateLimits() {
  const cutoff = Date.now() - 15 * 60_000
  for (const [key, entries] of ipRequestLog) {
    const filtered = entries.filter(t => t > cutoff)
    if (filtered.length === 0) ipRequestLog.delete(key)
    else ipRequestLog.set(key, filtered)
  }
  for (const [id, entries] of loginFailLog) {
    const filtered = entries.filter(t => t > cutoff)
    if (filtered.length === 0) loginFailLog.delete(id)
    else loginFailLog.set(id, filtered)
  }
  for (const [id, entries] of codeFailLog) {
    const filtered = entries.filter(t => t > cutoff)
    if (filtered.length === 0) codeFailLog.delete(id)
    else codeFailLog.set(id, filtered)
  }
}

// Cleanup stale rate-limit entries every 5 min (keep memory small)
setInterval(clearStaleRateLimits, 300_000)

// ── Helpers ───────────────────────────────────────

/**
 * Translate nodemailer/SMTP errors into user-friendly Chinese messages.
 */
function smtpErrorMessage(err) {
  const code = err.code || ''
  const message = err.message || ''
  const response = err.response || ''
  const fullMsg = (message + ' ' + response).toLowerCase()

  if (code === 'ESMTP_NOT_CONFIGURED') return err.message
  if (code.startsWith('ERESEND_')) return err.message

  // ── DNS 解析失败 ──
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || /getaddrinfo|enotfound|dns.*fail/i.test(fullMsg)) {
    return `无法解析邮件服务器地址(${err.hostname || 'SMTP_HOST'})：请确认 SMTP 主机地址正确，且服务器 DNS 可正常解析`
  }

  // ── 连接超时 ──
  if (code === 'ETIMEDOUT' || /timed?\s*out/i.test(fullMsg)) {
    return '连接邮件服务器超时(15s)：端口可能被云服务商封禁 → 请尝试切换到 465 端口(SSL)，或检查防火墙/安全组规则'
  }

  // ── 连接被拒绝 ──
  if (code === 'ECONNREFUSED' || /connection\s+refused/i.test(fullMsg)) {
    return '邮件服务器拒绝连接：端口可能被云服务商封禁(腾讯云/阿里云常封 25/587 端口) → 请尝试切换到 465 端口(SSL)'
  }

  // ── 认证失败 ──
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

  // ── 证书 / TLS 错误 ──
  if (code === 'CERT_HAS_EXPIRED' || /certificate|ssl|tls|self[\s-]*signed|unable\s+to\s+verify|DEPTH_ZERO/i.test(fullMsg)) {
    return '邮件服务器证书验证失败(自签/过期证书)：请尝试使用 465 端口(SSL)，或检查邮件服务器证书配置'
  }

  // ── 通用连接失败 ──
  if (code === 'ESOCKET' || code === 'ECONNRESET' || /socket|connect/i.test(fullMsg)) {
    return '无法连接邮件服务器：端口可能被云服务商封禁 → 请尝试切换到 465 端口(SSL)，或检查 SMTP 主机地址和防火墙规则'
  }

  // ── SMTP 拒收 ──
  if (/550|551|552|553|554/.test(code) || /mailbox|recipient|spam|blocked/i.test(fullMsg)) {
    return `邮件被服务器拒收(${code})：收件地址可能不存在、邮箱已满、或被反垃圾策略拦截`
  }

  // ── 兜底 ──
  return `${code}: ${response}`.trim().replace(/: $/, '') || '未知邮件发送错误'
}

function generateCode() {
  return crypto.randomInt(100000, 1000000).toString()
}

/**
 * 检查邮箱是否在允许的域名白名单中。
 * 白名单为空时表示允许所有域名。
 * @returns {{ allowed: boolean, message?: string }}
 */
async function checkEmailDomain(email) {
  try {
    const [rows] = await pool.query(
      "SELECT setting_value FROM settings WHERE setting_key = 'allowed_email_domains'"
    )
    if (rows.length === 0 || !rows[0].setting_value || !rows[0].setting_value.trim()) {
      return { allowed: true }  // 未配置 → 允许所有
    }

    const raw = rows[0].setting_value.trim()
    // 逗号 / 中文逗号 / 空格 分割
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
    // 查询失败时放行，避免因配置错误阻止所有注册
    return { allowed: true }
  }
}

// ── GET /api/auth/init-status ──────────────────────

router.get('/init-status', async (_req, res) => {
  try {
    const [userCount] = await pool.query('SELECT COUNT(*) AS total FROM users')
    res.json({ needsSetup: userCount[0].total === 0 })
  } catch (err) {
    console.error('[auth/init-status]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/auth/register ───────────────────────

router.post('/register', async (req, res) => {
  try {
    const clientIp = getClientIP(req) || 'unknown'
    if (isIpRateLimited('register', clientIp, 10, 10 * 60_000)) {
      return res.status(429).json({ error: '注册请求过于频繁，请稍后再试' })
    }

    // Check if this is the first user (skip code verification for initial setup)
    const [userCount] = await pool.query('SELECT COUNT(*) AS total FROM users')
    const isFirstUser = userCount[0].total === 0

    // Check if registration is enabled (only when not initial setup)
    if (!isFirstUser) {
      const [regRows] = await pool.query(
        "SELECT setting_value FROM settings WHERE setting_key = 'registration_enabled'"
      )
      if (regRows.length > 0 && regRows[0].setting_value === 'false') {
        return res.status(403).json({ error: '注册功能已被管理员关闭' })
      }
    }

    const { username, email, password, code } = req.body || {}

    // Validate common fields
    if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string' ||
        !username || !email || !password) {
      return res.status(400).json({ error: isFirstUser ? '用户名、邮箱和密码为必填项' : '所有字段都是必填的' })
    }

    if (!isFirstUser && !code) {
      return res.status(400).json({ error: '所有字段都是必填的' })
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

    // Check allowed email domains (skip for first user — initial setup)
    if (!isFirstUser) {
      const domainCheckReg = await checkEmailDomain(umail)
      if (!domainCheckReg.allowed) {
        return res.status(400).json({ error: domainCheckReg.message })
      }
    }

    if (password.length < 6 || password.length > 64) {
      return res.status(400).json({ error: '密码长度需在6-64位之间' })
    }

    // Verify code (skip for first user — initial setup)
    if (!isFirstUser) {
      if (isCodeVerifyLimited('register', umail)) {
        return res.status(429).json({ error: '验证码错误次数过多，请10分钟后再试' })
      }

      const [codes] = await pool.query(
        `SELECT * FROM verification_codes
         WHERE email = ? AND type = 'register' AND used = 0 AND expires_at > ?
         ORDER BY created_at DESC LIMIT 1`,
        [umail, new Date()],
      )

      if (codes.length === 0 || !safeCodeEqual(codes[0].code, code)) {
        recordCodeFailure('register', umail)
        return res.status(400).json({ error: '验证码错误或已过期' })
      }

      // Mark code as used
      await pool.query('UPDATE verification_codes SET used = 1 WHERE id = ?', [codes[0].id])
      clearCodeFailures('register', umail)
    }

    // Check uniqueness
    const [existing] = await pool.query(
      'SELECT id FROM users WHERE username = ? OR email = ?',
      [uname, umail],
    )
    if (existing.length > 0) {
      return res.status(400).json({ error: '用户名或邮箱已被注册' })
    }

    // Create user (first user = super admin)
    // hide_nav_pref = 0: new users default to SHOWING default navigation
    const passwordHash = await hashPassword(password)
    const [result] = await pool.query(
      `INSERT INTO users (username, email, password_hash, is_admin, is_super_admin, hide_nav_pref, can_use_ai) VALUES (?, ?, ?, ?, ?, 0, ?) RETURNING id`,
      [uname, umail, passwordHash, isFirstUser ? 1 : 0, isFirstUser ? 1 : 0, AI_PERMISSION_FOLLOW_GLOBAL],
    )

    const user = {
      id: result.insertId, username: uname, email: umail,
      is_admin: isFirstUser, is_super_admin: isFirstUser,
      hide_default_nav: null, hide_nav_permission: true, can_customize: null,
      hover_enabled: true, hover_delay: 500,
      can_use_ai: await getGlobalUserAiEnabled(),
    }
    const token = signToken(user)

    res.status(201).json({
      message: isFirstUser ? '超级管理员账户创建成功' : '注册成功',
      user,
      token,
    })
  } catch (err) {
    console.error('[auth/register]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/auth/login ──────────────────────────

router.post('/login', async (req, res) => {
  try {
    const { identifier, password } = req.body || {}

    if (typeof identifier !== 'string' || typeof password !== 'string' ||
        !identifier.trim() || !password) {
      return res.status(400).json({ error: '请输入用户名/邮箱和密码' })
    }

    // IP rate limit (10 req/min per IP, before any DB work)
    const clientIp = getClientIP(req) || 'unknown'
    if (isIpRateLimited('login', clientIp, 10, 60_000)) {
      return res.status(429).json({ error: '请求过于频繁，请稍后再试' })
    }

    const trimmed = identifier.trim()
    const accountKey = trimmed.toLowerCase()

    // Account-level rate limit (5 failed attempts per account per minute)
    if (isAccountLoginLimited(accountKey, 5, 60_000)) {
      return res.status(429).json({ error: '登录尝试次数过多，请1分钟后再试' })
    }

    const [users] = await pool.query(
      'SELECT * FROM users WHERE username = ? OR email = ?',
      [trimmed, trimmed.toLowerCase()],
    )

    if (users.length === 0) {
      recordLoginFailure(accountKey)
      return res.status(401).json({ error: '用户名或密码错误' })
    }

    const user = users[0]
    if (!(await verifyPassword(password, user.password_hash))) {
      recordLoginFailure(accountKey)
      return res.status(401).json({ error: '用户名或密码错误' })
    }

    // Successful login — clear account failure log
    clearLoginFails(accountKey)

    const isAdmin = !!user.is_admin
    const isSuperAdmin = !!user.is_super_admin

    // Query global toggles for tristate resolution
    let hideNavGlobalEnabled = true
    let userAiGlobalEnabled = true
    try {
      const [sRows] = await pool.query(
        "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('user_hide_default_nav_enabled', 'user_ai_enabled')"
      )
      for (const row of sRows) {
        if (row.setting_key === 'user_hide_default_nav_enabled') {
          hideNavGlobalEnabled = row.setting_value !== 'false'
        } else if (row.setting_key === 'user_ai_enabled') {
          userAiGlobalEnabled = row.setting_value !== 'false'
        }
      }
    } catch { /* ignore — keep default true */ }

    // Permission (admin-granted) vs preference (user toggle) — separate columns
    // hide_default_nav is now tristate: NULL = follow global, 1 = force allow, 0 = force deny
    const hideNavRaw = user.hide_default_nav  // null | 0 | 1
    const hideNavPermission = hideNavRaw === 1 || (hideNavRaw !== 0 && hideNavGlobalEnabled)
    const hideNavPref = user.hide_nav_pref  // NULL = use permission as default
    const hideDefaultNav = hideNavPref !== null ? !!hideNavPref : hideNavPermission
    const canCustomize = user.can_customize
    const hoverEnabled = user.hover_enabled ?? true
    const hoverDelay = user.hover_delay ?? 500

    const canUseAI = await resolveCanUseAi(user.can_use_ai, userAiGlobalEnabled)

    const token = signToken({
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
    })

    res.json({
      message: '登录成功',
      user: {
        id: user.id, username: user.username, email: user.email,
        is_admin: isAdmin, is_super_admin: isSuperAdmin,
        hide_default_nav: hideDefaultNav, hide_nav_permission: hideNavPermission,
        can_customize: canCustomize,
        hover_enabled: hoverEnabled, hover_delay: hoverDelay,
        can_use_ai: canUseAI,
      },
      token,
    })
  } catch (err) {
    console.error('[auth/login]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/auth/send-code ──────────────────────

router.post('/send-code', async (req, res) => {
  try {
    // Check if registration is enabled
    const [regRows] = await pool.query(
      "SELECT setting_value FROM settings WHERE setting_key = 'registration_enabled'"
    )
    if (regRows.length > 0 && regRows[0].setting_value === 'false') {
      return res.status(403).json({ error: '注册功能已被管理员关闭' })
    }

    const { email } = req.body || {}
    const umail = typeof email === 'string' ? email.trim().toLowerCase() : ''

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(umail)) {
      return res.status(400).json({ error: '邮箱格式不正确' })
    }

    // IP rate limit (3 req/min per IP, before any DB work)
    const clientIp = getClientIP(req) || 'unknown'
    if (isIpRateLimited('send-code', clientIp)) {
      return res.status(429).json({ error: '请求过于频繁，请稍后再试' })
    }

    // Check allowed email domains
    const domainCheck = await checkEmailDomain(umail)
    if (!domainCheck.allowed) {
      return res.status(400).json({ error: domainCheck.message })
    }

    // Check if already registered
    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [umail])
    if (existing.length > 0) {
      return res.status(400).json({ error: '该邮箱已被注册' })
    }

    // Check cooldown (60s between sends)
    const [recent] = await pool.query(
      `SELECT created_at FROM verification_codes
       WHERE email = ? AND type = 'register' AND created_at > ?
       ORDER BY created_at DESC LIMIT 1`,
      [umail, new Date(Date.now() - 60_000)],
    )
    if (recent.length > 0) {
      return res.status(429).json({ error: '发送过于频繁，请60秒后再试' })
    }

    const code = generateCode()

    // Send email FIRST — if SMTP fails, don't waste the code
    try {
      await sendVerificationEmail(umail, code, 'register')
    } catch (mailErr) {
      console.error('[auth/send-code] Mail error:', mailErr.code, mailErr.response || mailErr.message)
      const mailError = smtpErrorMessage(mailErr)
      return res.status(500).json({ error: `邮件发送失败：${mailError}` })
    }

    await pool.query(
      `INSERT INTO verification_codes (email, code, type, expires_at)
       VALUES (?, ?, 'register', ?)`,
      [umail, code, new Date(Date.now() + 5 * 60_000)],
    )

    res.json({ message: '验证码已发送', cooldown: 60 })
  } catch (err) {
    console.error('[auth/send-code]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/auth/send-reset-code ────────────────

router.post('/send-reset-code', async (req, res) => {
  try {
    const { email } = req.body || {}
    const umail = typeof email === 'string' ? email.trim().toLowerCase() : ''

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(umail)) {
      return res.status(400).json({ error: '邮箱格式不正确' })
    }

    // IP rate limit (3 req/min per IP, before any DB work)
    const clientIp = getClientIP(req) || 'unknown'
    if (isIpRateLimited('reset-code', clientIp)) {
      return res.status(429).json({ error: '请求过于频繁，请稍后再试' })
    }

    // Check cooldown first (always, before checking if email exists)
    const [recent] = await pool.query(
      `SELECT created_at FROM verification_codes
       WHERE email = ? AND type = 'reset' AND created_at > ?
       ORDER BY created_at DESC LIMIT 1`,
      [umail, new Date(Date.now() - 60_000)],
    )
    if (recent.length > 0) {
      // Still return success to avoid enumeration — just skip sending
      return res.json({ message: '验证码已发送', cooldown: 60 })
    }

    // Check if email is registered (do not reveal existence to prevent enumeration)
    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [umail])
    if (existing.length === 0) {
      return res.json({ message: '如果该邮箱已注册，验证码将发送至邮箱', cooldown: 60 })
    }

    const code = generateCode()

    // Send email FIRST — if SMTP fails, don't waste the code
    try {
      await sendVerificationEmail(umail, code, 'reset')
    } catch (mailErr) {
      console.error('[auth/send-reset-code] Mail error:', mailErr.code, mailErr.response || mailErr.message)
      const mailError = smtpErrorMessage(mailErr)
      return res.status(500).json({ error: `邮件发送失败：${mailError}` })
    }

    await pool.query(
      `INSERT INTO verification_codes (email, code, type, expires_at)
       VALUES (?, ?, 'reset', ?)`,
      [umail, code, new Date(Date.now() + 5 * 60_000)],
    )

    res.json({ message: '验证码已发送', cooldown: 60 })
  } catch (err) {
    console.error('[auth/send-reset-code]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/auth/reset-password ─────────────────

router.post('/reset-password', async (req, res) => {
  try {
    const clientIp = getClientIP(req) || 'unknown'
    if (isIpRateLimited('reset-password', clientIp, 10, 10 * 60_000)) {
      return res.status(429).json({ error: '请求过于频繁，请稍后再试' })
    }

    const { email, password, code } = req.body || {}
    const umail = typeof email === 'string' ? email.trim().toLowerCase() : ''

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(umail)) {
      return res.status(400).json({ error: '邮箱格式不正确' })
    }
    if (typeof password !== 'string' || !password || password.length < 6 || password.length > 64) {
      return res.status(400).json({ error: '密码长度需在6-64位之间' })
    }
    if (!code) {
      return res.status(400).json({ error: '请输入验证码' })
    }

    if (isCodeVerifyLimited('reset', umail)) {
      return res.status(429).json({ error: '验证码错误次数过多，请10分钟后再试' })
    }

    // Verify code
    const [codes] = await pool.query(
      `SELECT * FROM verification_codes
       WHERE email = ? AND type = 'reset' AND used = 0 AND expires_at > ?
       ORDER BY created_at DESC LIMIT 1`,
      [umail, new Date()],
    )

    if (codes.length === 0 || !safeCodeEqual(codes[0].code, code)) {
      recordCodeFailure('reset', umail)
      return res.status(400).json({ error: '验证码错误或已过期' })
    }

    // Mark code as used
    await pool.query('UPDATE verification_codes SET used = 1 WHERE id = ?', [codes[0].id])
    clearCodeFailures('reset', umail)

    // Update password
    const passwordHash = await hashPassword(password)
    await pool.query('UPDATE users SET password_hash = ? WHERE email = ?', [passwordHash, umail])

    res.json({ message: '密码重置成功，请重新登录' })
  } catch (err) {
    console.error('[auth/reset-password]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── GET /api/auth/me ──────────────────────────────

router.get('/me', async (req, res) => {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: '未登录' })
    }

    const token = authHeader.slice(7)
    const user = verifyToken(token)
    if (!user) {
      return res.status(401).json({ error: '登录已过期，请重新登录' })
    }

    // Check is_admin, is_super_admin, hide_default_nav (permission), hide_nav_pref (preference), can_customize, hover fields from DB
    try {
      const [rows] = await pool.query(
        'SELECT is_admin, is_super_admin, hide_default_nav, hide_nav_pref, can_customize, hover_enabled, hover_delay, can_use_ai FROM users WHERE id = ?',
        [user.id],
      )
      if (rows.length > 0) {
        user.is_admin = !!rows[0].is_admin
        user.is_super_admin = !!rows[0].is_super_admin

        // Query global toggles for tristate resolution
        let hideGlobalEnabled = true
        let userAiGlobalEnabled = true
        try {
          const [sRows] = await pool.query(
            "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('user_hide_default_nav_enabled', 'user_ai_enabled')"
          )
          for (const row of sRows) {
            if (row.setting_key === 'user_hide_default_nav_enabled') {
              hideGlobalEnabled = row.setting_value !== 'false'
            } else if (row.setting_key === 'user_ai_enabled') {
              userAiGlobalEnabled = row.setting_value !== 'false'
            }
          }
        } catch { /* ignore */ }

        // Separate permission from preference — now tristate (null/0/1)
        const hideRaw = rows[0].hide_default_nav  // null | 0 | 1
        const hidePerm = hideRaw === 1 || (hideRaw !== 0 && hideGlobalEnabled)
        const hidePref = rows[0].hide_nav_pref
        user.hide_default_nav = hidePref !== null ? !!hidePref : hidePerm  // effective preference
        user.hide_nav_permission = hidePerm  // effective permission gate
        user.can_customize = rows[0].can_customize
        user.hover_enabled = rows[0].hover_enabled ?? true
        user.hover_delay = rows[0].hover_delay ?? 500
        user.can_use_ai = await resolveCanUseAi(rows[0].can_use_ai, userAiGlobalEnabled)
      }
    } catch { /* ignore — non-critical */ }

    // Fetch review status counts for user's links & categories
    try {
      const [linkCounts] = await pool.query(
        `SELECT review_status, COUNT(*) AS cnt FROM nav_links
         WHERE user_id = ? AND review_status IN ('pending','approved','rejected','banned')
         GROUP BY review_status`,
        [user.id]
      )
      user.linkReview = {}
      for (const row of linkCounts) {
        user.linkReview[row.review_status] = row.cnt
      }

      const [catCounts] = await pool.query(
        `SELECT review_status, COUNT(*) AS cnt FROM categories
         WHERE user_id = ? AND review_status IN ('pending','approved','rejected','banned')
         GROUP BY review_status`,
        [user.id]
      )
      user.categoryReview = {}
      for (const row of catCounts) {
        user.categoryReview[row.review_status] = row.cnt
      }
    } catch { /* ignore — non-critical */ }

    res.json({ user })
  } catch (err) {
    console.error('[auth/me]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── PUT /api/auth/me/preferences ──────────────────

router.put('/me/preferences', requireAuth, async (req, res) => {
  try {
    const { hide_default_nav, hover_enabled, hover_delay } = req.body

    // Check permission for hide_default_nav (tristate: NULL = follow global, 1 = force allow, 0 = force deny)
    if (hide_default_nav !== undefined && hide_default_nav) {
      // Query global toggle
      let hideGlobalEnabled = true
      try {
        const [settingRows] = await pool.query(
          "SELECT setting_value FROM settings WHERE setting_key = 'user_hide_default_nav_enabled'"
        )
        if (settingRows.length > 0) hideGlobalEnabled = settingRows[0].setting_value !== 'false'
      } catch { /* keep true */ }

      // Check per-user permission (admin-granted via permissions modal).
      // hide_default_nav (the column) is the PERMISSION — never user-modified.
      // hide_nav_pref (separate column) is the user's toggle PREFERENCE.
      const [userRows] = await pool.query(
        'SELECT hide_default_nav FROM users WHERE id = ?', [req.user.id]
      )
      if (userRows.length > 0) {
        const hideRaw = userRows[0].hide_default_nav  // null | 0 | 1
        const allowed = hideRaw === 1 || (hideRaw !== 0 && hideGlobalEnabled)
        if (!allowed) {
          return res.status(403).json({ error: '你暂无权限隐藏默认导航，请联系管理员开启此权限' })
        }
      }
    }

    const updates = []
    const params = []
    if (hide_default_nav !== undefined) {
      // Save user's toggle preference to hide_nav_pref (NOT hide_default_nav — that's the permission)
      updates.push('hide_nav_pref = ?')
      params.push(hide_default_nav ? 1 : 0)
    }
    if (hover_enabled !== undefined) {
      updates.push('hover_enabled = ?')
      params.push(hover_enabled ? 1 : 0)
    }
    if (hover_delay !== undefined) {
      // Clamp hover delay to 200-2000ms
      const delay = Math.max(200, Math.min(2000, Number(hover_delay) || 500))
      updates.push('hover_delay = ?')
      params.push(delay)
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: '无更新字段' })
    }

    params.push(req.user.id)
    await pool.query(
      `UPDATE users SET ${updates.join(', ')} WHERE id = ?`,
      params,
    )

    // Return updated preferences — compute effective hide state
    const [rows] = await pool.query(
      'SELECT hide_default_nav, hide_nav_pref, can_customize, hover_enabled, hover_delay FROM users WHERE id = ?',
      [req.user.id],
    )
    // Re-query global toggle for tristate resolution (same as /login and /me)
    let hideGlobalEnabled = true
    try {
      const [sRows] = await pool.query(
        "SELECT setting_value FROM settings WHERE setting_key = 'user_hide_default_nav_enabled'"
      )
      if (sRows.length > 0) hideGlobalEnabled = sRows[0].setting_value !== 'false'
    } catch { /* ignore — keep default true */ }

    // Tristate permission: NULL = follow global, 1 = force allow, 0 = force deny
    const hideRaw = rows[0]?.hide_default_nav  // null | 0 | 1
    const hideNavPermission = hideRaw === 1 || (hideRaw !== 0 && hideGlobalEnabled)
    const hideNavPref = rows[0]?.hide_nav_pref
    const effectiveHide = hideNavPref !== null ? !!hideNavPref : hideNavPermission

    res.json({
      message: '偏好已保存',
      preferences: {
        hide_default_nav: effectiveHide,
        hide_nav_permission: hideNavPermission,
        can_customize: rows[0]?.can_customize,
        hover_enabled: rows[0]?.hover_enabled ?? true,
        hover_delay: rows[0]?.hover_delay ?? 500,
      },
    })
  } catch (err) {
    console.error('[auth/preferences]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/auth/logout ─────────────────────────

router.post('/logout', (req, res) => {
  const authHeader = req.headers.authorization
  if (authHeader && authHeader.startsWith('Bearer ')) {
    revokeToken(authHeader.slice(7))
  }
  res.json({ message: '已退出登录' })
})

export default router
