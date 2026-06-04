import { Router } from 'express'
import crypto from 'crypto'
import pool from '../db.js'
import { sendVerificationEmail } from '../mailer.js'
import { setToken, getUserByToken, removeToken, requireAuth } from '../middleware/auth.js'

const router = Router()

// ── Helpers ───────────────────────────────────────

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex')
  return `${salt}:${hash}`
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':')
  const attempt = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex')
  return attempt === hash
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex')
}

function generateCode() {
  return String(Math.floor(100000 + Math.random() * 900000))
}

// ── POST /api/auth/register ───────────────────────

router.post('/register', async (req, res) => {
  try {
    // Check if registration is enabled
    const [regRows] = await pool.query(
      "SELECT setting_value FROM settings WHERE setting_key = 'registration_enabled'"
    )
    if (regRows.length > 0 && regRows[0].setting_value === 'false') {
      return res.status(403).json({ error: '注册功能已被管理员关闭' })
    }

    const { username, email, password, code } = req.body

    // Validate
    if (!username || !email || !password || !code) {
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
    if (password.length < 6 || password.length > 64) {
      return res.status(400).json({ error: '密码长度需在6-64位之间' })
    }

    // Verify code
    const [codes] = await pool.query(
      `SELECT * FROM verification_codes
       WHERE email = ? AND type = 'register' AND used = 0 AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1`,
      [umail],
    )

    if (codes.length === 0 || codes[0].code !== code) {
      return res.status(400).json({ error: '验证码错误或已过期' })
    }

    // Check uniqueness
    const [existing] = await pool.query(
      'SELECT id FROM users WHERE username = ? OR email = ?',
      [uname, umail],
    )
    if (existing.length > 0) {
      return res.status(400).json({ error: '用户名或邮箱已被注册' })
    }

    // Mark code as used
    await pool.query('UPDATE verification_codes SET used = 1 WHERE id = ?', [codes[0].id])

    // Check if this is the first user (auto-admin)
    const [userCount] = await pool.query('SELECT COUNT(*) AS total FROM users')
    const isFirstUser = userCount[0].total === 0

    // Create user
    const passwordHash = hashPassword(password)
    const [result] = await pool.query(
      `INSERT INTO users (username, email, password_hash, is_admin, is_super_admin) VALUES (?, ?, ?, ?, ?)`,
      [uname, umail, passwordHash, isFirstUser ? 1 : 0, isFirstUser ? 1 : 0],
    )

    const user = {
      id: result.insertId, username: uname, email: umail,
      is_admin: isFirstUser, is_super_admin: isFirstUser,
      hide_default_nav: false, can_customize: null,
    }
    const token = generateToken()
    setToken(token, user)

    res.status(201).json({
      message: '注册成功',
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
    const { identifier, password } = req.body

    if (!identifier || !password) {
      return res.status(400).json({ error: '请输入用户名/邮箱和密码' })
    }

    const trimmed = identifier.trim()

    const [users] = await pool.query(
      'SELECT * FROM users WHERE username = ? OR email = ?',
      [trimmed, trimmed.toLowerCase()],
    )

    if (users.length === 0) {
      return res.status(401).json({ error: '用户名或密码错误' })
    }

    const user = users[0]
    if (!verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: '用户名或密码错误' })
    }

    const isAdmin = !!user.is_admin
    const isSuperAdmin = !!user.is_super_admin
    const hideDefaultNav = !!user.hide_default_nav
    const canCustomize = user.can_customize

    const token = generateToken()
    setToken(token, {
      id: user.id,
      username: user.username,
      email: user.email,
      is_admin: isAdmin,
      is_super_admin: isSuperAdmin,
      hide_default_nav: hideDefaultNav,
      can_customize: canCustomize,
    })

    res.json({
      message: '登录成功',
      user: {
        id: user.id, username: user.username, email: user.email,
        is_admin: isAdmin, is_super_admin: isSuperAdmin,
        hide_default_nav: hideDefaultNav, can_customize: canCustomize,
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

    const { email } = req.body
    const umail = (email || '').trim().toLowerCase()

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(umail)) {
      return res.status(400).json({ error: '邮箱格式不正确' })
    }

    // Check if already registered
    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [umail])
    if (existing.length > 0) {
      return res.status(400).json({ error: '该邮箱已被注册' })
    }

    // Check cooldown (60s between sends)
    const [recent] = await pool.query(
      `SELECT created_at FROM verification_codes
       WHERE email = ? AND type = 'register' AND created_at > DATE_SUB(NOW(), INTERVAL 60 SECOND)
       ORDER BY created_at DESC LIMIT 1`,
      [umail],
    )
    if (recent.length > 0) {
      return res.status(429).json({ error: '发送过于频繁，请60秒后再试' })
    }

    const code = generateCode()

    await pool.query(
      `INSERT INTO verification_codes (email, code, type, expires_at)
       VALUES (?, ?, 'register', DATE_ADD(NOW(), INTERVAL 5 MINUTE))`,
      [umail, code],
    )

    await sendVerificationEmail(umail, code, 'register')

    res.json({ message: '验证码已发送', cooldown: 60 })
  } catch (err) {
    console.error('[auth/send-code]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/auth/send-reset-code ────────────────

router.post('/send-reset-code', async (req, res) => {
  try {
    const { email } = req.body
    const umail = (email || '').trim().toLowerCase()

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(umail)) {
      return res.status(400).json({ error: '邮箱格式不正确' })
    }

    // Check cooldown first (always, before checking if email exists)
    const [recent] = await pool.query(
      `SELECT created_at FROM verification_codes
       WHERE email = ? AND type = 'reset' AND created_at > DATE_SUB(NOW(), INTERVAL 60 SECOND)
       ORDER BY created_at DESC LIMIT 1`,
      [umail],
    )
    if (recent.length > 0) {
      // Still return success to avoid enumeration — just skip sending
      return res.json({ message: '验证码已发送', cooldown: 60 })
    }

    // Check if email is registered (silently, to prevent enumeration)
    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [umail])
    if (existing.length === 0) {
      // Don't reveal that email isn't registered — return same success message
      return res.json({ message: '验证码已发送', cooldown: 60 })
    }

    const code = generateCode()

    await pool.query(
      `INSERT INTO verification_codes (email, code, type, expires_at)
       VALUES (?, ?, 'reset', DATE_ADD(NOW(), INTERVAL 5 MINUTE))`,
      [umail, code],
    )

    await sendVerificationEmail(umail, code, 'reset')

    res.json({ message: '验证码已发送', cooldown: 60 })
  } catch (err) {
    console.error('[auth/send-reset-code]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/auth/reset-password ─────────────────

router.post('/reset-password', async (req, res) => {
  try {
    const { email, password, code } = req.body
    const umail = (email || '').trim().toLowerCase()

    if (!password || password.length < 6 || password.length > 64) {
      return res.status(400).json({ error: '密码长度需在6-64位之间' })
    }

    // Verify code
    const [codes] = await pool.query(
      `SELECT * FROM verification_codes
       WHERE email = ? AND type = 'reset' AND used = 0 AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1`,
      [umail],
    )

    if (codes.length === 0 || codes[0].code !== code) {
      return res.status(400).json({ error: '验证码错误或已过期' })
    }

    // Mark code as used
    await pool.query('UPDATE verification_codes SET used = 1 WHERE id = ?', [codes[0].id])

    // Update password
    const passwordHash = hashPassword(password)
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
    const user = getUserByToken(token)
    if (!user) {
      return res.status(401).json({ error: '登录已过期，请重新登录' })
    }

    // Check is_admin, is_super_admin, hide_default_nav, can_customize from DB
    try {
      const [rows] = await pool.query(
        'SELECT is_admin, is_super_admin, hide_default_nav, can_customize FROM users WHERE id = ?',
        [user.id],
      )
      if (rows.length > 0) {
        user.is_admin = !!rows[0].is_admin
        user.is_super_admin = !!rows[0].is_super_admin
        user.hide_default_nav = !!rows[0].hide_default_nav
        user.can_customize = rows[0].can_customize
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
    const { hide_default_nav } = req.body

    const updates = []
    const params = []
    if (hide_default_nav !== undefined) {
      updates.push('hide_default_nav = ?')
      params.push(hide_default_nav ? 1 : 0)
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: '无更新字段' })
    }

    params.push(req.user.id)
    await pool.query(
      `UPDATE users SET ${updates.join(', ')} WHERE id = ?`,
      params,
    )

    // Return updated preferences
    const [rows] = await pool.query(
      'SELECT hide_default_nav, can_customize FROM users WHERE id = ?',
      [req.user.id],
    )

    res.json({
      message: '偏好已保存',
      preferences: {
        hide_default_nav: !!rows[0]?.hide_default_nav,
        can_customize: rows[0]?.can_customize,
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
    removeToken(authHeader.slice(7))
  }
  res.json({ message: '已退出登录' })
})

export default router
