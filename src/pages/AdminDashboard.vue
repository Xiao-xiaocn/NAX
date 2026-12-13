<script setup>
import { ref, reactive, onMounted, computed, inject, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowLeft, Users, MousePointerClick, Globe, TrendingUp,
  Trash2, Shield, ShieldCheck, Crown, BarChart3, Calendar,
  Search, Loader2, AlertTriangle, Layout,
  Save, EyeOff, Globe2, Lock, Settings, Bot, Check,
  SlidersHorizontal, Palette,
  Mail, Server, UserPlus, UserX, UserCog, Send,
  GripVertical, ChevronUp, ChevronDown, RotateCcw,
  ChevronLeft, ChevronRight, X,
  Link2, Zap, ArrowUpRight, ArrowDownRight, Minus, Clock,
} from '@lucide/vue'
import NavEditorTab from '../components/admin/NavEditorTab.vue'
import LinkReviewTab from '../components/admin/LinkReviewTab.vue'
import CategoryReviewTab from '../components/admin/CategoryReviewTab.vue'
import AISettingsTab from '../components/admin/AISettingsTab.vue'
import FullBackupRestore from '../components/admin/FullBackupRestore.vue'
import SettingsSegmented from '../components/admin/SettingsSegmented.vue'
import ClickDetailModal from '../components/admin/ClickDetailModal.vue'
import IconRenderer from '../components/admin/IconRenderer.vue'
import HoverTip from '../components/HoverTip.vue'
import { useTheme } from '../composables/useTheme'

const router = useRouter()
const auth = inject('auth', null)
const { lightThemes, darkThemes } = useTheme()
const { confirm, alert } = inject('confirm', {})
const isSuperAdmin = computed(() => auth?.isSuperAdmin?.value ?? false)

const tabs = computed(() => {
  const all = [
    { id: 'overview', label: '概览', icon: BarChart3 },
    { id: 'nav', label: '导航编辑', icon: Layout },
    { id: 'review', label: '链接审核', icon: ShieldCheck },
    { id: 'category-review', label: '分类审核', icon: Shield },
    { id: 'users', label: '用户', icon: Users, superOnly: true },
    { id: 'clicks', label: '点击记录', icon: MousePointerClick },
    { id: 'ai', label: 'AI 设置', icon: Bot, superOnly: true },
    { id: 'settings', label: '站点设置', icon: Settings, superOnly: true },
  ]
  return isSuperAdmin.value ? all : all.filter(t => !t.superOnly)
})

// ── State ──────────────────────────────────────
const analytics = ref(null)
const users = ref([])
const clicks = ref([])
const recentClicks = ref([])
const analyticsUpdatedAt = ref(null)
const loading = ref(true)
const error = ref('')
const activeTab = ref(window.location.hash?.slice(1) || 'overview')

// Guard: regular admins cannot open super-admin-only tabs via the URL hash
watch([activeTab, isSuperAdmin], () => {
  const allowed = tabs.value.map(t => t.id)
  if (!allowed.includes(activeTab.value)) {
    activeTab.value = 'overview'
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }
}, { immediate: true })

const userSearch = ref('')
// ── Clicks pagination ──
const CLICKS_PAGE_SIZE = 12
const clickSearch = ref('')
const clicksPage = ref(1)
const clicksTotal = ref(0)
const clicksLoading = ref(false)
const showClickDetail = ref(false)
const clickDetailLink = ref(null)
const clicksPageCount = computed(() => Math.max(1, Math.ceil(clicksTotal.value / CLICKS_PAGE_SIZE)))
// ── Permission editing modal ──
const showPermsModal = ref(false)
const selectedPermUser = ref(null)
const originalIsAdmin = ref(false)
const perms = ref({
  max_categories: 20,
  max_links: 50,
  is_admin: false,
  can_customize: null,    // null = follow global, 1 = on, 0 = off
  hide_default_nav: true,
  can_use_ai: null,       // null = follow global, 1 = on, 0 = off
})
const permsSaving = ref(false)
const permsToast = ref('')
const permsToastType = ref('success')
const selectedPermUserObj = computed(() =>
  users.value.find(u => u.id === selectedPermUser.value)
)

// Tristate mapping: perms.can_customize (null|1|0) ↔ radio option ('global'|'allow'|'deny')
const canCustomizeOption = computed({
  get() {
    const v = perms.value.can_customize
    if (v === null || v === undefined) return 'global'
    return v ? 'allow' : 'deny'
  },
  set(val) {
    if (val === 'global') perms.value.can_customize = null
    else if (val === 'allow') perms.value.can_customize = 1
    else perms.value.can_customize = 0
  },
})

// Tristate mapping: perms.hide_default_nav (null|1|0) ↔ radio option ('global'|'allow'|'deny')
const hideDefaultNavOption = computed({
  get() {
    const v = perms.value.hide_default_nav
    if (v === null || v === undefined) return 'global'
    return v ? 'allow' : 'deny'
  },
  set(val) {
    if (val === 'global') perms.value.hide_default_nav = null
    else if (val === 'allow') perms.value.hide_default_nav = 1
    else perms.value.hide_default_nav = 0
  },
})

// Tristate mapping: perms.can_use_ai (null|1|0) ↔ radio option ('global'|'allow'|'deny')
const canUseAiOption = computed({
  get() {
    const v = perms.value.can_use_ai
    if (v === null || v === undefined) return 'global'
    return v ? 'allow' : 'deny'
  },
  set(val) {
    if (val === 'global') perms.value.can_use_ai = null
    else if (val === 'allow') perms.value.can_use_ai = 1
    else perms.value.can_use_ai = 0
  },
})
const showCreateUser = ref(false)
const newUser = reactive({ username: '', email: '', password: '', is_admin: false })
const creatingUser = ref(false)
const createUserToast = ref('')
const leaderboardVisibility = ref('public')
const registrationEnabled = ref(true)
const allowedEmailDomains = ref('')
const userCustomizationEnabled = ref(true)
const userHideDefaultNavEnabled = ref(true)
const userAiEnabled = ref(true)
const searchEnabled = ref(true)
const ENV_SITE_NAME = import.meta.env.VITE_SITE_NAME || '极客全栈导航站'
const ENV_SITE_TAGLINE = import.meta.env.VITE_SITE_TAGLINE || '开发者高效资源索引'
const siteName = ref('')
const siteTagline = ref('')
const siteIcon = ref('')
const defaultLightTheme = ref('apple')
const defaultDarkTheme = ref('midnight')
const faviconPriority = ref(['google', 'direct', 'favicon-im'])

const faviconDragIndex = ref(-1)

function moveFavicon(index, delta) {
  const target = index + delta
  if (target < 0 || target >= faviconPriority.value.length) return
  const next = [...faviconPriority.value]
  ;[next[index], next[target]] = [next[target], next[index]]
  faviconPriority.value = next
}

function dropFavicon(targetIndex) {
  const from = faviconDragIndex.value
  faviconDragIndex.value = -1
  if (from < 0 || from === targetIndex) return
  const next = [...faviconPriority.value]
  const [moved] = next.splice(from, 1)
  next.splice(targetIndex, 0, moved)
  faviconPriority.value = next
}

function resetFaviconPriority() {
  faviconPriority.value = ['google', 'direct', 'favicon-im']
}

const faviconSourceLabels = { google: 'Google API', direct: '源站 Direct', 'favicon-im': 'Favicon.im' }
const faviconSourceHints = {
  google: '响应最快，但国内网络可能无法访问',
  direct: '直接从目标站点抓取，结果最准确',
  'favicon-im': '第三方公共服务，国内访问稳定',
}

const leaderboardVisibilityOptions = [
  { value: 'public', label: '所有人', icon: Globe2 },
  { value: 'admin', label: '仅管理员', icon: Lock },
  { value: 'off', label: '关闭', icon: EyeOff },
]
const registrationOptions = [
  { value: true, label: '开启', icon: UserPlus },
  { value: false, label: '关闭', icon: UserX },
]
const allowOptions = [
  { value: true, label: '允许', icon: Check },
  { value: false, label: '禁止', icon: EyeOff },
]
const searchOptions = [
  { value: true, label: '第三方搜索', icon: Search },
  { value: false, label: '仅本地', icon: EyeOff },
]
const smtpHost = ref('')
const smtpPort = ref('')
const smtpSecure = ref(true)
const smtpUser = ref('')
const smtpPass = ref('')
const smtpPassConfigured = ref(false)
const smtpFrom = ref('')
const mailProvider = ref('smtp')
const resendApiKey = ref('')
const resendFrom = ref('')
const resendKeyConfigured = ref(false)
const smtpTestSending = ref(false)
const smtpTestResult = ref('')
const smtpTestOk = ref(false)
const savingSettings = ref(false)
const settingsToast = ref('')

// ── Computed ───────────────────────────────────

const overview = computed(() => analytics.value?.overview || {})
const linkStats = computed(() => analytics.value?.linkStats || [])
const countryDist = computed(() => analytics.value?.countryDistribution || [])
const dailyTimeline = computed(() => analytics.value?.dailyTimeline || [])
const hourlyTimeline = computed(() => analytics.value?.hourlyTimeline || [])

const filteredUsers = computed(() => {
  if (!userSearch.value) return users.value
  const q = userSearch.value.toLowerCase()
  return users.value.filter(
    (u) => u.username.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
  )
})

function authHeaders() {
  const token = localStorage.getItem('nax-session')
  if (!token) return {}
  try {
    const s = JSON.parse(token)
    return s?.token ? { Authorization: `Bearer ${s.token}` } : {}
  } catch {
    return {}
  }
}

// ── Methods ────────────────────────────────────

async function fetchAll() {
  loading.value = true
  error.value = ''
  try {
    const token = localStorage.getItem('nax-session')
    const headers = {}
    if (token) {
      try {
        const s = JSON.parse(token)
        if (s.token) headers.Authorization = `Bearer ${s.token}`
      } catch {}
    }

    const settingsPromise = isSuperAdmin.value
      ? fetch('/api/admin/settings', { headers })
      : Promise.resolve(null)

    const [aRes, uRes, sRes] = await Promise.all([
      fetch('/api/admin/analytics', { headers }),
      fetch('/api/admin/users', { headers }),
      settingsPromise,
    ])

    if (aRes.status === 401 || aRes.status === 403) {
      error.value = '需要管理员权限。请用管理员账户登录。'
      loading.value = false
      return
    }

    if (!aRes.ok) throw new Error('Failed to fetch analytics')
    if (!uRes.ok) throw new Error('Failed to fetch users')

    analytics.value = await aRes.json()
    analyticsUpdatedAt.value = new Date()
    const uData = await uRes.json()
    users.value = uData.users || []

    await Promise.all([fetchClicks(), fetchRecentClicks()])

    if (sRes && sRes.ok) {
      const sData = await sRes.json()
      const s = sData.settings || {}
      leaderboardVisibility.value = s.leaderboard_visibility || 'public'
      registrationEnabled.value = s.registration_enabled !== 'false'
      allowedEmailDomains.value = s.allowed_email_domains || ''
      userCustomizationEnabled.value = s.user_customization_enabled !== 'false'
      userHideDefaultNavEnabled.value = s.user_hide_default_nav_enabled !== 'false'
      userAiEnabled.value = s.user_ai_enabled !== 'false'
      searchEnabled.value = s.search_enabled !== 'false'
      siteName.value = s.site_name || ''
      siteTagline.value = s.site_tagline || ''
      siteIcon.value = s.site_icon || ''
      const legacyDefault = s.default_theme
      defaultLightTheme.value = s.default_light_theme ||
        (lightThemes.some(t => t.id === legacyDefault) ? legacyDefault : 'apple')
      defaultDarkTheme.value = s.default_dark_theme ||
        (darkThemes.some(t => t.id === legacyDefault) ? legacyDefault : 'midnight')
      if (s.favicon_priority) {
        try { faviconPriority.value = JSON.parse(s.favicon_priority) } catch {}
      }
      smtpHost.value = s.smtp_host || ''
      smtpPort.value = s.smtp_port || ''
      smtpSecure.value = s.smtp_secure === 'true'
      smtpUser.value = s.smtp_user || ''
      if (s.smtp_pass) {
        smtpPassConfigured.value = true
        smtpPass.value = ''
      } else {
        smtpPassConfigured.value = false
        smtpPass.value = ''
      }
      smtpFrom.value = s.smtp_from || ''
      mailProvider.value = s.mail_provider === 'resend' ? 'resend' : 'smtp'
      if (s.resend_api_key) {
        resendKeyConfigured.value = true
        resendApiKey.value = ''
      } else {
        resendKeyConfigured.value = false
        resendApiKey.value = ''
      }
      resendFrom.value = s.resend_from || ''
    }
  } catch (err) {
    error.value = err.message
    console.error('[AdminDashboard]', err)
  } finally {
    loading.value = false
  }
}

async function fetchClicks() {
  clicksLoading.value = true
  try {
    const params = new URLSearchParams({
      limit: String(CLICKS_PAGE_SIZE),
      offset: String((clicksPage.value - 1) * CLICKS_PAGE_SIZE),
    })
    const keyword = clickSearch.value.trim()
    if (keyword) params.set('q', keyword)

    const res = await fetch(`/api/admin/clicks?${params.toString()}`, { headers: authHeaders() })
    if (!res.ok) throw new Error('Failed to fetch clicks')
    const data = await res.json()
    clicks.value = data.clicks || []
    clicksTotal.value = data.total || 0

    // 当前页超出范围时回退到最后一页（例如搜索或数据变化后）
    if (clicks.value.length === 0 && clicksTotal.value > 0 && clicksPage.value > 1) {
      clicksPage.value = Math.max(1, Math.ceil(clicksTotal.value / CLICKS_PAGE_SIZE))
      return fetchClicks()
    }
  } catch (err) {
    console.error('[AdminDashboard] clicks', err)
  } finally {
    clicksLoading.value = false
  }
}

async function fetchRecentClicks() {
  try {
    const res = await fetch('/api/admin/clicks?limit=6&offset=0', { headers: authHeaders() })
    if (!res.ok) throw new Error('Failed to fetch recent clicks')
    const data = await res.json()
    recentClicks.value = data.clicks || []
  } catch (err) {
    console.error('[AdminDashboard] recent clicks', err)
  }
}

let clickSearchTimer = null
watch(clickSearch, () => {
  clearTimeout(clickSearchTimer)
  clickSearchTimer = setTimeout(() => {
    clicksPage.value = 1
    fetchClicks()
  }, 300)
})

function goClickPage(page) {
  const target = Math.min(Math.max(1, page), clicksPageCount.value)
  if (target === clicksPage.value) return
  clicksPage.value = target
  fetchClicks()
}

function openClickDetail(link) {
  clickDetailLink.value = link
  showClickDetail.value = true
}

async function saveAllSettings() {
  savingSettings.value = true
  settingsToast.value = ''
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(s?.token ? { Authorization: `Bearer ${s.token}` } : {}),
      },
      body: JSON.stringify({
        leaderboard_visibility: leaderboardVisibility.value,
        registration_enabled: registrationEnabled.value,
        allowed_email_domains: allowedEmailDomains.value,
        user_customization_enabled: userCustomizationEnabled.value,
        user_hide_default_nav_enabled: userHideDefaultNavEnabled.value,
        user_ai_enabled: userAiEnabled.value,
        search_enabled: searchEnabled.value,
        site_name: siteName.value,
        site_tagline: siteTagline.value,
        site_icon: siteIcon.value,
        default_light_theme: defaultLightTheme.value,
        default_dark_theme: defaultDarkTheme.value,
        favicon_priority: faviconPriority.value,
        smtp_host: smtpHost.value,
        smtp_port: smtpPort.value,
        smtp_secure: smtpSecure.value,
        smtp_user: smtpUser.value,
        smtp_pass: smtpPass.value.trim() || undefined,
        smtp_from: smtpFrom.value,
        mail_provider: mailProvider.value,
        resend_api_key: resendApiKey.value.trim() || undefined,
        resend_from: resendFrom.value,
      }),
    })
    if (!res.ok) throw new Error('保存失败')
    if (smtpPass.value.trim()) {
      smtpPassConfigured.value = true
      smtpPass.value = ''
    }
    if (resendApiKey.value.trim()) {
      resendKeyConfigured.value = true
      resendApiKey.value = ''
    }
    settingsToast.value = '设置已保存'
    window.location.reload()
  } catch (err) {
    settingsToast.value = '保存失败: ' + err.message
  } finally {
    savingSettings.value = false
  }
}

async function sendTestEmail() {
  smtpTestSending.value = true
  smtpTestResult.value = ''
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch('/api/admin/settings/test-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(s?.token ? { Authorization: `Bearer ${s.token}` } : {}),
      },
    })
    const data = await res.json()
    if (res.ok) {
      smtpTestResult.value = data.message
      smtpTestOk.value = true
    } else {
      smtpTestResult.value = data.error || '发送失败'
      smtpTestOk.value = false
    }
  } catch (err) {
    smtpTestResult.value = '请求失败: ' + err.message
    smtpTestOk.value = false
  } finally {
    smtpTestSending.value = false
  }
}

async function deleteUser(id, username) {
  const ok = await confirm(`确认删除用户 "${username}"？此操作不可撤销。`, { title: '删除用户', type: 'danger' })
  if (!ok) return
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch(`/api/admin/users/${id}`, {
      method: 'DELETE',
      headers: s?.token ? { Authorization: `Bearer ${s.token}` } : {},
    })
    if (!res.ok) {
      const data = await res.json()
      alert(data.error || '删除失败')
      return
    }
    users.value = users.value.filter((u) => u.id !== id)
  } catch (err) {
    alert('删除失败: ' + err.message)
  }
}

function resetNewUser() {
  newUser.username = ''
  newUser.email = ''
  newUser.password = ''
  newUser.is_admin = false
}

async function createUser() {
  creatingUser.value = true
  createUserToast.value = ''
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(s?.token ? { Authorization: `Bearer ${s.token}` } : {}),
      },
      body: JSON.stringify({
        username: newUser.username,
        email: newUser.email,
        password: newUser.password,
        is_admin: newUser.is_admin,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      createUserToast.value = data.error || '创建失败'
      return
    }
    createUserToast.value = `用户 "${data.user.username}" 创建成功`
    resetNewUser()
    showCreateUser.value = false
    await fetchAll()
  } catch (err) {
    createUserToast.value = '创建失败: ' + err.message
  } finally {
    creatingUser.value = false
  }
}

async function openPermsModal(userId, event) {
  if (event) event.stopPropagation()
  selectedPermUser.value = userId
  const user = users.value.find(u => u.id === userId)
  originalIsAdmin.value = !!user?.is_admin
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch(`/api/admin/users/${userId}/permissions`, {
      headers: s?.token ? { Authorization: `Bearer ${s.token}` } : {},
    })
    const data = await res.json()
    if (res.ok && data.user) {
      perms.value = {
        max_categories: data.user.max_categories || 20,
        max_links: data.user.max_links || 50,
        is_admin: !!data.user.is_admin,
        can_customize: data.user.can_customize,    // preserve null (follow global), 0, or 1
        hide_default_nav: data.user.hide_default_nav,      // preserve null (follow global), 0, or 1
        // 0=deny, 1=allow, 2/null=follow global → normalize to null|1|0
        can_use_ai: (Number(data.user.can_use_ai) === 0 || Number(data.user.can_use_ai) === 1)
          ? Number(data.user.can_use_ai)
          : null,
      }
    }
    showPermsModal.value = true
  } catch (err) {
    console.error('[AdminDashboard] fetch perms', err)
  }
}

function closePermsModal() {
  showPermsModal.value = false
  selectedPermUser.value = null
}

async function savePerms() {
  if (!selectedPermUser.value) return
  permsSaving.value = true
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const headers = {
      'Content-Type': 'application/json',
      ...(s?.token ? { Authorization: `Bearer ${s.token}` } : {}),
    }
    const userId = selectedPermUser.value

    // Handle admin promotion/demotion if changed
    if (perms.value.is_admin !== originalIsAdmin.value && !selectedPermUserObj.value?.is_super_admin) {
      const url = perms.value.is_admin
        ? `/api/admin/users/${userId}/promote`
        : `/api/admin/users/${userId}/demote`
      const promoRes = await fetch(url, { method: 'POST', headers })
      if (!promoRes.ok) {
        const d = await promoRes.json()
        throw new Error(d.error || '管理员操作失败')
      }
    }

    // Save permissions
    const body = {
      max_categories: perms.value.max_categories,
      max_links: perms.value.max_links,
      can_customize: perms.value.can_customize,
      hide_default_nav: perms.value.hide_default_nav,
      can_use_ai: perms.value.can_use_ai,
    }
    const res = await fetch(`/api/admin/users/${userId}/permissions`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error)
    permsToast.value = '权限已保存'
    permsToastType.value = 'success'
    setTimeout(() => { permsToast.value = '' }, 3000)
    closePermsModal()
    await fetchAll()
  } catch (err) {
    permsToast.value = err.message
    permsToastType.value = 'error'
    setTimeout(() => { permsToast.value = '' }, 3000)
  } finally {
    permsSaving.value = false
  }
}

function goHome() {
  router.push('/')
}

function formatDate(d) {
  if (!d) return ''
  return new Date(d).toLocaleString('zh-CN', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

// 网址去掉协议与末尾斜杠，便于在表格中阅读
function prettyUrl(url) {
  if (!url) return ''
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
}

// 用户代理提炼为「浏览器 · 系统」，完整 UA 通过悬停查看
function parseUserAgent(ua) {
  if (!ua) return ''
  let os = ''
  if (/Windows NT/i.test(ua)) os = 'Windows'
  else if (/iPhone/i.test(ua)) os = 'iPhone'
  else if (/iPad/i.test(ua)) os = 'iPad'
  else if (/Android/i.test(ua)) os = 'Android'
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS'
  else if (/Linux/i.test(ua)) os = 'Linux'

  let browser = ''
  if (/Edg\//i.test(ua)) browser = 'Edge'
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera'
  else if (/Firefox\//i.test(ua)) browser = 'Firefox'
  else if (/Chrome\//i.test(ua)) browser = 'Chrome'
  else if (/Safari\//i.test(ua)) browser = 'Safari'
  else if (/bot|spider|crawl|curl|python|wget/i.test(ua)) browser = 'Bot'

  return [browser, os].filter(Boolean).join(' · ')
}

function formatDateAxis(d) {
  if (!d) return ''
  const dt = new Date(d)
  return `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getDate()).padStart(2, '0')}`
}

function formatDateTooltip(d) {
  if (!d) return ''
  const dt = new Date(d)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

const maxLinkCount = computed(() => {
  if (linkStats.value.length === 0) return 1
  return linkStats.value[0]?.count || 1
})

const maxCountryCount = computed(() => {
  if (countryDist.value.length === 0) return 1
  return countryDist.value[0]?.count || 1
})

// ── Overview: 数据卡片 / 环比 / 相对时间 ─────────────
const analyticsUpdatedText = computed(() => {
  if (!analyticsUpdatedAt.value) return ''
  return analyticsUpdatedAt.value.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
})

function buildDelta(current, previous) {
  const cur = Number(current) || 0
  const prev = Number(previous) || 0
  if (cur === prev) {
    return { text: '持平', icon: Minus, color: 'var(--text-muted)', bg: 'var(--admin-chrome)' }
  }
  if (prev === 0) {
    return { text: `+${cur}`, icon: ArrowUpRight, color: 'var(--positive)', bg: 'var(--positive-soft)' }
  }
  const pct = Math.round(((cur - prev) / prev) * 100)
  if (pct === 0) {
    return { text: '持平', icon: Minus, color: 'var(--text-muted)', bg: 'var(--admin-chrome)' }
  }
  return {
    text: `${pct > 0 ? '+' : ''}${pct}%`,
    icon: pct > 0 ? ArrowUpRight : ArrowDownRight,
    color: pct > 0 ? 'var(--positive)' : 'var(--negative)',
    bg: pct > 0 ? 'var(--positive-soft)' : 'var(--negative-soft)',
  }
}

const statCards = computed(() => {
  const ov = overview.value
  return [
    { key: 'total', label: '总点击', icon: MousePointerClick, value: ov.totalClicks || 0, caption: '全部历史' },
    { key: 'today', label: '今日点击', icon: TrendingUp, value: ov.todayClicks || 0, delta: buildDelta(ov.todayClicks, ov.yesterdayClicks), caption: '较昨日' },
    { key: 'week', label: '近 7 天点击', icon: Calendar, value: ov.weekClicks || 0, delta: buildDelta(ov.weekClicks, ov.prevWeekClicks), caption: '较前 7 天' },
    { key: 'ips', label: '今日独立 IP', icon: Globe, value: ov.uniqueIPsToday || 0, delta: buildDelta(ov.uniqueIPsToday, ov.yesterdayUniqueIPs), caption: '较昨日' },
    { key: 'users', label: '用户数', icon: Users, value: ov.totalUsers || 0, caption: '注册用户' },
  ]
})

function sharePercent(count) {
  const total = Number(overview.value.totalClicks) || 0
  if (!total) return 0
  return Math.round((Number(count) / total) * 100)
}

function formatRelative(value) {
  if (!value) return ''
  const time = new Date(value).getTime()
  if (Number.isNaN(time)) return ''
  const diff = Date.now() - time
  const minute = 60_000
  const hour = 3_600_000
  const day = 86_400_000
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`
  if (diff < 2 * day) return '昨天'
  if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return formatDate(value)
}

// ── 7-day trend chart (柱状图，按天展示更直观) ──
const CHART_W = 700
const CHART_H = 220
const CHART_PAD_TOP = 10
const CHART_PAD_BOTTOM = 8
const chartHoverIndex = ref(-1)

const chartValues = computed(() => dailyTimeline.value.map(d => d.count))
const chartTotal = computed(() => chartValues.value.reduce((sum, v) => sum + v, 0))
const chartMaxCount = computed(() => (chartValues.value.length ? Math.max(...chartValues.value) : 0))

// Pick a readable integer step so we always have 3 gridlines + baseline
const chartStep = computed(() => {
  const max = chartMaxCount.value
  if (max <= 3) return 1
  const raw = Math.ceil(max / 3)
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / magnitude
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10
  return nice * magnitude
})
const chartYMax = computed(() => chartStep.value * 3)
const chartTicks = computed(() => [3, 2, 1, 0].map(k => k * chartStep.value))

const chartBars = computed(() => {
  const values = chartValues.value
  const n = values.length
  if (!n) return []
  const yMax = chartYMax.value || 1
  const plotH = CHART_H - CHART_PAD_TOP - CHART_PAD_BOTTOM
  const slot = CHART_W / n
  const barW = Math.min(44, slot * 0.5)
  return values.map((count, i) => {
    const height = Math.max((count / yMax) * plotH, 3)
    const x = i * slot + (slot - barW) / 2
    const y = CHART_H - CHART_PAD_BOTTOM - height
    return {
      i, count, x, y, w: barW, h: height,
      xPct: ((i + 0.5) / n) * 100,
      yPct: (y / CHART_H) * 100,
      today: i === n - 1,
    }
  })
})

const chartHoveredDay = computed(() =>
  chartHoverIndex.value >= 0 ? dailyTimeline.value[chartHoverIndex.value] || null : null,
)
const chartHoveredBar = computed(() =>
  chartHoverIndex.value >= 0 ? chartBars.value[chartHoverIndex.value] || null : null,
)

const chartTooltipStyle = computed(() => {
  const bar = chartHoveredBar.value
  if (!bar) return {}
  const left = Math.min(86, Math.max(14, bar.xPct))
  const top = Math.max(24, bar.yPct - 3)
  return {
    left: `${left}%`,
    top: `${top}%`,
    transform: 'translate(-50%, -100%)',
  }
})

watch(dailyTimeline, () => {
  chartHoverIndex.value = -1
})

// Persist active tab in URL hash so page refresh (Vite HMR) restores position
watch(activeTab, (tab) => {
  history.replaceState(null, null, `#${tab}`)
  nextTick(() => {
    document.getElementById('admin-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
})

onMounted(() => {
  fetchAll()
  // If a hash was restored, scroll to tabs after data loads
  if (window.location.hash) {
    nextTick(() => {
      document.getElementById('admin-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }
})
</script>

<template>
  <div class="space-y-6 pb-12">
    <!-- ═══ Loading State ═══ -->
    <div v-if="loading" class="flex items-center justify-center py-20 gap-3">
      <Loader2 :size="20" :stroke-width="1.5" class="animate-spin" :color="'var(--text-muted)'" />
      <span class="text-sm" :style="{ color: 'var(--text-muted)' }">加载管理面板...</span>
    </div>

    <!-- ═══ Error State ═══ -->
    <div v-else-if="error" class="flex flex-col items-center justify-center py-20 gap-4">
      <div class="p-4 rounded-full" :style="{ backgroundColor: 'var(--admin-chrome)' }">
        <AlertTriangle :size="28" :stroke-width="1.5" :color="'var(--text-muted)'" />
      </div>
      <p class="text-sm font-semibold" :style="{ color: 'var(--text-secondary)' }">{{ error }}</p>
      <button
        @click="goHome"
        class="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
        :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
      >
        返回首页
      </button>
    </div>

    <!-- ═══ Dashboard Content ═══ -->
    <template v-else>
      <!-- ── Top Bar ── -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <button
            @click="goHome"
            class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
            :style="{ color: 'var(--text-muted)' }"
            aria-label="返回首页"
          >
            <ArrowLeft :size="18" :stroke-width="2" />
          </button>
          <div class="flex items-center gap-2">
            <Shield :size="18" :stroke-width="1.5" :color="'var(--accent)'" />
            <h1 class="text-lg font-black tracking-tight" :style="{ color: 'var(--text-primary)' }">
              管理面板
            </h1>
          </div>
        </div>
      </div>

      <!-- ── Tab Navigation ── -->
      <div
        id="admin-tabs"
        class="flex items-center gap-1 p-1 rounded-xl overflow-x-auto flex-nowrap max-w-full no-scrollbar -mx-2 px-2"
        :style="{ backgroundColor: 'var(--admin-chrome)', WebkitOverflowScrolling: 'touch' }"
      >
        <button
          v-for="tab in tabs"
          :key="tab.id"
          @click="activeTab = tab.id"
          class="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all duration-200 cursor-pointer whitespace-nowrap flex-shrink-0"
          :style="{
            backgroundColor: activeTab === tab.id ? 'var(--bg-card)' : 'transparent',
            color: activeTab === tab.id ? 'var(--text-primary)' : 'var(--text-muted)',
            boxShadow: activeTab === tab.id ? 'var(--shadow-card)' : 'none',
          }"
        >
          <component :is="tab.icon" :size="13" :stroke-width="1.5" />
          {{ tab.label }}
        </button>
      </div>

      <!-- ═══════════ OVERVIEW TAB ═══════════ -->
      <template v-if="activeTab === 'overview'">
      <section>
        <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div class="flex items-center gap-2">
            <BarChart3 :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
            <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
              数据概览
            </h2>
          </div>
          <span v-if="analyticsUpdatedText" class="text-[10px] font-medium tabular-nums" :style="{ color: 'var(--text-muted)' }">
            更新于 {{ analyticsUpdatedText }}
          </span>
        </div>

        <!-- Stats Cards -->
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div
            v-for="card in statCards"
            :key="card.key"
            class="p-4 rounded-[var(--radius-lg)] border transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)]"
            :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }"
          >
            <div class="flex items-start justify-between gap-2">
              <span class="text-[10px] font-bold uppercase tracking-[0.08em] leading-4" :style="{ color: 'var(--text-muted)' }">
                {{ card.label }}
              </span>
              <span class="w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0"
                :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }">
                <component :is="card.icon" :size="13" :stroke-width="1.8" />
              </span>
            </div>
            <p class="mt-2 text-[26px] leading-none font-black tabular-nums tracking-tight" :style="{ color: 'var(--text-primary)' }">
              {{ card.value.toLocaleString() }}
            </p>
            <div class="mt-2.5 flex items-center gap-1.5 min-h-[16px]">
              <span v-if="card.delta" class="inline-flex items-center gap-0.5 px-1.5 py-[2px] rounded-full text-[10px] font-bold leading-none"
                :style="{ backgroundColor: card.delta.bg, color: card.delta.color }">
                <component :is="card.delta.icon" :size="9" :stroke-width="3" />
                {{ card.delta.text }}
              </span>
              <span class="text-[10px] font-medium" :style="{ color: 'var(--text-muted)' }">{{ card.caption }}</span>
            </div>
          </div>
        </div>

        <!-- Dashboard Grid -->
        <div class="grid grid-cols-1 lg:grid-cols-5 gap-5 mt-5">
          <!-- 7-day trend -->
          <div class="lg:col-span-3 p-5 rounded-[var(--radius-lg)] border space-y-4"
            :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
            <div class="flex items-end justify-between gap-3">
              <h3 class="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
                <TrendingUp :size="12" :stroke-width="2" :color="'var(--text-muted)'" />
                点击趋势
                <span class="ml-1 text-sm font-mono font-black tabular-nums" :style="{ color: 'var(--text-primary)' }">{{ chartTotal.toLocaleString() }}</span>
              </h3>
              <span class="text-[10px] font-semibold" :style="{ color: 'var(--text-muted)' }">近 7 天 · 峰值 {{ chartMaxCount }}</span>
            </div>
            <div v-if="dailyTimeline.length === 0" class="text-xs py-12 text-center" :style="{ color: 'var(--text-muted)' }">暂无数据</div>
            <div v-else>
              <div class="flex gap-3">
                <!-- Y-axis labels -->
                <div class="flex flex-col justify-between h-48 py-0.5 shrink-0">
                  <span
                    v-for="tick in chartTicks"
                    :key="'tick' + tick"
                    class="text-[10px] font-mono tabular-nums leading-none text-right w-7"
                    :style="{ color: 'var(--text-muted)' }"
                  >{{ tick }}</span>
                </div>

                <!-- Plot area -->
                <div class="relative flex-1 h-48" @mouseleave="chartHoverIndex = -1">
                  <svg
                    class="absolute inset-0 w-full h-full"
                    :viewBox="`0 0 ${CHART_W} ${CHART_H}`"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <line
                      v-for="tick in chartTicks"
                      :key="'grid' + tick"
                      x1="0"
                      :x2="CHART_W"
                      :y1="CHART_PAD_TOP + (1 - tick / chartYMax) * (CHART_H - CHART_PAD_TOP - CHART_PAD_BOTTOM)"
                      :y2="CHART_PAD_TOP + (1 - tick / chartYMax) * (CHART_H - CHART_PAD_TOP - CHART_PAD_BOTTOM)"
                      stroke="var(--divider-color)"
                      stroke-width="1"
                      stroke-dasharray="4 6"
                      vector-effect="non-scaling-stroke"
                    />
                    <rect
                      v-for="bar in chartBars"
                      :key="'bar' + bar.i"
                      :x="bar.x"
                      :y="bar.y"
                      :width="bar.w"
                      :height="bar.h"
                      rx="5"
                      fill="var(--accent)"
                      :fill-opacity="chartHoverIndex === bar.i ? 1 : bar.today ? 0.85 : bar.count === 0 ? 0.12 : 0.32"
                    />
                  </svg>

                  <!-- Hover hit areas -->
                  <div class="absolute inset-0 flex">
                    <div
                      v-for="(day, i) in dailyTimeline"
                      :key="'hit' + i"
                      class="h-full flex-1 cursor-pointer"
                      @mouseenter="chartHoverIndex = i"
                      @mousemove="chartHoverIndex = i"
                    ></div>
                  </div>

                  <!-- Tooltip -->
                  <div
                    v-if="chartHoveredDay"
                    class="pointer-events-none absolute z-20 min-w-[150px] rounded-2xl px-3.5 py-2.5"
                    :style="{
                      ...chartTooltipStyle,
                      backgroundColor: 'rgba(18, 18, 20, 0.96)',
                      color: '#FFFFFF',
                      boxShadow: '0 12px 30px rgba(0, 0, 0, 0.35)',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                    }"
                  >
                    <p class="text-[11px] font-bold tracking-wide">{{ formatDateTooltip(chartHoveredDay.date) }}</p>
                    <div class="flex items-center justify-between gap-6 mt-1.5">
                      <span class="text-[10px]" style="color: rgba(255, 255, 255, 0.55)">点击次数</span>
                      <span class="text-sm font-mono font-black tabular-nums">{{ chartHoveredDay.count.toLocaleString() }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- X-axis labels -->
              <div class="flex gap-3 mt-2">
                <div class="w-7 shrink-0"></div>
                <div class="flex-1 relative h-[18px]">
                  <span
                    v-for="(day, i) in dailyTimeline"
                    :key="'date' + i"
                    class="absolute top-0 text-[10px] font-mono tabular-nums whitespace-nowrap px-1 py-0.5 rounded transition-colors"
                    :style="{
                      left: ((i + 0.5) / dailyTimeline.length) * 100 + '%',
                      transform: 'translateX(-50%)',
                      color: (chartHoverIndex === i || (chartHoverIndex < 0 && i === dailyTimeline.length - 1)) ? 'var(--accent)' : 'var(--text-muted)',
                      backgroundColor: (chartHoverIndex === i || (chartHoverIndex < 0 && i === dailyTimeline.length - 1)) ? 'var(--accent-soft)' : 'transparent',
                      fontWeight: 700,
                    }"
                  >{{ formatDateAxis(day.date) }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Link ranking -->
          <div class="lg:col-span-2 p-5 rounded-[var(--radius-lg)] border"
            :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
            <div class="flex items-center justify-between gap-2 mb-3">
              <h3 class="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
                <Link2 :size="12" :stroke-width="2" :color="'var(--text-muted)'" />
                链接点击排行
              </h3>
              <button
                v-if="linkStats.length > 0"
                @click="activeTab = 'clicks'"
                class="flex items-center gap-0.5 text-[10px] font-bold cursor-pointer transition-opacity duration-150 hover:opacity-70"
                :style="{ color: 'var(--accent)' }"
              >
                全部记录
                <ChevronRight :size="11" :stroke-width="2.5" />
              </button>
            </div>
            <div v-if="linkStats.length === 0" class="text-xs py-12 text-center" :style="{ color: 'var(--text-muted)' }">暂无点击数据</div>
            <div v-else class="space-y-0.5">
              <HoverTip v-for="(item, i) in linkStats.slice(0, 6)" :key="item.link_id" :max-width="340">
                <template #content>
                  <span class="tip-url">{{ item.link_url || '链接已删除' }}</span>
                  <span class="tip-meta">ID: {{ item.link_id }} · 点击查看点击记录</span>
                </template>
                <button
                  type="button"
                  @click="openClickDetail({ id: item.link_id, title: item.link_title || item.link_id, url: item.link_url || '' })"
                  class="flex items-center gap-2.5 w-full text-left px-1.5 -mx-1.5 py-1.5 rounded-lg cursor-pointer transition-colors duration-150 hover:bg-[var(--admin-hover)] group"
                >
                  <span class="w-4 text-right text-[10px] font-mono font-bold tabular-nums shrink-0" :style="{ color: i < 3 ? 'var(--accent)' : 'var(--text-muted)' }">{{ i + 1 }}</span>
                  <span class="min-w-0 flex-1">
                    <span class="block text-xs font-semibold truncate group-hover:underline" :style="{ color: 'var(--text-primary)' }">{{ item.link_title || item.link_id }}</span>
                    <span class="block text-[10px] font-mono truncate" :style="{ color: 'var(--text-muted)' }">{{ item.link_id }}</span>
                  </span>
                  <div class="w-16 sm:w-20 h-1.5 rounded-full overflow-hidden shrink-0" :style="{ backgroundColor: 'var(--admin-track)' }">
                    <div class="h-full rounded-full transition-all duration-500"
                      :style="{ width: Math.round((item.count / maxLinkCount) * 100) + '%', backgroundColor: i < 3 ? 'var(--accent)' : 'var(--text-muted)', opacity: i < 3 ? 0.95 : 0.5 }"></div>
                  </div>
                  <span class="w-[70px] text-right shrink-0 text-[10px] font-mono tabular-nums" :style="{ color: 'var(--text-muted)' }">
                    <b :style="{ color: 'var(--text-primary)' }">{{ item.count }}</b> · {{ sharePercent(item.count) }}%
                  </span>
                </button>
              </HoverTip>
            </div>
          </div>

          <!-- Country distribution -->
          <div class="lg:col-span-2 p-5 rounded-[var(--radius-lg)] border"
            :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
            <div class="flex items-center justify-between gap-2 mb-3">
              <h3 class="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
                <Globe :size="12" :stroke-width="2" :color="'var(--text-muted)'" />
                访问地区
              </h3>
              <span class="text-[10px] font-semibold" :style="{ color: 'var(--text-muted)' }">共 {{ countryDist.length }} 个地区</span>
            </div>
            <div v-if="countryDist.length === 0" class="text-xs py-12 text-center" :style="{ color: 'var(--text-muted)' }">暂无地区数据</div>
            <div v-else class="space-y-2">
              <div v-for="(item, i) in countryDist.slice(0, 7)" :key="item.country" class="flex items-center gap-2.5">
                <HoverTip class="w-24 shrink-0" :content="item.country" :max-width="260">
                  <span class="block text-[11px] font-medium truncate" :style="{ color: 'var(--text-primary)' }">{{ item.country }}</span>
                </HoverTip>
                <div class="flex-1 h-1.5 rounded-full overflow-hidden" :style="{ backgroundColor: 'var(--admin-track)' }">
                  <div class="h-full rounded-full transition-all duration-500"
                    :style="{ width: Math.round((item.count / maxCountryCount) * 100) + '%', backgroundColor: 'var(--accent)', opacity: Math.max(0.35, 1 - i * 0.12) }"></div>
                </div>
                <span class="w-[70px] text-right shrink-0 text-[10px] font-mono tabular-nums" :style="{ color: 'var(--text-muted)' }">
                  <b :style="{ color: 'var(--text-primary)' }">{{ item.count }}</b> · {{ sharePercent(item.count) }}%
                </span>
              </div>
            </div>
          </div>

          <!-- Recent clicks -->
          <div class="lg:col-span-3 p-5 rounded-[var(--radius-lg)] border"
            :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
            <div class="flex items-center justify-between gap-2 mb-3">
              <h3 class="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
                <Clock :size="12" :stroke-width="2" :color="'var(--text-muted)'" />
                最近点击
              </h3>
              <button
                @click="activeTab = 'clicks'"
                class="flex items-center gap-0.5 text-[10px] font-bold cursor-pointer transition-opacity duration-150 hover:opacity-70"
                :style="{ color: 'var(--accent)' }"
              >
                查看全部
                <ChevronRight :size="11" :stroke-width="2.5" />
              </button>
            </div>
            <div v-if="recentClicks.length === 0" class="text-xs py-12 text-center" :style="{ color: 'var(--text-muted)' }">暂无点击记录</div>
            <div v-else class="space-y-0.5">
              <button
                v-for="c in recentClicks"
                :key="c.id"
                type="button"
                @click="openClickDetail({ id: c.link_id, title: c.link_title || c.link_id, url: c.link_url || '' })"
                class="flex items-center gap-3 w-full text-left px-1.5 -mx-1.5 py-1.5 rounded-lg cursor-pointer transition-colors duration-150 hover:bg-[var(--admin-hover)] group"
              >
                <span class="w-7 h-7 rounded-[9px] border flex items-center justify-center shrink-0 overflow-hidden"
                  :style="{ backgroundColor: 'var(--admin-chrome)', borderColor: 'var(--border-card)', color: 'var(--text-muted)' }">
                  <IconRenderer :url="c.link_url" :size="14" icon="Globe" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-xs font-semibold truncate group-hover:underline" :style="{ color: 'var(--text-primary)' }">
                    {{ c.link_title || c.link_id }}
                  </span>
                  <span class="block text-[10px] font-mono truncate" :style="{ color: 'var(--text-muted)' }">
                    {{ prettyUrl(c.link_url) || c.link_id }}
                  </span>
                </span>
                <span class="shrink-0 text-[10px] font-medium truncate max-w-[110px]" :style="{ color: 'var(--text-muted)' }">
                  {{ c.country || '未知地区' }}
                </span>
                <span class="shrink-0 text-[10px] font-mono tabular-nums w-14 text-right" :style="{ color: 'var(--text-muted)' }">
                  {{ formatRelative(c.created_at) }}
                </span>
              </button>
            </div>
          </div>
        </div>

      </section>
      </template>

      <!-- ═══════════ NAV EDITOR TAB ═══════════ -->
      <template v-if="activeTab === 'nav'">
      <section>
        <div class="flex items-center gap-2 mb-4 mt-8">
          <Layout :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            导航编辑
          </h2>
        </div>
        <NavEditorTab />
      </section>

      </template>

      <!-- ═══════════ USERS TAB ═══════════ -->
      <template v-if="isSuperAdmin && activeTab === 'users'">
      <section class="mt-8">
        <div class="flex items-center gap-2 mb-4">
          <Users :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            用户管理
          </h2>
        </div>

        <div class="flex items-center gap-3 mb-3 flex-wrap">
          <div class="flex items-center gap-2 px-3 py-2 rounded-lg border"
            :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)' }">
            <Search :size="13" :stroke-width="1.5" :color="'var(--text-muted)'" />
            <input v-model="userSearch" type="text" placeholder="搜索用户名或邮箱..."
              class="flex-1 bg-transparent outline-none text-xs"
              :style="{ color: 'var(--text-primary)' }" />
          </div>
          <button
            v-if="isSuperAdmin"
            @click="showCreateUser = !showCreateUser"
            class="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200"
            :style="{
              backgroundColor: showCreateUser ? 'var(--accent-soft)' : 'var(--btn-secondary-bg)',
              color: showCreateUser ? 'var(--accent)' : 'var(--btn-secondary-text)',
            }"
          >
            <UserPlus :size="12" :stroke-width="2" />
            创建用户
          </button>
        </div>

        <!-- Create user form -->
        <div
          v-if="showCreateUser"
          class="p-5 rounded-[var(--radius-lg)] border space-y-4 mb-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }"
        >
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">新建用户</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">用户名</label>
              <input v-model="newUser.username" type="text" placeholder="2-50位字符" :disabled="creatingUser"
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
            </div>
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">邮箱</label>
              <input v-model="newUser.email" type="email" placeholder="user@example.com" :disabled="creatingUser"
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
            </div>
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">密码</label>
              <input v-model="newUser.password" type="password" placeholder="至少6位密码" :disabled="creatingUser"
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
            </div>
            <div class="flex items-end pb-2">
              <label class="flex items-center gap-2 cursor-pointer">
                <input v-model="newUser.is_admin" type="checkbox" class="checkbox-accent" :disabled="creatingUser" />
                <span class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">设为管理员</span>
              </label>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <button @click="createUser" :disabled="creatingUser"
              class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
              :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }">
              <Loader2 v-if="creatingUser" :size="12" :stroke-width="2" class="animate-spin" />
              <UserPlus v-else :size="12" :stroke-width="2" />
              {{ creatingUser ? '创建中...' : '创建用户' }}
            </button>
            <button @click="showCreateUser = false; resetNewUser()" :disabled="creatingUser"
              class="px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 disabled:opacity-50"
              :style="{ backgroundColor: 'transparent', color: 'var(--text-muted)' }">
              取消
            </button>
            <span v-if="createUserToast" class="text-[11px] font-semibold ml-2" :style="{ color: createUserToast.includes('失败') ? '#EF4444' : '#22C55E' }">{{ createUserToast }}</span>
          </div>
        </div>

        <div class="overflow-x-auto rounded-[var(--radius-lg)] border" :style="{ borderColor: 'var(--border-card)' }">
          <table class="w-full text-left text-xs">
            <thead :style="{ backgroundColor: 'var(--admin-chrome)' }">
              <tr>
                <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">ID</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">用户名</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider hidden sm:table-cell" :style="{ color: 'var(--text-muted)' }">邮箱</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider hidden md:table-cell" :style="{ color: 'var(--text-muted)' }">角色</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider hidden md:table-cell" :style="{ color: 'var(--text-muted)' }">注册时间</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider text-right" :style="{ color: 'var(--text-muted)' }">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="user in filteredUsers" :key="user.id" class="border-t transition-colors duration-150" :style="{ borderColor: 'var(--border-card)' }">
                <td class="px-4 py-3 font-mono tabular-nums" :style="{ color: 'var(--text-muted)' }">{{ user.id }}</td>
                <td class="px-4 py-3 font-semibold" :style="{ color: 'var(--text-primary)' }">{{ user.username }}</td>
                <td class="px-4 py-3 hidden sm:table-cell" :style="{ color: 'var(--text-secondary)' }">{{ user.email }}</td>
                <td class="px-4 py-3 hidden md:table-cell">
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold"
                    :style="{
                      backgroundColor: user.is_super_admin ? 'rgba(234,179,8,0.12)' : user.is_admin ? 'var(--accent-soft)' : 'var(--bg-badge)',
                      color: user.is_super_admin ? '#EAB308' : user.is_admin ? 'var(--accent)' : 'var(--text-muted)',
                    }">
                    <Crown v-if="user.is_admin" :size="10" :stroke-width="2" />
                    {{ user.is_super_admin ? '超级管理员' : user.is_admin ? '管理员' : '用户' }}
                  </span>
                </td>
                <td class="px-4 py-3 hidden md:table-cell" :style="{ color: 'var(--text-muted)' }">{{ formatDate(user.created_at) }}</td>
                <td class="px-4 py-3 text-right">
                  <div class="flex items-center justify-end gap-1">
                    <template v-if="isSuperAdmin">
                      <button @click="openPermsModal(user.id, $event)"
                        class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
                        :style="{ color: 'var(--accent)' }" :title="`编辑 ${user.username} 的权限`">
                        <UserCog :size="14" :stroke-width="1.5" />
                      </button>
                      <button @click="deleteUser(user.id, user.username)"
                        class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
                        :style="{ color: '#EF4444' }" :title="`删除 ${user.username}`">
                        <Trash2 :size="14" :stroke-width="1.5" />
                      </button>
                    </template>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="filteredUsers.length === 0" class="px-4 py-8 text-center text-xs" :style="{ color: 'var(--text-muted)' }">
            {{ userSearch ? '无匹配用户' : '暂无用户' }}
          </div>
        </div>

      </section>
      </template>

      <!-- ═══════════ LINK REVIEW TAB ═══════════ -->
      <template v-if="activeTab === 'review'">
      <section>
        <div class="flex items-center gap-2 mb-4 mt-8">
          <ShieldCheck :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            链接审核
          </h2>
        </div>
        <LinkReviewTab />
      </section>
      </template>

      <!-- ═══════════ CATEGORY REVIEW TAB ═══════════ -->
      <template v-if="activeTab === 'category-review'">
      <section>
        <div class="flex items-center gap-2 mb-4 mt-8">
          <Shield :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            分类审核
          </h2>
        </div>
        <CategoryReviewTab />
      </section>
      </template>

      <!-- ═══════════ CLICKS TAB ═══════════ -->
      <template v-if="activeTab === 'clicks'">
      <section class="mt-8">
        <div class="flex items-center gap-2 mb-4">
          <MousePointerClick :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            点击记录
          </h2>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div class="search-field flex items-center gap-2 px-3.5 h-9 rounded-full border w-full max-w-xs transition-all duration-200"
            :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)' }">
            <Search :size="13" :stroke-width="1.8" :color="'var(--text-muted)'" class="shrink-0" />
            <input v-model="clickSearch" type="text" placeholder="搜索名称、ID 或网址"
              class="flex-1 min-w-0 bg-transparent outline-none text-xs"
              :style="{ color: 'var(--text-primary)' }" />
            <Loader2 v-if="clicksLoading" :size="12" :stroke-width="2" class="animate-spin shrink-0" :color="'var(--text-muted)'" />
            <button v-else-if="clickSearch" @click="clickSearch = ''"
              class="w-4 h-4 flex items-center justify-center rounded-full shrink-0 cursor-pointer transition-colors duration-150 hover:bg-[var(--admin-hover)]"
              :style="{ color: 'var(--text-muted)' }" aria-label="清空搜索">
              <X :size="12" :stroke-width="2.2" />
            </button>
          </div>
        </div>

        <div class="rounded-[var(--radius-lg)] border overflow-hidden"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead>
                <tr :style="{ backgroundColor: 'var(--admin-chrome)' }">
                  <th class="px-4 py-2.5 w-12 text-[10px] font-bold uppercase tracking-[0.08em]" :style="{ color: 'var(--text-muted)' }">ID</th>
                  <th class="px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.08em]" :style="{ color: 'var(--text-muted)' }">链接</th>
                  <th class="px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.08em]" :style="{ color: 'var(--text-muted)' }">IP 地址</th>
                  <th class="px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.08em]" :style="{ color: 'var(--text-muted)' }">地区</th>
                  <th class="px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.08em] hidden lg:table-cell" :style="{ color: 'var(--text-muted)' }">设备</th>
                  <th class="px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.08em] whitespace-nowrap" :style="{ color: 'var(--text-muted)' }">时间</th>
                  <th class="px-2 py-2.5 w-10"><span class="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody :style="{ opacity: clicksLoading ? 0.6 : 1, transition: 'opacity 0.2s' }">
                <tr v-for="click in clicks" :key="click.id" class="click-row border-t" :style="{ borderColor: 'var(--border-card)' }">
                  <td class="px-4 py-2.5">
                    <span class="font-mono text-[10px] tabular-nums" :style="{ color: 'var(--text-muted)' }">{{ click.id }}</span>
                  </td>
                  <td class="px-4 py-2.5 max-w-[380px]">
                    <HoverTip :max-width="340">
                      <template #content>
                        <span class="tip-url">{{ click.link_url || '链接已删除' }}</span>
                        <span class="tip-meta">ID: {{ click.link_id }} · 点击查看点击记录</span>
                      </template>
                      <button
                        type="button"
                        @click="openClickDetail({ id: click.link_id, title: click.link_title || click.link_id, url: click.link_url || '' })"
                        class="flex items-center gap-3 w-full min-w-0 text-left cursor-pointer group"
                      >
                      <span class="w-7 h-7 rounded-[9px] border flex items-center justify-center shrink-0 overflow-hidden"
                        :style="{ backgroundColor: 'var(--admin-chrome)', borderColor: 'var(--border-card)', color: 'var(--text-muted)' }">
                        <IconRenderer :url="click.link_url" :size="14" icon="Globe" />
                      </span>
                      <span class="min-w-0 flex-1">
                        <span class="block text-xs font-semibold leading-5 truncate group-hover:underline decoration-1 underline-offset-2"
                          :style="{ color: 'var(--text-primary)' }">{{ click.link_title || click.link_id }}</span>
                        <span class="block text-[10.5px] leading-4 truncate"
                          :style="{ color: 'var(--text-muted)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }">
                          {{ prettyUrl(click.link_url) || '—' }}
                        </span>
                      </span>
                      </button>
                    </HoverTip>
                  </td>
                  <td class="px-4 py-2.5 whitespace-nowrap">
                    <span class="font-mono text-[11px]" :style="{ color: 'var(--text-secondary)' }">{{ click.ip_address }}</span>
                  </td>
                  <td class="px-4 py-2.5">
                    <span v-if="click.country" class="inline-flex items-center px-2 py-[3px] rounded-full text-[10px] font-semibold whitespace-nowrap"
                      :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }">{{ click.country }}</span>
                    <span v-else class="text-[11px]" :style="{ color: 'var(--text-muted)' }">—</span>
                  </td>
                  <td class="px-4 py-2.5 hidden lg:table-cell max-w-[180px]">
                    <HoverTip v-if="click.user_agent" :max-width="380">
                      <template #content>
                        <span class="tip-ua">{{ click.user_agent }}</span>
                      </template>
                      <span v-if="parseUserAgent(click.user_agent)" class="block text-[11px] font-medium truncate" :style="{ color: 'var(--text-secondary)' }">
                        {{ parseUserAgent(click.user_agent) }}
                      </span>
                      <span v-else class="block text-[10px] truncate" :style="{ color: 'var(--text-muted)' }">{{ click.user_agent }}</span>
                    </HoverTip>
                    <span v-else class="text-[11px]" :style="{ color: 'var(--text-muted)' }">—</span>
                  </td>
                  <td class="px-4 py-2.5 whitespace-nowrap">
                    <span class="text-[11px] tabular-nums" :style="{ color: 'var(--text-muted)' }">{{ formatDate(click.created_at) }}</span>
                  </td>
                  <td class="px-2 py-2.5 text-right">
                    <HoverTip content="查看该链接的点击记录">
                      <button
                        type="button"
                        @click="openClickDetail({ id: click.link_id, title: click.link_title || click.link_id, url: click.link_url || '' })"
                        class="click-action w-7 h-7 inline-flex items-center justify-center rounded-full cursor-pointer transition-colors duration-150"
                        aria-label="查看该链接的点击记录"
                      >
                        <MousePointerClick :size="13" :stroke-width="1.6" />
                      </button>
                    </HoverTip>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Empty -->
          <div v-if="clicks.length === 0" class="px-4 py-14 flex flex-col items-center gap-3">
            <div class="w-10 h-10 rounded-full flex items-center justify-center"
              :style="{ backgroundColor: 'var(--admin-chrome)', color: 'var(--text-muted)' }">
              <MousePointerClick :size="17" :stroke-width="1.5" />
            </div>
            <p class="text-xs" :style="{ color: 'var(--text-muted)' }">
              {{ clickSearch ? '没有匹配的点击记录' : '暂无点击记录' }}
            </p>
          </div>

          <!-- Footer / Pagination -->
          <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t"
            :style="{ borderColor: 'var(--border-card)' }">
            <span class="text-[11px] tabular-nums" :style="{ color: 'var(--text-muted)' }">
              共 <b class="font-semibold" :style="{ color: 'var(--text-primary)' }">{{ clicksTotal }}</b> 条记录
              <span v-if="clicksPageCount > 1"> · 第 {{ clicksPage }} / {{ clicksPageCount }} 页</span>
            </span>
            <div v-if="clicksPageCount > 1" class="flex items-center gap-0.5 p-0.5 rounded-full"
              :style="{ backgroundColor: 'var(--admin-chrome)' }">
              <button
                type="button"
                @click="goClickPage(clicksPage - 1)"
                :disabled="clicksPage <= 1 || clicksLoading"
                class="pager-btn w-7 h-7 inline-flex items-center justify-center rounded-full cursor-pointer transition-all duration-150"
                aria-label="上一页"
              >
                <ChevronLeft :size="14" :stroke-width="2" />
              </button>
              <span class="px-2 text-[11px] font-mono font-bold tabular-nums select-none" :style="{ color: 'var(--text-primary)' }">
                {{ clicksPage }} / {{ clicksPageCount }}
              </span>
              <button
                type="button"
                @click="goClickPage(clicksPage + 1)"
                :disabled="clicksPage >= clicksPageCount || clicksLoading"
                class="pager-btn w-7 h-7 inline-flex items-center justify-center rounded-full cursor-pointer transition-all duration-150"
                aria-label="下一页"
              >
                <ChevronRight :size="14" :stroke-width="2" />
              </button>
            </div>
          </div>
        </div>
      </section>
      </template>

      <!-- ═══════════ AI SETTINGS TAB ═══════════ -->
      <template v-if="isSuperAdmin && activeTab === 'ai'">
      <section class="space-y-4 max-w-4xl mx-auto">
        <div class="flex items-center gap-2 mt-8">
          <Bot :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            AI 设置
          </h2>
        </div>
        <AISettingsTab />
      </section>
      </template>

      <!-- ═══════════ SETTINGS TAB ═══════════ -->
      <template v-if="isSuperAdmin && activeTab === 'settings'">
      <section class="space-y-5 max-w-4xl mx-auto">
        <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <Settings :size="15" :stroke-width="1.5" :color="'var(--accent)'" />
              <h2 class="text-base font-black tracking-tight" :style="{ color: 'var(--text-primary)' }">站点设置</h2>
            </div>
            <p class="text-[11px] mt-1" :style="{ color: 'var(--text-muted)' }">管理站点功能、外观、邮件服务与数据备份</p>
          </div>
          <div class="flex items-center gap-3">
            <span v-if="settingsToast" class="text-[11px] font-semibold" :style="{ color: settingsToast.includes('失败') ? '#EF4444' : '#22C55E' }">{{ settingsToast }}</span>
            <button @click="saveAllSettings" :disabled="savingSettings"
              class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
              :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }">
              <Save :size="12" :stroke-width="2" />
              {{ savingSettings ? '保存中...' : '保存所有设置' }}
            </button>
          </div>
        </div>

        <!-- 功能与权限 -->
        <div class="rounded-[var(--radius-lg)] border overflow-hidden"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <div class="px-5 py-4 border-b flex items-center gap-3" :style="{ borderColor: 'var(--border-card)' }">
            <div class="flex items-center justify-center w-8 h-8 rounded-lg shrink-0" :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }">
              <SlidersHorizontal :size="15" :stroke-width="1.5" />
            </div>
            <div class="min-w-0">
              <h3 class="text-sm font-bold tracking-tight" :style="{ color: 'var(--text-primary)' }">功能与权限</h3>
              <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">控制首页展示、用户注册与自定义能力</p>
            </div>
          </div>

          <div class="settings-rows">
            <!-- 点击排行榜 -->
            <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div class="flex-1 min-w-0">
                <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">点击排行榜</div>
                <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">控制首页前 8 名排行榜的可见范围</p>
              </div>
              <SettingsSegmented v-model="leaderboardVisibility" :options="leaderboardVisibilityOptions" />
            </div>

            <!-- 用户注册 -->
            <div class="px-5 py-4 space-y-3">
              <div class="flex flex-col sm:flex-row sm:items-center gap-3">
                <div class="flex-1 min-w-0">
                  <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">用户注册</div>
                  <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">关闭后登录页将隐藏注册入口</p>
                </div>
                <SettingsSegmented v-model="registrationEnabled" :options="registrationOptions" />
              </div>
              <div>
                <label class="text-[10px] font-bold uppercase tracking-wider block mb-1.5" :style="{ color: 'var(--text-muted)' }">允许的邮箱后缀</label>
                <input
                  v-model="allowedEmailDomains"
                  type="text"
                  placeholder="例如：gmail.com, qq.com, 163.com"
                  class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                  :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }"
                />
                <p class="text-[10px] mt-1" :style="{ color: 'var(--text-muted)' }">仅注册开启时生效，逗号分隔；留空不限制</p>
              </div>
            </div>

            <!-- 用户自定义 -->
            <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div class="flex-1 min-w-0">
                <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">允许用户自定义分类与链接</div>
                <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">普通用户可在主页添加、编辑、删除自己的分类和链接；可在用户管理中单独覆盖</p>
              </div>
              <SettingsSegmented v-model="userCustomizationEnabled" :options="allowOptions" />
            </div>

            <!-- 隐藏默认导航 -->
            <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div class="flex-1 min-w-0">
                <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">允许隐藏默认导航</div>
                <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">普通用户可在偏好设置中隐藏系统默认导航；可在用户管理中单独覆盖</p>
              </div>
              <SettingsSegmented v-model="userHideDefaultNavEnabled" :options="allowOptions" />
            </div>

            <!-- 搜索功能 -->
            <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div class="flex-1 min-w-0">
                <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">搜索功能</div>
                <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">回车跳转第三方搜索引擎，或仅做本地导航过滤</p>
              </div>
              <SettingsSegmented v-model="searchEnabled" :options="searchOptions" />
            </div>

            <!-- 普通用户 AI 权限 -->
            <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div class="flex-1 min-w-0">
                <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">普通用户 AI 补全</div>
                <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">全局控制普通用户是否可使用 AI 补全；可在用户管理中单独覆盖</p>
              </div>
              <SettingsSegmented v-model="userAiEnabled" :options="allowOptions" />
            </div>
          </div>
        </div>

        <!-- 品牌与外观 -->
        <div class="rounded-[var(--radius-lg)] border overflow-hidden"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <div class="px-5 py-4 border-b flex items-center gap-3" :style="{ borderColor: 'var(--border-card)' }">
            <div class="flex items-center justify-center w-8 h-8 rounded-lg shrink-0" :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }">
              <Palette :size="15" :stroke-width="1.5" />
            </div>
            <div class="min-w-0">
              <h3 class="text-sm font-bold tracking-tight" :style="{ color: 'var(--text-primary)' }">品牌与外观</h3>
              <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">站点信息、图标获取顺序与默认主题</p>
            </div>
          </div>

          <div class="settings-rows">
            <!-- 站点品牌 -->
            <div class="px-5 py-4 space-y-3">
              <div>
                <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">站点品牌</div>
                <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">显示在浏览器标签页、邮件模板等位置</p>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div class="space-y-1.5">
                  <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">站点名称</label>
                  <input v-model="siteName" type="text" :placeholder="ENV_SITE_NAME"
                    class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                    :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
                  <p v-if="!siteName" class="text-[10px]" :style="{ color: 'var(--text-muted)' }">留空使用 .env 默认值：{{ ENV_SITE_NAME }}</p>
                </div>
                <div class="space-y-1.5">
                  <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">标签 (Tagline)</label>
                  <input v-model="siteTagline" type="text" :placeholder="ENV_SITE_TAGLINE"
                    class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                    :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
                  <p v-if="!siteTagline" class="text-[10px]" :style="{ color: 'var(--text-muted)' }">留空使用 .env 默认值：{{ ENV_SITE_TAGLINE }}</p>
                </div>
                <div class="space-y-1.5 sm:col-span-2">
                  <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">站点图标 (Favicon URL)</label>
                  <input v-model="siteIcon" type="text" placeholder="https://example.com/favicon.ico"
                    class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                    :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
                </div>
              </div>
            </div>

            <!-- 图标解析顺序 -->
            <div class="px-5 py-4 space-y-3">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">图标解析顺序</div>
                  <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">从上到下依次尝试，前一个失败时自动回退；可拖拽或点箭头调整</p>
                </div>
                <button @click="resetFaviconPriority"
                  class="flex items-center gap-1 shrink-0 px-2 py-1 text-[10px] font-bold rounded-md border cursor-pointer transition-all duration-150 hover:opacity-70"
                  :style="{ color: 'var(--text-muted)', borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-secondary)' }">
                  <RotateCcw :size="11" :stroke-width="2" /> 恢复默认
                </button>
              </div>
              <ul class="space-y-2">
                <li v-for="(src, idx) in faviconPriority" :key="src" draggable="true"
                  @dragstart="faviconDragIndex = idx" @dragover.prevent @drop.prevent="dropFavicon(idx)" @dragend="faviconDragIndex = -1"
                  class="group flex items-center gap-3 p-2.5 rounded-lg border cursor-grab active:cursor-grabbing transition-all duration-150"
                  :style="{
                    backgroundColor: idx === 0 ? 'var(--accent-soft)' : 'var(--bg-input)',
                    borderColor: idx === 0 ? 'var(--accent)' : 'var(--border-input)',
                    opacity: faviconDragIndex === idx ? 0.4 : 1,
                  }">
                  <span class="flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-black shrink-0"
                    :style="{ backgroundColor: idx === 0 ? 'var(--accent)' : 'var(--bg-badge)', color: idx === 0 ? '#FFFFFF' : 'var(--text-muted)' }">{{ idx + 1 }}</span>
                  <GripVertical :size="14" :stroke-width="1.5" class="shrink-0 opacity-40 group-hover:opacity-70" :color="'var(--text-muted)'" />
                  <div class="flex-1 min-w-0">
                    <div class="text-xs font-bold truncate" :style="{ color: 'var(--text-primary)' }">{{ faviconSourceLabels[src] }}</div>
                    <div class="text-[10px] truncate" :style="{ color: 'var(--text-muted)' }">{{ faviconSourceHints[src] }}</div>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <button @click="moveFavicon(idx, -1)" :disabled="idx === 0" aria-label="上移"
                      class="p-1 rounded-md border cursor-pointer transition-all duration-150 disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-70"
                      :style="{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }"><ChevronUp :size="13" :stroke-width="2" /></button>
                    <button @click="moveFavicon(idx, 1)" :disabled="idx === faviconPriority.length - 1" aria-label="下移"
                      class="p-1 rounded-md border cursor-pointer transition-all duration-150 disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-70"
                      :style="{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }"><ChevronDown :size="13" :stroke-width="2" /></button>
                  </div>
                </li>
              </ul>
            </div>

            <!-- 默认主题 -->
            <div class="px-5 py-4 space-y-4">
              <div>
                <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">默认主题</div>
                <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">新用户首次访问时，浅色与深色模式分别使用的默认外观</p>
              </div>
              <div class="space-y-3">
                <div class="space-y-2">
                  <p class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">浅色模式默认</p>
                  <div class="flex flex-wrap gap-2">
                    <button v-for="t in lightThemes" :key="t.id" type="button"
                      @click="defaultLightTheme = t.id"
                      class="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border transition-all duration-150 cursor-pointer"
                      :style="{
                        backgroundColor: defaultLightTheme === t.id ? 'var(--accent-soft)' : 'var(--bg-input)',
                        borderColor: defaultLightTheme === t.id ? 'var(--accent)' : 'var(--border-input)',
                      }">
                      <span class="flex items-center gap-0.5">
                        <span v-for="(c, i) in [t.preview.bg, t.preview.card, t.preview.accent]" :key="i"
                          class="w-2 h-2 rounded-full border" :style="{ backgroundColor: c, borderColor: 'var(--border-card)' }"></span>
                      </span>
                      <span class="text-[11px] font-semibold" :style="{ color: defaultLightTheme === t.id ? 'var(--accent)' : 'var(--text-secondary)' }">{{ t.label }}</span>
                    </button>
                  </div>
                </div>
                <div class="space-y-2">
                  <p class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">深色模式默认</p>
                  <div class="flex flex-wrap gap-2">
                    <button v-for="t in darkThemes" :key="t.id" type="button"
                      @click="defaultDarkTheme = t.id"
                      class="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border transition-all duration-150 cursor-pointer"
                      :style="{
                        backgroundColor: defaultDarkTheme === t.id ? 'var(--accent-soft)' : 'var(--bg-input)',
                        borderColor: defaultDarkTheme === t.id ? 'var(--accent)' : 'var(--border-input)',
                      }">
                      <span class="flex items-center gap-0.5">
                        <span v-for="(c, i) in [t.preview.bg, t.preview.card, t.preview.accent]" :key="i"
                          class="w-2 h-2 rounded-full border" :style="{ backgroundColor: c, borderColor: 'var(--border-card)' }"></span>
                      </span>
                      <span class="text-[11px] font-semibold" :style="{ color: defaultDarkTheme === t.id ? 'var(--accent)' : 'var(--text-secondary)' }">{{ t.label }}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 邮件服务 -->
        <div class="rounded-[var(--radius-lg)] border overflow-hidden"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <div class="px-5 py-4 border-b flex items-center gap-3" :style="{ borderColor: 'var(--border-card)' }">
            <div class="flex items-center justify-center w-8 h-8 rounded-lg shrink-0" :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }">
              <Mail :size="15" :stroke-width="1.5" />
            </div>
            <div class="min-w-0">
              <h3 class="text-sm font-bold tracking-tight" :style="{ color: 'var(--text-primary)' }">邮件服务</h3>
              <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">用于注册与找回密码验证码；留空回退到 .env 或开发模式控制台</p>
            </div>
          </div>
          <div class="px-5 py-4 space-y-4">

          <!-- Provider selector -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              @click="mailProvider = 'smtp'"
              class="p-3.5 rounded-lg border text-left cursor-pointer transition-all duration-200"
              :style="{
                backgroundColor: mailProvider === 'smtp' ? 'var(--accent-soft)' : 'var(--bg-input)',
                borderColor: mailProvider === 'smtp' ? 'var(--accent)' : 'var(--border-input)',
              }"
            >
              <div class="flex items-center gap-2.5">
                <span
                  class="flex items-center justify-center w-8 h-8 rounded-lg shrink-0"
                  :style="{
                    backgroundColor: mailProvider === 'smtp' ? 'var(--bg-card)' : 'var(--admin-chrome)',
                    color: mailProvider === 'smtp' ? 'var(--accent)' : 'var(--text-muted)',
                  }"
                >
                  <Mail :size="15" :stroke-width="1.5" />
                </span>
                <div class="min-w-0 flex-1">
                  <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">SMTP</div>
                  <div class="text-[10px] mt-0.5" :style="{ color: 'var(--text-muted)' }">QQ / 163 / 企业邮箱等传统邮件服务</div>
                </div>
                <Check v-if="mailProvider === 'smtp'" :size="14" :stroke-width="2.5" :color="'var(--accent)'" class="shrink-0" />
              </div>
            </button>
            <button
              @click="mailProvider = 'resend'"
              class="p-3.5 rounded-lg border text-left cursor-pointer transition-all duration-200"
              :style="{
                backgroundColor: mailProvider === 'resend' ? 'var(--accent-soft)' : 'var(--bg-input)',
                borderColor: mailProvider === 'resend' ? 'var(--accent)' : 'var(--border-input)',
              }"
            >
              <div class="flex items-center gap-2.5">
                <span
                  class="flex items-center justify-center w-8 h-8 rounded-lg shrink-0"
                  :style="{
                    backgroundColor: mailProvider === 'resend' ? 'var(--bg-card)' : 'var(--admin-chrome)',
                    color: mailProvider === 'resend' ? 'var(--accent)' : 'var(--text-muted)',
                  }"
                >
                  <Zap :size="15" :stroke-width="1.5" />
                </span>
                <div class="min-w-0 flex-1">
                  <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">Resend</div>
                  <div class="text-[10px] mt-0.5" :style="{ color: 'var(--text-muted)' }">API 方式发送，适合已接入 Resend 的站点</div>
                </div>
                <Check v-if="mailProvider === 'resend'" :size="14" :stroke-width="2.5" :color="'var(--accent)'" class="shrink-0" />
              </div>
            </button>
          </div>

          <!-- SMTP fields -->
          <div v-if="mailProvider === 'smtp'" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">SMTP 主机</label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <Server :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input v-model="smtpHost" type="text" autocomplete="new-password" placeholder="smtp.example.com"
                  class="w-full pl-8 pr-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                  :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
              </div>
            </div>
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">端口</label>
              <input v-model="smtpPort" type="text" autocomplete="new-password" placeholder="465"
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
            </div>
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">用户名</label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <Mail :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input v-model="smtpUser" type="text" autocomplete="new-password" placeholder="user@example.com"
                  class="w-full pl-8 pr-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                  :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
              </div>
            </div>
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">密码 / 授权码</label>
              <input v-model="smtpPass" type="password" autocomplete="new-password" :placeholder="smtpPassConfigured ? '•••••••• (已配置，留空不变)' : 'SMTP 授权密码'"
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
            </div>
            <div class="space-y-1.5 sm:col-span-2">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">发件人地址</label>
              <input v-model="smtpFrom" type="text" autocomplete="new-password" placeholder='noreply@example.com'
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
              <p class="text-[10px] mt-1" :style="{ color: 'var(--text-muted)' }">留空则自动使用 SMTP 用户名作为发件人地址</p>
            </div>
            <div class="sm:col-span-2">
              <label class="flex items-center gap-2 cursor-pointer">
                <input v-model="smtpSecure" type="checkbox" class="checkbox-accent" />
                <span class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">使用 SSL/TLS 加密连接 (secure)</span>
              </label>
            </div>
          </div>

          <!-- Resend fields -->
          <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">Resend API Key</label>
              <input v-model="resendApiKey" type="password" autocomplete="new-password" :placeholder="resendKeyConfigured ? '•••••••• (已配置，留空不变)' : 're_...'"
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
              <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">在 Resend 控制台 → API Keys 创建</p>
            </div>
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">发件人地址</label>
              <input v-model="resendFrom" type="text" autocomplete="new-password" placeholder='NAX <noreply@yourdomain.com>'
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
              <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">需使用已在 Resend 验证的域名</p>
            </div>
            <p class="text-[10px] sm:col-span-2" :style="{ color: 'var(--text-muted)' }">
              提示：测试邮件会发送到当前管理员邮箱。若域名未验证，Resend 会返回 403 错误。
            </p>
          </div>

          <!-- Test button inline -->
          <div class="flex items-center gap-3 pt-2">
            <button
              @click="sendTestEmail"
              :disabled="smtpTestSending"
              class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
              :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
            >
              <Send v-if="!smtpTestSending" :size="12" :stroke-width="2" />
              <Loader2 v-else :size="12" :stroke-width="2" class="animate-spin" />
              {{ smtpTestSending ? '发送中...' : '发送测试邮件到当前管理员邮箱' }}
            </button>
            <span
              v-if="smtpTestResult"
              class="text-xs font-semibold"
              :style="{ color: smtpTestOk ? '#22C55E' : '#EF4444' }"
            >{{ smtpTestResult }}</span>
          </div>
          </div>
        </div>

        <FullBackupRestore />
      </section>
      </template>

      <!-- ═══════════ CLICK DETAIL MODAL ═══════════ -->
      <ClickDetailModal
        v-if="showClickDetail"
        :link="clickDetailLink"
        @close="showClickDetail = false"
      />

      <!-- ═══════════ PERMISSIONS MODAL ═══════════ -->
      <Teleport to="body">
        <div
          v-if="showPermsModal"
          class="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <!-- Backdrop -->
          <div class="absolute inset-0 bg-black/40 backdrop-blur-sm"></div>

          <!-- Modal -->
          <div
            class="relative w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
            }"
          >
            <!-- Header -->
            <div class="flex items-center justify-between px-5 py-4 border-b" :style="{ borderColor: 'var(--border-card)' }">
              <div class="flex items-center gap-2">
                <UserCog :size="16" :stroke-width="1.5" :color="'var(--accent)'" />
                <h3 class="text-sm font-black tracking-tight" :style="{ color: 'var(--text-primary)' }">
                  权限设置
                </h3>
              </div>
              <button
                @click="closePermsModal"
                class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
                :style="{ color: 'var(--text-muted)' }"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            <!-- Body -->
            <div v-if="selectedPermUserObj" class="px-5 py-4 space-y-5 max-h-[70vh] overflow-y-auto">
              <!-- Toast -->
              <div
                v-if="permsToast"
                class="flex items-center gap-2 text-xs px-3 py-2.5 rounded-lg font-semibold"
                :style="{
                  backgroundColor: permsToastType === 'error' ? 'rgba(239,68,68,0.12)' : 'rgba(34,197,94,0.12)',
                  color: permsToastType === 'error' ? '#EF4444' : '#22C55E',
                }"
              >
                <AlertTriangle v-if="permsToastType === 'error'" :size="13" />
                <Check v-else :size="13" />
                {{ permsToast }}
              </div>

              <!-- User identity -->
              <div class="flex items-center gap-3 p-3 rounded-xl" :style="{ backgroundColor: 'var(--admin-chrome)' }">
                <div class="w-9 h-9 rounded-full flex items-center justify-center text-xs font-black" :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }">
                  {{ selectedPermUserObj.username.charAt(0).toUpperCase() }}
                </div>
                <div>
                  <p class="text-sm font-bold" :style="{ color: 'var(--text-primary)' }">{{ selectedPermUserObj.username }}</p>
                  <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">{{ selectedPermUserObj.email }}</p>
                </div>
                <span class="ml-auto px-2 py-0.5 rounded-md text-[10px] font-bold"
                  :style="{
                    backgroundColor: selectedPermUserObj.is_super_admin ? 'rgba(234,179,8,0.12)' : selectedPermUserObj.is_admin ? 'var(--accent-soft)' : 'var(--bg-badge)',
                    color: selectedPermUserObj.is_super_admin ? '#EAB308' : selectedPermUserObj.is_admin ? 'var(--accent)' : 'var(--text-muted)',
                  }">
                  {{ selectedPermUserObj.is_super_admin ? '超级管理员' : selectedPermUserObj.is_admin ? '管理员' : '用户' }}
                </span>
              </div>

              <!-- Admin toggle (hidden for super admin) -->
              <div v-if="!selectedPermUserObj.is_super_admin" class="space-y-2">
                <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
                  管理员权限
                </label>
                <label class="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer border transition-all duration-150"
                  :style="{
                    backgroundColor: perms.is_admin ? 'var(--accent-soft)' : 'var(--bg-input)',
                    borderColor: perms.is_admin ? 'var(--accent)' : 'var(--border-input)',
                  }"
                >
                  <input v-model="perms.is_admin" type="checkbox" class="checkbox-accent" />
                  <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">设为管理员</span>
                </label>
              </div>

              <!-- Numeric limits -->
              <div class="grid grid-cols-2 gap-3">
                <div class="space-y-1.5">
                  <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">最大分类数</label>
                  <input
                    v-model.number="perms.max_categories"
                    type="number" min="0" max="200"
                    class="w-full px-3 py-2 rounded-lg border text-xs font-bold outline-none transition-all duration-200"
                    :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }"
                  />
                </div>
                <div class="space-y-1.5">
                  <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">最大链接数</label>
                  <input
                    v-model.number="perms.max_links"
                    type="number" min="0" max="1000"
                    class="w-full px-3 py-2 rounded-lg border text-xs font-bold outline-none transition-all duration-200"
                    :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }"
                  />
                </div>
              </div>

              <!-- Customization permissions -->
              <div class="space-y-3">
                <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">自定义权限</label>

                <!-- can_customize: tristate (follow global / allow / deny) -->
                <div class="p-3 rounded-xl border space-y-2.5"
                  :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)' }"
                >
                  <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许用户自定义分类与链接</span>
                  <div class="flex items-center gap-1.5 p-0.5 rounded-lg w-fit" :style="{ backgroundColor: 'var(--admin-chrome)' }">
                    <label
                      v-for="opt in [{v:'global',l:'跟随全局'},{v:'allow',l:'允许'},{v:'deny',l:'禁止'}]"
                      :key="opt.v"
                      class="px-3 py-1.5 rounded-md text-[10px] font-bold cursor-pointer transition-all duration-150 select-none"
                      :style="{
                        backgroundColor: canCustomizeOption === opt.v ? 'var(--bg-card)' : 'transparent',
                        color: canCustomizeOption === opt.v ? 'var(--text-primary)' : 'var(--text-muted)',
                        boxShadow: canCustomizeOption === opt.v ? 'var(--shadow-card)' : 'none',
                      }"
                    >
                      <input v-model="canCustomizeOption" :value="opt.v" type="radio" class="sr-only" />
                      {{ opt.l }}
                    </label>
                  </div>
                  <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                    <template v-if="canCustomizeOption === 'global'">跟随站点设置中的全局开关</template>
                    <template v-else-if="canCustomizeOption === 'allow'">强制允许：忽略全局设置，始终允许</template>
                    <template v-else>强制禁止：忽略全局设置，始终禁止</template>
                  </p>
                </div>

                <!-- hide_default_nav: tristate (follow global / allow / deny) -->
                <div class="p-3 rounded-xl border space-y-2.5"
                  :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)' }"
                >
                  <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许隐藏默认导航</span>
                  <div class="flex items-center gap-1.5 p-0.5 rounded-lg w-fit" :style="{ backgroundColor: 'var(--admin-chrome)' }">
                    <label
                      v-for="opt in [{v:'global',l:'跟随全局'},{v:'allow',l:'允许'},{v:'deny',l:'禁止'}]"
                      :key="opt.v"
                      class="px-3 py-1.5 rounded-md text-[10px] font-bold cursor-pointer transition-all duration-150 select-none"
                      :style="{
                        backgroundColor: hideDefaultNavOption === opt.v ? 'var(--bg-card)' : 'transparent',
                        color: hideDefaultNavOption === opt.v ? 'var(--text-primary)' : 'var(--text-muted)',
                        boxShadow: hideDefaultNavOption === opt.v ? 'var(--shadow-card)' : 'none',
                      }"
                    >
                      <input v-model="hideDefaultNavOption" :value="opt.v" type="radio" class="sr-only" />
                      {{ opt.l }}
                    </label>
                  </div>
                  <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                    <template v-if="hideDefaultNavOption === 'global'">跟随站点设置中的全局开关</template>
                    <template v-else-if="hideDefaultNavOption === 'allow'">强制允许：忽略全局设置，此用户始终可以隐藏</template>
                    <template v-else>强制禁止：忽略全局设置，此用户始终不可隐藏</template>
                  </p>
                </div>
              </div>

              <!-- AI permission: tristate (follow global / allow / deny) -->
              <div class="space-y-3">
                <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">AI 功能</label>
                <div class="p-3 rounded-xl border space-y-2.5"
                  :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)' }"
                >
                  <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许使用 AI 补全功能</span>
                  <div class="flex items-center gap-1.5 p-0.5 rounded-lg w-fit" :style="{ backgroundColor: 'var(--admin-chrome)' }">
                    <label
                      v-for="opt in [{v:'global',l:'跟随全局'},{v:'allow',l:'允许'},{v:'deny',l:'禁止'}]"
                      :key="opt.v"
                      class="px-3 py-1.5 rounded-md text-[10px] font-bold cursor-pointer transition-all duration-150 select-none"
                      :style="{
                        backgroundColor: canUseAiOption === opt.v ? 'var(--bg-card)' : 'transparent',
                        color: canUseAiOption === opt.v ? 'var(--text-primary)' : 'var(--text-muted)',
                        boxShadow: canUseAiOption === opt.v ? 'var(--shadow-card)' : 'none',
                      }"
                    >
                      <input v-model="canUseAiOption" :value="opt.v" type="radio" class="sr-only" />
                      {{ opt.l }}
                    </label>
                  </div>
                  <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                    <template v-if="canUseAiOption === 'global'">跟随站点设置中的全局开关</template>
                    <template v-else-if="canUseAiOption === 'allow'">强制允许：忽略全局设置，此用户始终可用 AI 补全</template>
                    <template v-else>强制禁止：忽略全局设置，此用户始终不可用 AI 补全</template>
                  </p>
                </div>
              </div>
            </div>

            <!-- Footer -->
            <div class="flex items-center justify-end gap-2 px-5 py-4 border-t" :style="{ borderColor: 'var(--border-card)' }">
              <button
                @click="closePermsModal"
                class="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
                :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
              >
                取消
              </button>
              <button
                @click="savePerms"
                :disabled="permsSaving"
                class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
                :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
              >
                <Save :size="12" :stroke-width="2" />
                {{ permsSaving ? '保存中...' : '保存' }}
              </button>
            </div>
          </div>
        </div>
      </Teleport>
    </template>
  </div>
</template>

<style scoped>
.settings-rows > * + * {
  border-top: 1px solid var(--border-card);
}

/* ── 点击记录表 ── */
.click-row {
  transition: background-color 0.15s ease;
}
.click-row:hover {
  background-color: var(--admin-hover);
}
.click-action {
  color: var(--text-muted);
}
.click-action:hover {
  color: var(--accent);
  background-color: var(--accent-soft);
}
.search-field:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}
.pager-btn {
  color: var(--text-secondary);
}
.pager-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
.pager-btn:not(:disabled):hover {
  background-color: var(--bg-card);
  color: var(--text-primary);
  box-shadow: var(--shadow-card);
}

/* ── 悬停提示内容 ── */
.tip-url {
  display: block;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
.tip-meta {
  display: block;
  margin-top: 3px;
  font-size: 10px;
  line-height: 1.5;
  color: var(--text-muted);
}
.tip-ua {
  display: block;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
</style>
