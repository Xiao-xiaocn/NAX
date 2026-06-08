<script setup>
import { ref, reactive, onMounted, computed, inject } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowLeft, Users, MousePointerClick, Globe, TrendingUp,
  Trash2, Shield, ShieldCheck, Crown, BarChart3, Calendar,
  RefreshCw, Search, Loader2, AlertTriangle, Layout,
  Save, EyeOff, Globe2, Lock, Settings, Bot, Check,
  Mail, Server, UserPlus, UserX, UserCog, Send,
} from '@lucide/vue'
import NavEditorTab from '../components/admin/NavEditorTab.vue'
import LinkReviewTab from '../components/admin/LinkReviewTab.vue'
import CategoryReviewTab from '../components/admin/CategoryReviewTab.vue'
import AISettingsTab from '../components/admin/AISettingsTab.vue'

const router = useRouter()
const auth = inject('auth', null)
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
const activeTab = ref('overview') // overview | nav | users | permissions | clicks
const enrichLoading = ref(false)
const enrichMessage = ref('')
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
  can_use_ai: true,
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
const showCreateUser = ref(false)
const newUser = reactive({ username: '', email: '', password: '', is_admin: false })
const creatingUser = ref(false)
const createUserToast = ref('')
const leaderboardVisibility = ref('public')
const registrationEnabled = ref(true)
const allowedEmailDomains = ref('')
const userCustomizationEnabled = ref(true)
const userHideDefaultNavEnabled = ref(true)
const searchEnabled = ref(true)
const ENV_SITE_NAME = import.meta.env.VITE_SITE_NAME || '极客全栈导航站'
const ENV_SITE_TAGLINE = import.meta.env.VITE_SITE_TAGLINE || '开发者高效资源索引'
const siteName = ref('')
const siteTagline = ref('')
const siteIcon = ref('')
const defaultTheme = ref('apple')
const faviconPriority = ref(['google', 'direct', 'favicon-im'])

function setFaviconPriority(sourceId) {
  const current = [...faviconPriority.value]
  const existingIdx = current.indexOf(sourceId)
  if (existingIdx === 0) return // Already first — cycle to bottom
  if (existingIdx > 0) {
    // Move to top
    current.splice(existingIdx, 1)
  }
  current.unshift(sourceId)
  faviconPriority.value = current
}

const faviconSourceLabels = { google: 'Google API', direct: '源站 Direct', 'favicon-im': 'Favicon.im' }
const smtpHost = ref('')
const smtpPort = ref('587')
const smtpSecure = ref(false)
const smtpUser = ref('')
const smtpPass = ref('')
const smtpFrom = ref('')
const smtpTestEmail = ref('')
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

    const [aRes, uRes, cRes, sRes] = await Promise.all([
      fetch('/api/admin/analytics', { headers }),
      fetch('/api/admin/users', { headers }),
      fetch('/api/admin/clicks?limit=100', { headers }),
      fetch('/api/admin/settings', { headers }),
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

    if (sRes.ok) {
      const sData = await sRes.json()
      const s = sData.settings || {}
      leaderboardVisibility.value = s.leaderboard_visibility || 'public'
      registrationEnabled.value = s.registration_enabled !== 'false'
      allowedEmailDomains.value = s.allowed_email_domains || ''
      userCustomizationEnabled.value = s.user_customization_enabled !== 'false'
      userHideDefaultNavEnabled.value = s.user_hide_default_nav_enabled !== 'false'
      searchEnabled.value = s.search_enabled !== 'false'
      siteName.value = s.site_name || ''
      siteTagline.value = s.site_tagline || ''
      siteIcon.value = s.site_icon || ''
      defaultTheme.value = s.default_theme || 'apple'
      if (s.favicon_priority) {
        try { faviconPriority.value = JSON.parse(s.favicon_priority) } catch {}
      }
      smtpHost.value = s.smtp_host || ''
      smtpPort.value = s.smtp_port || '587'
      smtpSecure.value = s.smtp_secure === 'true'
      smtpUser.value = s.smtp_user || ''
      smtpPass.value = s.smtp_pass || ''
      smtpFrom.value = s.smtp_from || ''
    }
  } catch (err) {
    error.value = err.message
    console.error('[AdminDashboard]', err)
  } finally {
    loading.value = false
  }
}

async function enrichCountries() {
  enrichLoading.value = true
  enrichMessage.value = ''
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch('/api/admin/analytics/enrich-countries', {
      headers: s?.token ? { Authorization: `Bearer ${s.token}` } : {},
    })
    const data = await res.json()
    enrichMessage.value = data.message
    await fetchAll()
  } catch (err) {
    enrichMessage.value = '解析失败: ' + err.message
  } finally {
    enrichLoading.value = false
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
        search_enabled: searchEnabled.value,
        site_name: siteName.value,
        site_tagline: siteTagline.value,
        site_icon: siteIcon.value,
        default_theme: defaultTheme.value,
        favicon_priority: faviconPriority.value,
        smtp_host: smtpHost.value,
        smtp_port: smtpPort.value,
        smtp_secure: smtpSecure.value,
        smtp_user: smtpUser.value,
        smtp_pass: smtpPass.value,
        smtp_from: smtpFrom.value,
      }),
    })
    if (!res.ok) throw new Error('保存失败')
    settingsToast.value = '设置已保存'
    setTimeout(() => { settingsToast.value = '' }, 2000)
  } catch (err) {
    settingsToast.value = '保存失败: ' + err.message
  } finally {
    savingSettings.value = false
  }
}

async function sendTestEmail() {
  const email = (smtpTestEmail.value || '').trim()
  if (!email) {
    smtpTestResult.value = '请输入测试邮箱地址'
    smtpTestOk.value = false
    return
  }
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
      body: JSON.stringify({ to: email }),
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
        can_use_ai: data.user.can_use_ai !== undefined ? !!data.user.can_use_ai : true,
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
      can_use_ai: perms.value.can_use_ai ? 1 : 0,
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

function formatDateShort(d) {
  if (!d) return ''
  return new Date(d).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

const maxLinkCount = computed(() => {
  if (linkStats.value.length === 0) return 1
  return linkStats.value[0]?.count || 1
})

const maxCountryCount = computed(() => {
  if (countryDist.value.length === 0) return 1
  return countryDist.value[0]?.count || 1
})

// ── 7-day trend chart computed ──
const chartData = computed(() => {
  const values = dailyTimeline.value.map(d => d.count)
  const min = values.length ? Math.min(...values) : 0
  const max = values.length ? Math.max(...values) : 0
  const range = max - min || Math.max(1, max, 1)
  const pad = range * 0.2
  const yMin = Math.max(0, min - pad)
  const yMax = max + pad
  const yRange = yMax - yMin || 2
  const n = dailyTimeline.value.length
  return { yMin, yMax, yRange, n }
})

const chartLinePoints = computed(() => {
  const { yMax } = chartData.value
  return dailyTimeline.value.map((d, i) => `${i},${(yMax - d.count).toFixed(2)}`).join(' ')
})

const chartAreaPoints = computed(() => {
  const { yMax, yRange, n } = chartData.value
  if (n === 0) return ''
  const top = dailyTimeline.value.map((d, i) => `${i},${(yMax - d.count).toFixed(2)}`).join(' ')
  return `0,${yRange.toFixed(2)} ${top} ${n - 1},${yRange.toFixed(2)}`
})

const chartViewBox = computed(() => {
  const { yRange, n } = chartData.value
  if (n <= 1) return '0 0 1 2'
  return `0 0 ${n - 1} ${yRange.toFixed(2)}`
})

onMounted(fetchAll)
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
        <div class="flex items-center gap-2">
          <button
            @click="enrichCountries"
            :disabled="enrichLoading"
            class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 disabled:opacity-50"
            :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
          >
            <RefreshCw :size="12" :stroke-width="2" :class="{ 'animate-spin': enrichLoading }" />
            IP 解析
          </button>
        </div>
      </div>

      <!-- Enrich message -->
      <div
        v-if="enrichMessage"
        class="text-xs px-3 py-2 rounded-lg"
        :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }"
      >
        {{ enrichMessage }}
      </div>

      <!-- ── Tab Navigation ── -->
      <div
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
            <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">🔗 链接点击排行</h3>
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
            <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">🌍 访问者国家/地区分布</h3>
            <div v-if="countryDist.length === 0" class="space-y-2">
              <p class="text-xs" :style="{ color: 'var(--text-muted)' }">暂无国家数据 — 点击 "IP 解析" 按钮解析访问者IP</p>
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
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">📊 7日点击趋势</h3>
            <span class="text-[10px] font-mono font-semibold" :style="{ color: 'var(--text-muted)' }">
              最高 {{ Math.round(chartData.yMax) }} · 最低 {{ Math.round(chartData.yMin) }}
            </span>
          </div>
          <div v-if="dailyTimeline.length === 0" class="text-xs" :style="{ color: 'var(--text-muted)' }">暂无数据</div>
          <div v-else>
            <!-- SVG Area + Line Chart -->
            <div class="relative h-32">
              <svg
                class="w-full h-full"
                :viewBox="chartViewBox"
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient id="trendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.25" />
                    <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.03" />
                  </linearGradient>
                </defs>
                <!-- Area fill -->
                <polygon :points="chartAreaPoints" fill="url(#trendAreaGrad)" />
                <!-- Trend line -->
                <polyline
                  :points="chartLinePoints"
                  fill="none"
                  stroke="var(--accent)"
                  stroke-width="0.12"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  vector-effect="non-scaling-stroke"
                />
              </svg>
              <!-- Value labels -->
              <div class="absolute inset-0 pointer-events-none">
                <div
                  v-for="(day, i) in dailyTimeline"
                  :key="'vallabel'+i"
                  class="absolute flex justify-center"
                  :style="{
                    left: (i / dailyTimeline.length * 100) + '%',
                    width: (100 / dailyTimeline.length) + '%',
                    bottom: ((day.count - chartData.yMin) / (chartData.yRange || 1) * 100).toFixed(2) + '%',
                  }"
                >
                  <span
                    class="text-[10px] font-mono font-bold tabular-nums leading-none"
                    :style="{ color: i === dailyTimeline.length - 1 ? 'var(--accent)' : 'var(--text-muted)' }"
                  >{{ day.count }}</span>
                </div>
              </div>
            </div>
            <!-- Date labels below chart -->
            <div class="flex gap-1.5 sm:gap-2 mt-1.5">
              <div v-for="(day, i) in dailyTimeline" :key="'date'+i" class="flex-1 flex justify-center min-w-0">
                <span
                  class="text-[9px] font-medium whitespace-nowrap px-1 py-0.5 rounded"
                  :style="{
                    color: i === dailyTimeline.length - 1 ? 'var(--accent)' : 'var(--text-muted)',
                    backgroundColor: i === dailyTimeline.length - 1 ? 'var(--accent-soft)' : 'transparent',
                    fontWeight: i === dailyTimeline.length - 1 ? '700' : '500',
                  }"
                >{{ formatDateShort(day.date) }}</span>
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
      <template v-if="activeTab === 'users'">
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
                <input v-model="newUser.is_admin" type="checkbox" class="accent-current" :disabled="creatingUser" />
                <span class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">设为管理员</span>
              </label>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <button @click="createUser" :disabled="creatingUser"
              class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
              :style="{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }">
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
      <template v-if="activeTab === 'ai'">
      <section>
        <div class="flex items-center gap-2 mb-4 mt-8">
          <Bot :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            AI 设置
          </h2>
        </div>
        <AISettingsTab />
      </section>
      </template>

      <!-- ═══════════ SETTINGS TAB ═══════════ -->
      <template v-if="activeTab === 'settings'">
      <section class="space-y-5">
        <div class="flex items-center gap-2">
          <Settings :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <h2 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            站点设置
          </h2>
        </div>

        <!-- Leaderboard -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">🏆 点击排行版</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">控制首页是否展示前8名点击排行版，及其可见范围</p>
          <div class="flex items-center gap-3 flex-wrap">
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="leaderboardVisibility" value="public" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><Globe2 :size="13" :stroke-width="1.5" /> 所有人可见</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="leaderboardVisibility" value="admin" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><Lock :size="13" :stroke-width="1.5" /> 仅管理员可见</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="leaderboardVisibility" value="off" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><EyeOff :size="13" :stroke-width="1.5" /> 关闭</span>
            </label>
          </div>
        </div>

        <!-- Registration Toggle -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">👤 用户注册</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">开启或关闭新用户注册功能。关闭后登录页面将隐藏注册入口。</p>
          <div class="flex items-center gap-3 flex-wrap">
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="registrationEnabled" :value="true" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><UserPlus :size="13" :stroke-width="1.5" /> 开启注册</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="registrationEnabled" :value="false" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><UserX :size="13" :stroke-width="1.5" /> 关闭注册</span>
            </label>
          </div>
          <div class="pt-3 border-t" :style="{ borderColor: 'var(--border-card)' }">
            <label class="text-[10px] font-bold uppercase tracking-wider block mb-1.5" :style="{ color: 'var(--text-muted)' }">允许的邮箱后缀（逗号分割，留空不限制）</label>
            <input
              v-model="allowedEmailDomains"
              type="text"
              placeholder="例如：gmail.com, qq.com, 163.com"
              class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
              :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }"
            />
            <p class="text-[10px] mt-1" :style="{ color: 'var(--text-muted)' }">
              仅当注册开关开启时生效。设置后只有匹配后缀的邮箱才能注册，留空则不限制。
            </p>
          </div>
        </div>

        <!-- User Customization: CRUD -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">✏️ 允许用户自定义分类与链接</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">控制普通用户是否可以在主页添加、编辑、删除自己的导航分类和链接。可在用户管理中为特定用户单独覆盖。</p>
          <div class="flex items-center gap-3 flex-wrap">
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="userCustomizationEnabled" :value="true" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><UserCog :size="13" :stroke-width="1.5" /> 允许</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="userCustomizationEnabled" :value="false" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><EyeOff :size="13" :stroke-width="1.5" /> 禁止</span>
            </label>
          </div>
        </div>

        <!-- User Customization: Hide Default Nav -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">🙈 允许隐藏默认导航</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">控制普通用户是否可以在偏好设置中隐藏系统默认导航链接。可在用户管理中为特定用户单独覆盖。</p>
          <div class="flex items-center gap-3 flex-wrap">
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="userHideDefaultNavEnabled" :value="true" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><Globe2 :size="13" :stroke-width="1.5" /> 允许</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="userHideDefaultNavEnabled" :value="false" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><EyeOff :size="13" :stroke-width="1.5" /> 禁止</span>
            </label>
          </div>
        </div>

        <!-- Search Toggle -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">🔍 搜索功能</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">开启：搜索框输入后回车跳转第三方搜索引擎。关闭：仅本地导航过滤，不跳转外部搜索。</p>
          <div class="flex items-center gap-3 flex-wrap">
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="searchEnabled" :value="true" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><Search :size="13" :stroke-width="1.5" /> 开启第三方搜索</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input v-model="searchEnabled" :value="false" type="radio" class="accent-current" />
              <span class="flex items-center gap-1.5 text-xs font-semibold" :style="{ color: 'var(--text-primary)' }"><EyeOff :size="13" :stroke-width="1.5" /> 仅本地过滤</span>
            </label>
          </div>
        </div>

        <!-- Site Branding -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">🏷️ 站点品牌</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">自定义站点名称、标签和图标，将显示在浏览器标签页、邮件模板等位置。</p>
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

        <!-- Favicon Priority -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">🖼️ 图标解析顺序</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">设置获取网站图标的优先级顺序。Google API 最快但可能被墙；Direct 从源站获取最准确；Favicon.im 国内可用。</p>
          <div class="flex items-center gap-2 flex-wrap">
            <template v-for="(src, idx) in faviconPriority" :key="idx">
              <span class="text-[10px] font-bold tracking-wider px-2 py-1 rounded border select-none"
                :style="{
                  backgroundColor: idx === 0 ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                  color: idx === 0 ? 'var(--accent)' : 'var(--text-secondary)',
                  borderColor: idx === 0 ? 'var(--accent)' : 'var(--border-card)',
                }">
                {{ faviconSourceLabels[src] }}
              </span>
              <span v-if="idx < 2" class="text-[10px]" :style="{ color: 'var(--text-muted)' }">→</span>
            </template>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            <button
              v-for="src in ['google', 'direct', 'favicon-im']" :key="src"
              @click="setFaviconPriority(src)"
              class="px-2.5 py-1 text-[10px] font-bold rounded border cursor-pointer transition-all duration-150"
              :style="{
                backgroundColor: faviconPriority[0] === src ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                color: faviconPriority.includes(src) ? 'var(--accent)' : 'var(--text-muted)',
                borderColor: faviconPriority.includes(src) ? 'var(--accent)' : 'var(--border-card)',
              }"
            >
              {{ faviconSourceLabels[src] }}
              <span v-if="faviconPriority.includes(src)" class="ml-1">#{{ faviconPriority.indexOf(src) + 1 }}</span>
            </button>
          </div>
          <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">点击按钮调整顺序：第一个被点击的排最高优先，依此类推。</p>
        </div>

        <!-- Default Theme -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">🎨 默认主题</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">新用户首次访问时使用的默认主题外观。</p>
          <div class="flex items-center gap-3 flex-wrap">
            <label v-for="t in [{id:'apple',label:'Apple 极简'},{id:'obsidian',label:'暗黑钛金'},{id:'glass',label:'奢华玻璃'},{id:'brutal',label:'新残酷主义'}]" :key="t.id"
              class="flex items-center gap-2 cursor-pointer">
              <input v-model="defaultTheme" :value="t.id" type="radio" class="accent-current" />
              <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">{{ t.label }}</span>
            </label>
          </div>
        </div>

        <!-- SMTP Config -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">📧 邮件发送服务 (SMTP)</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">配置邮件服务器以发送验证码。留空则使用 .env 环境变量或开发模式（控制台输出验证码）。</p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">SMTP 主机</label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <Server :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input v-model="smtpHost" type="text" placeholder="smtp.example.com"
                  class="w-full pl-8 pr-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                  :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
              </div>
            </div>
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">端口</label>
              <input v-model="smtpPort" type="text" placeholder="587"
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
            </div>
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">用户名</label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <Mail :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input v-model="smtpUser" type="text" placeholder="user@example.com"
                  class="w-full pl-8 pr-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                  :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
              </div>
            </div>
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">密码</label>
              <input v-model="smtpPass" type="password" placeholder="SMTP 授权密码"
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
            </div>
            <div class="space-y-1.5 sm:col-span-2">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">发件人地址</label>
              <input v-model="smtpFrom" type="text" placeholder='noreply@example.com'
                class="w-full px-3 py-2 text-xs font-medium border outline-none rounded-md transition-all duration-200"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border-input)' }" />
              <p class="text-[10px] mt-1" :style="{ color: 'var(--text-muted)' }">留空则自动使用SMTP用户名作为发件人地址</p>
            </div>
            <div class="sm:col-span-2">
              <label class="flex items-center gap-2 cursor-pointer">
                <input v-model="smtpSecure" type="checkbox" class="accent-current" />
                <span class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">使用 SSL/TLS 加密连接 (secure)</span>
              </label>
            </div>
          </div>
        </div>

        <!-- SMTP Test -->
        <div class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">🧪 测试邮件发送</h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">修改 SMTP 配置后，先保存设置，再发送测试邮件验证配置是否正确。</p>
          <div class="flex items-center gap-3 flex-wrap">
            <div class="flex items-center gap-2 px-3 py-2 rounded-lg border flex-1 min-w-[200px]"
              :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)' }">
              <Mail :size="13" :stroke-width="1.5" :color="'var(--text-muted)'" />
              <input
                v-model="smtpTestEmail"
                type="text"
                placeholder="输入接收测试邮件的邮箱地址"
                class="flex-1 bg-transparent outline-none text-xs"
                :style="{ color: 'var(--text-primary)' }"
              />
            </div>
            <button
              @click="sendTestEmail"
              :disabled="smtpTestSending"
              class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
              :style="{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
            >
              <Send v-if="!smtpTestSending" :size="12" :stroke-width="2" />
              <Loader2 v-else :size="12" :stroke-width="2" class="animate-spin" />
              {{ smtpTestSending ? '发送中...' : '发送测试邮件' }}
            </button>
          </div>
          <div
            v-if="smtpTestResult"
            class="text-xs px-3 py-2.5 rounded-lg font-semibold"
            :style="{
              backgroundColor: smtpTestOk ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)',
              color: smtpTestOk ? '#22C55E' : '#EF4444',
            }"
          >
            {{ smtpTestResult }}
          </div>
        </div>

        <!-- Save button -->
        <div class="flex items-center gap-3">
          <button @click="saveAllSettings" :disabled="savingSettings"
            class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
            :style="{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }">
            <Save :size="12" :stroke-width="2" />
            {{ savingSettings ? '保存中...' : '保存所有设置' }}
          </button>
          <span v-if="settingsToast" class="text-[11px] font-semibold" :style="{ color: settingsToast.includes('失败') ? '#EF4444' : '#22C55E' }">{{ settingsToast }}</span>
        </div>
      </section>
      </template>

      <!-- ═══════════ PERMISSIONS MODAL ═══════════ -->
      <Teleport to="body">
        <div
          v-if="showPermsModal"
          class="fixed inset-0 z-50 flex items-center justify-center p-4"
          @click.self="closePermsModal"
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
                  <input v-model="perms.is_admin" type="checkbox" class="accent-current" />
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
                <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">允许该用户在偏好设置中隐藏系统默认导航链接</p>
              </div>

              <!-- AI permission -->
              <div class="space-y-2">
                <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">AI 功能</label>
                <label class="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer border transition-all duration-150"
                  :style="{
                    backgroundColor: perms.can_use_ai ? 'var(--accent-soft)' : 'var(--bg-input)',
                    borderColor: perms.can_use_ai ? 'var(--accent)' : 'var(--border-input)',
                  }"
                >
                  <input v-model="perms.can_use_ai" type="checkbox" class="accent-current" />
                  <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许使用 AI 补全功能</span>
                </label>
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
                :style="{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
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
