import { ref, computed } from 'vue'

const USERS_KEY = 'nax-users'
const SESSION_KEY = 'nax-session'

/**
 * SHA-256 hash via Web Crypto API.
 */
async function sha256(message) {
  const encoder = new TextEncoder()
  const data = encoder.encode(message)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Load persisted users and session.
 */
function loadUsers() {
  try {
    return JSON.parse(localStorage.getItem(USERS_KEY) || '[]')
  } catch {
    return []
  }
}

function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')
    // Validate session hasn't expired (7 days)
    if (s && s.expiresAt && Date.now() < s.expiresAt) return s
    localStorage.removeItem(SESSION_KEY)
    return null
  } catch {
    return null
  }
}

// Module-level reactive state
const stored = loadSession()
const currentUser = ref(stored?.username || '')
const sessionToken = ref(stored?.token || '')
const users = ref(loadUsers())
const showModal = ref(false)
const pendingCode = ref(null) // { email, code, expiresAt }

function persistUsers() {
  localStorage.setItem(USERS_KEY, JSON.stringify(users.value))
}

function persistSession() {
  if (currentUser.value && sessionToken.value) {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        username: currentUser.value,
        token: sessionToken.value,
        expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
      }),
    )
  } else {
    localStorage.removeItem(SESSION_KEY)
  }
}

export function useAuth() {
  const isLoggedIn = computed(() => !!(currentUser.value && sessionToken.value))

  function openLogin() {
    showModal.value = true
  }

  function closeLogin() {
    showModal.value = false
  }

  /**
   * Login with email/username + password.
   */
  async function login(identifier, password) {
    // Normalize: trim + lowercase for email comparison
    const trimmed = identifier.trim()
    const hash = await sha256(password)

    const user = users.value.find((u) => {
      const identifierMatch =
        u.username === trimmed || u.email.toLowerCase() === trimmed.toLowerCase()
      return identifierMatch && u.passwordHash === hash
    })

    if (!user) {
      throw new Error('用户名或密码错误')
    }

    currentUser.value = user.username
    sessionToken.value = crypto.randomUUID()
    persistSession()
    return user
  }

  /**
   * Register a new account.
   */
  async function register({ username, email, password, code }) {
    // Normalize
    const uname = username.trim()
    const umail = email.trim().toLowerCase()

    // Validate verification code
    if (!pendingCode.value || pendingCode.value.email !== umail) {
      throw new Error('请先获取验证码')
    }
    if (pendingCode.value.code !== code) {
      throw new Error('验证码错误')
    }
    if (Date.now() > pendingCode.value.expiresAt) {
      pendingCode.value = null
      throw new Error('验证码已过期，请重新获取')
    }

    // Uniqueness
    if (users.value.some((u) => u.username === uname)) {
      throw new Error('用户名已存在')
    }
    if (users.value.some((u) => u.email.toLowerCase() === umail)) {
      throw new Error('邮箱已被注册')
    }

    const passwordHash = await sha256(password)
    const newUser = {
      id: crypto.randomUUID(),
      username: uname,
      email: umail,
      passwordHash,
      createdAt: new Date().toISOString(),
    }

    users.value = [...users.value, newUser]
    persistUsers()

    // Clear pending code
    pendingCode.value = null

    // Auto-login
    currentUser.value = uname
    sessionToken.value = crypto.randomUUID()
    persistSession()

    return newUser
  }

  /**
   * Send verification code to email (simulated).
   */
  function sendVerificationCode(email) {
    const umail = email.trim().toLowerCase()
    // Check if email already registered
    if (users.value.some((u) => u.email.toLowerCase() === umail)) {
      throw new Error('邮箱已被注册')
    }

    // Generate 6-digit code
    const code = String(Math.floor(100000 + Math.random() * 900000))
    pendingCode.value = {
      email: umail,
      code,
      expiresAt: Date.now() + 5 * 60 * 1000, // 5 min
    }

    // In production this would send an email; for demo we log it
    console.log(`[Dev] 验证码已发送至 ${umail}: ${code}`)
    return true
  }

  /**
   * Reset password (forgot password flow).
   */
  async function resetPassword(email, newPassword, code) {
    const umail = email.trim().toLowerCase()

    if (!pendingCode.value || pendingCode.value.email !== umail) {
      throw new Error('请先获取验证码')
    }
    if (pendingCode.value.code !== code) {
      throw new Error('验证码错误')
    }
    if (Date.now() > pendingCode.value.expiresAt) {
      pendingCode.value = null
      throw new Error('验证码已过期，请重新获取')
    }

    const idx = users.value.findIndex((u) => u.email.toLowerCase() === umail)
    if (idx === -1) {
      throw new Error('该邮箱未注册')
    }

    const newHash = await sha256(newPassword)
    users.value[idx] = { ...users.value[idx], passwordHash: newHash }
    persistUsers()
    pendingCode.value = null

    return true
  }

  /**
   * Send verification code for password reset.
   */
  function sendResetCode(email) {
    const umail = email.trim().toLowerCase()
    if (!users.value.some((u) => u.email.toLowerCase() === umail)) {
      throw new Error('该邮箱未注册')
    }

    const code = String(Math.floor(100000 + Math.random() * 900000))
    pendingCode.value = {
      email: umail,
      code,
      expiresAt: Date.now() + 5 * 60 * 1000,
    }

    console.log(`[Dev] 密码重置验证码已发送至 ${umail}: ${code}`)
    return true
  }

  function logout() {
    currentUser.value = ''
    sessionToken.value = ''
    localStorage.removeItem(SESSION_KEY)
    showModal.value = false
  }

  function getPendingCodeEmail() {
    return pendingCode.value?.email || ''
  }

  return {
    currentUser,
    isLoggedIn,
    showModal,
    openLogin,
    closeLogin,
    login,
    register,
    resetPassword,
    sendVerificationCode,
    sendResetCode,
    logout,
    getPendingCodeEmail,
  }
}
