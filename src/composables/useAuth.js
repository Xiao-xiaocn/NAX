import { ref, computed } from 'vue'

const API_BASE = '/api/auth'
const SESSION_KEY = 'nax-session'

/**
 * Persist session token to localStorage (7 days).
 */
function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')
    if (s && s.token && s.expiresAt && Date.now() < s.expiresAt) return s
    localStorage.removeItem(SESSION_KEY)
    return null
  } catch {
    return null
  }
}

function saveSession(user, token) {
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      id: user.id,
      username: user.username,
      email: user.email,
      token,
      is_admin: user.is_admin || false,
      is_super_admin: user.is_super_admin || false,
      hide_default_nav: user.hide_default_nav || false,
      hide_nav_permission: user.hide_nav_permission || false,
      can_customize: user.can_customize ?? null,
      hover_enabled: user.hover_enabled ?? true,
      hover_delay: user.hover_delay ?? 500,
      can_use_ai: user.can_use_ai ?? true,
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    }),
  )
}

function clearSession() {
  localStorage.removeItem(SESSION_KEY)
}

/**
 * Generic fetch wrapper with JSON error handling.
 */
async function apiFetch(url, options = {}) {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  })
  // Try to parse JSON, but handle empty/invalid responses (e.g. proxy errors)
  let data = null
  try {
    data = await res.json()
  } catch {
    // Response body is empty or not valid JSON (server down, proxy error, etc.)
  }
  if (!res.ok) {
    throw new Error(data?.error || `服务器错误 (${res.status})，请确认API服务是否启动`)
  }
  if (!data) {
    throw new Error(`服务器返回空响应 (${res.status})，请确认API服务是否启动`)
  }
  return data
}

function authHeaders() {
  const session = loadSession()
  return session?.token ? { Authorization: `Bearer ${session.token}` } : {}
}

// ── Module-level reactive state ──────────────────

const stored = loadSession()
const hasSession = !!(stored && stored.token && Date.now() < stored.expiresAt)
const userId = ref(hasSession ? stored.id : null)
const currentUser = ref(hasSession ? stored.username : '')
const isAdmin = ref(hasSession ? stored.is_admin : false)
const isSuperAdmin = ref(hasSession ? stored.is_super_admin : false)
const hideDefaultNav = ref(hasSession ? stored.hide_default_nav : false)
const hideNavPermission = ref(hasSession ? (stored.hide_nav_permission || false) : false)
const canCustomize = ref(hasSession ? stored.can_customize ?? null : null)
const hoverEnabled = ref(hasSession ? stored.hover_enabled ?? true : true)
const hoverDelay = ref(hasSession ? stored.hover_delay ?? 500 : 500)
const canUseAI = ref(hasSession ? stored.can_use_ai ?? true : true)
const isLoggedIn = ref(hasSession)
const linkReview = ref({})       // { pending: n, approved: n, rejected: n, banned: n }
const categoryReview = ref({})   // { pending: n, approved: n, rejected: n, banned: n }
const needsSetup = ref(false)   // true when no users exist (initial setup mode)
const showModal = ref(false)
const loginTab = ref('login') // 'login' | 'register' | 'forgot'
const pendingCodeEmail = ref('') // email that just received a code

export function useAuth() {
  const currentUserId = computed(() => userId.value)

  function openLogin(tab = 'login') {
    // If setup needed, always show register tab
    if (needsSetup.value) tab = 'register'
    loginTab.value = tab
    showModal.value = true
  }

  function closeLogin() {
    showModal.value = false
    loginTab.value = 'login'
  }

  /**
   * Check if the system needs initial setup (no users exist).
   */
  async function checkInitStatus() {
    try {
      const res = await fetch(`${API_BASE}/init-status`)
      if (res.ok) {
        const data = await res.json()
        needsSetup.value = data.needsSetup === true
      }
    } catch {
      // Assume setup not needed on error (server may be down)
      needsSetup.value = false
    }
  }

  /**
   * Login with username/email + password.
   */
  async function login(identifier, password) {
    const data = await apiFetch('/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    })

    currentUser.value = data.user.username
    userId.value = data.user.id
    isAdmin.value = data.user.is_admin || false
    isSuperAdmin.value = data.user.is_super_admin || false
    hideDefaultNav.value = data.user.hide_default_nav || false
    hideNavPermission.value = data.user.hide_nav_permission || false
    canCustomize.value = data.user.can_customize ?? null
    hoverEnabled.value = data.user.hover_enabled ?? true
    hoverDelay.value = data.user.hover_delay ?? 500
    canUseAI.value = data.user.can_use_ai ?? true
    isLoggedIn.value = true
    saveSession(data.user, data.token)
    return data.user
  }

  /**
   * Register a new account.
   */
  async function register({ username, email, password, code }) {
    const data = await apiFetch('/register', {
      method: 'POST',
      body: JSON.stringify({ username, email, password, code }),
    })

    currentUser.value = data.user.username
    userId.value = data.user.id
    isAdmin.value = data.user.is_admin || false
    isSuperAdmin.value = data.user.is_super_admin || false
    hideDefaultNav.value = data.user.hide_default_nav || false
    hideNavPermission.value = data.user.hide_nav_permission || false
    canCustomize.value = data.user.can_customize ?? null
    hoverEnabled.value = data.user.hover_enabled ?? true
    hoverDelay.value = data.user.hover_delay ?? 500
    canUseAI.value = data.user.can_use_ai ?? true
    isLoggedIn.value = true
    needsSetup.value = false  // Setup complete
    saveSession(data.user, data.token)
    pendingCodeEmail.value = ''
    return data.user
  }

  /**
   * Send verification code for registration.
   */
  async function sendVerificationCode(email) {
    await apiFetch('/send-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
    pendingCodeEmail.value = email
    return true
  }

  /**
   * Reset password (forgot password flow).
   */
  async function resetPassword(email, newPassword, code) {
    await apiFetch('/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, password: newPassword, code }),
    })
    pendingCodeEmail.value = ''
    return true
  }

  /**
   * Send verification code for password reset.
   */
  async function sendResetCode(email) {
    await apiFetch('/send-reset-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
    pendingCodeEmail.value = email
    return true
  }

  /**
   * Verify current session token is still valid.
   * Returns user object if valid, null otherwise.
   */
  async function verifySession() {
    const s = loadSession()
    if (!s?.token) return null

    try {
      const res = await fetch(`${API_BASE}/me`, {
        headers: { Authorization: `Bearer ${s.token}` },
      })
      if (!res.ok) {
        // Server returned an error (e.g. 401) — but DON'T clear local session.
        // The token might be genuinely expired, but clearing on every transient
        // failure (force-refresh, Vite proxy restart, etc.) destroys UX.
        // Individual API calls will reject with 401 if the token is truly invalid.
        if (res.status === 401) {
          // Token truly invalid — clear only on explicit 401
          clearSession()
          currentUser.value = ''
          userId.value = null
          isAdmin.value = false
          isSuperAdmin.value = false
          hideDefaultNav.value = false
          hideNavPermission.value = false
          canCustomize.value = null
          hoverEnabled.value = true
          hoverDelay.value = 500
          canUseAI.value = true
          linkReview.value = {}
          categoryReview.value = {}
          isLoggedIn.value = false
          return null
        }
        // Server error (5xx) or other — keep local session as fallback
        return s.username ? { username: s.username } : null
      }
      const data = await res.json()
      currentUser.value = data.user.username
      userId.value = data.user.id
      isAdmin.value = data.user.is_admin || false
      isSuperAdmin.value = data.user.is_super_admin || false
      hideDefaultNav.value = data.user.hide_default_nav || false
      hideNavPermission.value = data.user.hide_nav_permission || false
      canCustomize.value = data.user.can_customize ?? null
      hoverEnabled.value = data.user.hover_enabled ?? true
      hoverDelay.value = data.user.hover_delay ?? 500
      canUseAI.value = data.user.can_use_ai ?? true
      linkReview.value = data.user.linkReview || {}
      categoryReview.value = data.user.categoryReview || {}
      isLoggedIn.value = true
      // Update session with latest fields (re-use existing token)
      saveSession(data.user, s.token)
      return data.user
    } catch {
      // Server unreachable — keep local session as fallback
      return s.username ? { username: s.username } : null
    }
  }

  async function logout() {
    const s = loadSession()
    if (s?.token) {
      try {
        await fetch(`${API_BASE}/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${s.token}` },
        })
      } catch {
        // swallow — still logout locally
      }
    }

    currentUser.value = ''
    userId.value = null
    isAdmin.value = false
    isSuperAdmin.value = false
    hideDefaultNav.value = false
    hideNavPermission.value = false
    canCustomize.value = null
    hoverEnabled.value = true
    hoverDelay.value = 500
    canUseAI.value = true
    linkReview.value = {}
    categoryReview.value = {}
    isLoggedIn.value = false
    clearSession()
    showModal.value = false
  }

  /**
   * Update user preferences (hide_default_nav, etc.)
   */
  async function updatePreferences(prefs) {
    const s = loadSession()
    if (!s?.token) return

    try {
      const res = await fetch(`${API_BASE}/me/preferences`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${s.token}`,
        },
        body: JSON.stringify(prefs),
      })
      let data = null
      try {
        data = await res.json()
      } catch {
        throw new Error(`服务器错误 (${res.status})，请确认API服务是否启动`)
      }
      if (!res.ok) throw new Error(data?.error || '保存失败')

      // Update local refs
      if (data.preferences) {
        hideDefaultNav.value = data.preferences.hide_default_nav || false
        hideNavPermission.value = data.preferences.hide_nav_permission || false
        canCustomize.value = data.preferences.can_customize ?? null
        hoverEnabled.value = data.preferences.hover_enabled ?? true
        hoverDelay.value = data.preferences.hover_delay ?? 500
      }

      // Update session
      const session = loadSession()
      if (session) {
        session.hide_default_nav = hideDefaultNav.value
        session.hide_nav_permission = hideNavPermission.value
        session.can_customize = canCustomize.value
        session.hover_enabled = hoverEnabled.value
        session.hover_delay = hoverDelay.value
        saveSession(session, session.token)
      }

      return data
    } catch (err) {
      console.error('[useAuth/updatePreferences]', err)
      throw err
    }
  }

  function getPendingCodeEmail() {
    return pendingCodeEmail.value
  }

  return {
    currentUser,
    isAdmin,
    isSuperAdmin,
    hideDefaultNav,
    hideNavPermission,
    canCustomize,
    hoverEnabled,
    hoverDelay,
    canUseAI,
    linkReview,
    categoryReview,
    isLoggedIn,
    needsSetup,
    checkInitStatus,
    currentUserId,
    showModal,
    loginTab,
    openLogin,
    closeLogin,
    login,
    register,
    resetPassword,
    sendVerificationCode,
    sendResetCode,
    verifySession,
    updatePreferences,
    logout,
    getPendingCodeEmail,
  }
}
