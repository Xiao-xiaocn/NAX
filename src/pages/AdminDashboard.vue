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
  Link2, Zap,
} from '@lucide/vue'
import NavEditorTab from '../components/admin/NavEditorTab.vue'
import LinkReviewTab from '../components/admin/LinkReviewTab.vue'
import CategoryReviewTab from '../components/admin/CategoryReviewTab.vue'
import AISettingsTab from '../components/admin/AISettingsTab.vue'
import FullBackupRestore from '../components/admin/FullBackupRestore.vue'
import SettingsSegmented from '../components/admin/SettingsSegmented.vue'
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
const clickLinkFilter = ref('')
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

const filteredClicks = computed(() => {
  if (!clickLinkFilter.value) return clicks.value
  const q = clickLinkFilter.value.toLowerCase()
  return clicks.value.filter(c => c.link_id.toLowerCase().includes(q))
})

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

    const [aRes, uRes, cRes, sRes] = await Promise.all([
      fetch('/api/admin/analytics', { headers }),
      fetch('/api/admin/users', { headers }),
      fetch('/api/admin/clicks?limit=100', { headers }),
      settingsPromise,
    ])

    if (aRes.status === 401 || aRes.status === 403) {
      error.value = '需要管理员权限。请用管理员账户登录。'
      loading.value = false
      return
    }

    if (!aRes.ok) throw new Error('Failed to fetch analytics')
    if (!uRes.ok) throw new Error('Failed to fetch users')
    if (!cRes.ok) throw new Error('Failed to fetch clicks')

    analytics.value = await aRes.json()
    const uData = await uRes.json()
    users.value = uData.users || []
    const cData = await cRes.json()
    clicks.value = cData.clicks || []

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

// ── 7-day trend chart (DeepSeek-style area chart) ──
const CHART_W = 700
const CHART_H = 220
const CHART_PAD_TOP = 10
const CHART_PAD_BOTTOM = 8
const chartHoverIndex = ref(-1)

const chartValues = computed(() => dailyTimeline.value.map(d => d.count))
const chartTotal = computed(() => chartValues.value.reduce((sum, v) => sum + v, 0))
const chartMaxCount = computed(() => (chartValues.value.length ? Math.max(...chartValues.value) : 0))
const chartMinCount = computed(() => (chartValues.value.length ? Math.min(...chartValues.value) : 0))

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

const chartPoints = computed(() => {
  const values = chartValues.value
  const n = values.length
  const yMax = chartYMax.value || 1
  const plotH = CHART_H - CHART_PAD_TOP - CHART_PAD_BOTTOM
  return values.map((count, i) => {
    const y = CHART_PAD_TOP + (1 - count / yMax) * plotH
    return {
      x: n <= 1 ? CHART_W / 2 : (i / (n - 1)) * CHART_W,
      y,
      xPct: n <= 1 ? 50 : (i / (n - 1)) * 100,
      yPct: (y / CHART_H) * 100,
    }
  })
})

const chartLinePath = computed(() => {
  const points = chartPoints.value
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`
  let path = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]
    const cur = points[i]
    const midX = ((prev.x + cur.x) / 2).toFixed(2)
    path += ` C ${midX} ${prev.y.toFixed(2)}, ${midX} ${cur.y.toFixed(2)}, ${cur.x.toFixed(2)} ${cur.y.toFixed(2)}`
  }
  return path
})

const chartAreaPath = computed(() => {
  const points = chartPoints.value
  if (points.length === 0) return ''
  return `${chartLinePath.value} L ${points[points.length - 1].x.toFixed(2)} ${CHART_H} L ${points[0].x.toFixed(2)} ${CHART_H} Z`
})

const chartLastPoint = computed(() => chartPoints.value[chartPoints.value.length - 1] || null)

const chartHoveredDay = computed(() =>
  chartHoverIndex.value >= 0 ? dailyTimeline.value[chartHoverIndex.value] || null : null,
)
const chartHoveredPoint = computed(() =>
  chartHoverIndex.value >= 0 ? chartPoints.value[chartHoverIndex.value] || null : null,
)

const chartTooltipStyle = computed(() => {
  const point = chartHoveredPoint.value
  if (!point) return {}
  const left = Math.min(84, Math.max(16, point.xPct))
  const top = Math.max(30, point.yPct - 4)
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
      <div class="p-4 rounded-full" :style="{ backgroundColor: 'var(--bg-badge)' }">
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
        :style="{ backgroundColor: 'var(--bg-badge)', WebkitOverflowScrolling: 'touch' }"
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
        <div class="flex items-center gap-2 mb-4">
          <BarChart3 :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            数据概览
          </h2>
        </div>

        <!-- Stats Cards -->
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div
            v-for="stat in [
              { label: '总点击', value: overview.totalClicks?.toLocaleString() || '0', icon: MousePointerClick },
              { label: '今日点击', value: overview.todayClicks?.toLocaleString() || '0', icon: TrendingUp },
              { label: '7天点击', value: overview.weekClicks?.toLocaleString() || '0', icon: Calendar },
              { label: '用户数', value: overview.totalUsers?.toLocaleString() || '0', icon: Users },
              { label: '今日独立IP', value: overview.uniqueIPsToday?.toLocaleString() || '0', icon: Globe },
            ]"
            :key="stat.label"
            class="p-4 rounded-[var(--radius-lg)] border transition-all duration-300"
            :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }"
          >
            <div class="flex items-center gap-2 mb-2">
              <component :is="stat.icon" :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
              <span class="text-[10px] font-semibold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">{{ stat.label }}</span>
            </div>
            <p class="text-2xl font-black tabular-nums" :style="{ color: 'var(--text-primary)' }">{{ stat.value }}</p>
          </div>
        </div>

        <!-- Charts Grid -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-5">
          <!-- Link ranking -->
          <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
            :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
            <h3 class="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
              <Link2 :size="12" :stroke-width="2" :color="'var(--text-muted)'" />
              链接点击排行
            </h3>
            <div v-if="linkStats.length === 0" class="text-xs" :style="{ color: 'var(--text-muted)' }">暂无点击数据</div>
            <div v-else class="space-y-2.5">
              <div v-for="(item, i) in linkStats.slice(0, 15)" :key="item.link_id" class="flex items-center gap-3">
                <span class="w-5 text-right text-[10px] font-mono font-bold tabular-nums" :style="{ color: i < 3 ? 'var(--accent)' : 'var(--text-muted)' }">#{{ i + 1 }}</span>
                <span class="text-xs font-medium truncate flex-1 min-w-0" :style="{ color: 'var(--text-primary)' }">{{ item.link_id }}</span>
                <div class="flex-1 max-w-[120px] h-5 rounded-md relative overflow-hidden" :style="{ backgroundColor: 'var(--bg-badge)' }">
                  <div class="absolute inset-y-0 left-0 rounded-md transition-all duration-500"
                    :style="{ width: Math.round((item.count / maxLinkCount) * 100) + '%', backgroundColor: i < 3 ? 'var(--accent)' : 'var(--text-muted)', opacity: i < 3 ? 0.8 : 0.35 }"></div>
                </div>
                <span class="text-[11px] font-mono font-bold tabular-nums w-12 text-right" :style="{ color: 'var(--text-secondary)' }">{{ item.count }}</span>
              </div>
            </div>
          </div>

          <!-- Country distribution -->
          <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
            :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
            <h3 class="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
              <Globe :size="12" :stroke-width="2" :color="'var(--text-muted)'" />
              访问者国家/地区分布
            </h3>
            <div v-if="countryDist.length === 0" class="space-y-2">
              <p class="text-xs" :style="{ color: 'var(--text-muted)' }">暂无国家数据 — 访问者 IP 将自动解析地理位置</p>
            </div>
            <div v-else class="space-y-2.5">
              <div v-for="(item, i) in countryDist" :key="item.country" class="flex items-center gap-3">
                <span class="text-xs font-medium truncate w-20" :style="{ color: 'var(--text-primary)' }">{{ item.country }}</span>
                <div class="flex-1 h-5 rounded-md relative overflow-hidden" :style="{ backgroundColor: 'var(--bg-badge)' }">
                  <div class="absolute inset-y-0 left-0 rounded-md transition-all duration-500"
                    :style="{ width: Math.round((item.count / maxCountryCount) * 100) + '%', backgroundColor: 'var(--accent)', opacity: 0.15 + (i < 5 ? 0.55 - i * 0.08 : 0.08) }"></div>
                </div>
                <span class="text-[11px] font-mono font-bold tabular-nums w-12 text-right" :style="{ color: 'var(--text-secondary)' }">{{ item.count }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Daily Timeline -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4 mt-5"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <div class="flex items-end justify-between gap-3">
            <h3 class="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
              <TrendingUp :size="12" :stroke-width="2" :color="'var(--text-muted)'" />
              点击次数
              <span class="ml-1 text-sm font-mono font-black tabular-nums" :style="{ color: 'var(--text-primary)' }">{{ chartTotal.toLocaleString() }}</span>
            </h3>
            <span class="text-[10px] font-mono font-semibold" :style="{ color: 'var(--text-muted)' }">
              最高 {{ chartMaxCount }} · 最低 {{ chartMinCount }}
            </span>
          </div>
          <div v-if="dailyTimeline.length === 0" class="text-xs" :style="{ color: 'var(--text-muted)' }">暂无数据</div>
          <div v-else>
            <div class="flex gap-3">
              <!-- Y-axis labels -->
              <div class="flex flex-col justify-between h-52 py-0.5 shrink-0">
                <span
                  v-for="tick in chartTicks"
                  :key="'tick' + tick"
                  class="text-[10px] font-mono tabular-nums leading-none text-right w-7"
                  :style="{ color: 'var(--text-muted)' }"
                >{{ tick }}</span>
              </div>

              <!-- Plot area -->
              <div class="relative flex-1 h-52" @mouseleave="chartHoverIndex = -1">
                <svg
                  class="absolute inset-0 w-full h-full"
                  :viewBox="`0 0 ${CHART_W} ${CHART_H}`"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="trendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.35" />
                      <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02" />
                    </linearGradient>
                  </defs>

                  <!-- Gridlines -->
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

                  <!-- Area + line -->
                  <path :d="chartAreaPath" fill="url(#trendAreaGrad)" />
                  <path
                    :d="chartLinePath"
                    fill="none"
                    stroke="var(--accent)"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    vector-effect="non-scaling-stroke"
                  />

                  <!-- Last-day guide -->
                  <line
                    v-if="chartLastPoint"
                    :x1="chartLastPoint.x"
                    :x2="chartLastPoint.x"
                    :y1="CHART_PAD_TOP"
                    :y2="CHART_H - CHART_PAD_BOTTOM"
                    stroke="var(--accent)"
                    stroke-width="1"
                    stroke-dasharray="3 5"
                    opacity="0.45"
                    vector-effect="non-scaling-stroke"
                  />
                </svg>

                <!-- Hover hit areas -->
                <div class="absolute inset-0 flex">
                  <div
                    v-for="(day, i) in dailyTimeline"
                    :key="'hit' + i"
                    class="h-full flex-1 cursor-crosshair"
                    @mouseenter="chartHoverIndex = i"
                    @mousemove="chartHoverIndex = i"
                  ></div>
                </div>

                <!-- Last point dot -->
                <span
                  v-if="chartLastPoint && chartHoverIndex < 0"
                  class="absolute w-2 h-2 rounded-full pointer-events-none"
                  :style="{
                    left: chartLastPoint.xPct + '%',
                    top: chartLastPoint.yPct + '%',
                    transform: 'translate(-50%, -50%)',
                    backgroundColor: 'var(--accent)',
                    boxShadow: '0 0 0 3px var(--accent-soft)',
                  }"
                ></span>

                <!-- Hovered point dot -->
                <span
                  v-if="chartHoveredPoint"
                  class="absolute w-2.5 h-2.5 rounded-full pointer-events-none"
                  :style="{
                    left: chartHoveredPoint.xPct + '%',
                    top: chartHoveredPoint.yPct + '%',
                    transform: 'translate(-50%, -50%)',
                    backgroundColor: 'var(--accent)',
                    boxShadow: '0 0 0 4px var(--accent-soft)',
                  }"
                ></span>

                <!-- Tooltip -->
                <div
                  v-if="chartHoveredDay"
                  class="pointer-events-none absolute z-20 min-w-[160px] rounded-2xl px-4 py-3"
                  :style="{
                    ...chartTooltipStyle,
                    backgroundColor: 'rgba(18, 18, 20, 0.96)',
                    color: '#FFFFFF',
                    boxShadow: '0 12px 30px rgba(0, 0, 0, 0.35)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                  }"
                >
                  <p class="text-[11px] font-bold tracking-wide">{{ formatDateTooltip(chartHoveredDay.date) }}</p>
                  <div class="flex items-center justify-between gap-6 mt-2">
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
                    left: (dailyTimeline.length <= 1 ? 50 : (i / (dailyTimeline.length - 1)) * 100) + '%',
                    transform: i === 0
                      ? 'translateX(0)'
                      : i === dailyTimeline.length - 1
                        ? 'translateX(-100%)'
                        : 'translateX(-50%)',
                    color: (chartHoverIndex === i || (chartHoverIndex < 0 && i === dailyTimeline.length - 1)) ? 'var(--accent)' : 'var(--text-muted)',
                    backgroundColor: (chartHoverIndex === i || (chartHoverIndex < 0 && i === dailyTimeline.length - 1)) ? 'var(--accent-soft)' : 'transparent',
                    fontWeight: 700,
                  }"
                >{{ formatDateAxis(day.date) }}</span>
              </div>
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
            <thead :style="{ backgroundColor: 'var(--bg-badge)' }">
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

        <div class="flex items-center gap-2 px-3 py-2 rounded-lg border w-full max-w-sm mb-3"
          :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)' }">
          <Search :size="13" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <input v-model="clickLinkFilter" type="text" placeholder="按链接 ID 筛选..."
            class="flex-1 bg-transparent outline-none text-xs"
            :style="{ color: 'var(--text-primary)' }" />
        </div>

        <div class="overflow-x-auto rounded-[var(--radius-lg)] border" :style="{ borderColor: 'var(--border-card)' }">
          <table class="w-full text-left text-xs">
            <thead :style="{ backgroundColor: 'var(--bg-badge)' }">
              <tr>
                <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">ID</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">链接</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">IP 地址</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">国家</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider hidden lg:table-cell" :style="{ color: 'var(--text-muted)' }">User-Agent</th>
                <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="click in filteredClicks" :key="click.id" class="border-t transition-colors duration-150" :style="{ borderColor: 'var(--border-card)' }">
                <td class="px-4 py-2.5 font-mono tabular-nums" :style="{ color: 'var(--text-muted)' }">{{ click.id }}</td>
                <td class="px-4 py-2.5 font-semibold max-w-[120px] truncate" :style="{ color: 'var(--text-primary)' }">{{ click.link_id }}</td>
                <td class="px-4 py-2.5 font-mono text-[11px]" :style="{ color: 'var(--text-secondary)' }">{{ click.ip_address }}</td>
                <td class="px-4 py-2.5">
                  <span v-if="click.country" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
                    :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }">{{ click.country }}</span>
                  <span v-else class="text-[10px]" :style="{ color: 'var(--text-muted)' }">—</span>
                </td>
                <td class="px-4 py-2.5 hidden lg:table-cell max-w-[200px] truncate text-[10px]" :style="{ color: 'var(--text-muted)' }">
                  {{ click.user_agent?.slice(0, 60) }}{{ click.user_agent?.length > 60 ? '...' : '' }}
                </td>
                <td class="px-4 py-2.5 whitespace-nowrap" :style="{ color: 'var(--text-muted)' }">{{ formatDate(click.created_at) }}</td>
              </tr>
            </tbody>
          </table>
          <div v-if="filteredClicks.length === 0" class="px-4 py-8 text-center text-xs" :style="{ color: 'var(--text-muted)' }">
            暂无点击记录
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
                    backgroundColor: mailProvider === 'smtp' ? 'var(--bg-card)' : 'var(--bg-badge)',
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
                    backgroundColor: mailProvider === 'resend' ? 'var(--bg-card)' : 'var(--bg-badge)',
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
              <div class="flex items-center gap-3 p-3 rounded-xl" :style="{ backgroundColor: 'var(--bg-badge)' }">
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
                  <div class="flex items-center gap-1.5 p-0.5 rounded-lg w-fit" :style="{ backgroundColor: 'var(--bg-badge)' }">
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
                  <div class="flex items-center gap-1.5 p-0.5 rounded-lg w-fit" :style="{ backgroundColor: 'var(--bg-badge)' }">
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
                  <div class="flex items-center gap-1.5 p-0.5 rounded-lg w-fit" :style="{ backgroundColor: 'var(--bg-badge)' }">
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
</style>
