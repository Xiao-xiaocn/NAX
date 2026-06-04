<script setup>
import { ref, onMounted, computed, inject } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowLeft, Users, MousePointerClick, Globe, TrendingUp,
  Trash2, Shield, Crown, BarChart3, Calendar, Clock,
  RefreshCw, Search, Loader2, AlertTriangle, Layout,
} from '@lucide/vue'
import NavEditorTab from '../components/admin/NavEditorTab.vue'

const router = useRouter()
const auth = inject('auth', null)

// ── State ──────────────────────────────────────
const analytics = ref(null)
const users = ref([])
const clicks = ref([])
const loading = ref(true)
const error = ref('')
const enrichLoading = ref(false)
const enrichMessage = ref('')
const activeTab = ref('overview') // overview | users | clicks
const userSearch = ref('')
const clickLinkFilter = ref('')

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

const filteredClicks = computed(() => clicks.value)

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

    const [aRes, uRes, cRes] = await Promise.all([
      fetch('/api/admin/analytics', { headers }),
      fetch('/api/admin/users', { headers }),
      fetch('/api/admin/clicks?limit=100', { headers }),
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
    // Refresh analytics to get updated country data
    await fetchAll()
  } catch (err) {
    enrichMessage.value = '解析失败: ' + err.message
  } finally {
    enrichLoading.value = false
  }
}

async function deleteUser(id, username) {
  if (!confirm(`确认删除用户 "${username}"？此操作不可撤销。`)) return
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

async function promoteUser(id) {
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch(`/api/admin/users/${id}/promote`, {
      method: 'POST',
      headers: s?.token ? { Authorization: `Bearer ${s.token}` } : {},
    })
    if (!res.ok) {
      const data = await res.json()
      alert(data.error || '操作失败')
      return
    }
    // Update local state
    const user = users.value.find((u) => u.id === id)
    if (user) user.is_admin = 1
  } catch (err) {
    alert('操作失败: ' + err.message)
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

// Bar width helper for link stats
const maxLinkCount = computed(() => {
  if (linkStats.value.length === 0) return 1
  return linkStats.value[0]?.count || 1
})

const maxCountryCount = computed(() => {
  if (countryDist.value.length === 0) return 1
  return countryDist.value[0]?.count || 1
})

const maxDailyCount = computed(() => {
  let max = 1
  for (const d of dailyTimeline.value) {
    if (d.count > max) max = d.count
  }
  return max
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
        :style="{
          backgroundColor: 'var(--btn-secondary-bg)',
          color: 'var(--btn-secondary-text)',
        }"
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
            :style="{
              backgroundColor: 'var(--btn-secondary-bg)',
              color: 'var(--btn-secondary-text)',
            }"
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
        :style="{
          backgroundColor: 'var(--accent-soft)',
          color: 'var(--accent)',
        }"
      >
        {{ enrichMessage }}
      </div>

      <!-- ── Tab Navigation ── -->
      <div class="flex items-center gap-1 p-1 rounded-xl w-fit" :style="{ backgroundColor: 'var(--bg-badge)' }">
        <button
          v-for="tab in [
            { id: 'overview', label: '概览', icon: BarChart3 },
            { id: 'nav', label: '导航编辑', icon: Layout },
            { id: 'users', label: '用户', icon: Users },
            { id: 'clicks', label: '点击记录', icon: MousePointerClick },
          ]"
          :key="tab.id"
          @click="activeTab = tab.id"
          class="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all duration-200 cursor-pointer"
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

      <!-- ═══════ NAV EDITOR TAB ═══════ -->
      <template v-if="activeTab === 'nav'">
        <NavEditorTab />
      </template>

      <!-- ═══════ OVERVIEW TAB ═══════ -->
      <template v-if="activeTab === 'overview'">
        <!-- ── Stats Cards ── -->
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
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <div class="flex items-center gap-2 mb-2">
              <component :is="stat.icon" :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
              <span class="text-[10px] font-semibold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
                {{ stat.label }}
              </span>
            </div>
            <p class="text-2xl font-black tabular-nums" :style="{ color: 'var(--text-primary)' }">
              {{ stat.value }}
            </p>
          </div>
        </div>

        <!-- ── Charts Grid ── -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <!-- Link ranking -->
          <div
            class="p-5 rounded-[var(--radius-lg)] border space-y-4"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
              🔗 链接点击排行
            </h3>
            <div v-if="linkStats.length === 0" class="text-xs" :style="{ color: 'var(--text-muted)' }">
              暂无点击数据
            </div>
            <div v-else class="space-y-2.5">
              <div
                v-for="(item, i) in linkStats.slice(0, 15)"
                :key="item.link_id"
                class="flex items-center gap-3"
              >
                <span class="w-5 text-right text-[10px] font-mono font-bold tabular-nums" :style="{ color: i < 3 ? 'var(--accent)' : 'var(--text-muted)' }">
                  #{{ i + 1 }}
                </span>
                <span class="text-xs font-medium truncate flex-1 min-w-0" :style="{ color: 'var(--text-primary)' }">
                  {{ item.link_id }}
                </span>
                <div class="flex-1 max-w-[120px] h-5 rounded-md relative overflow-hidden" :style="{ backgroundColor: 'var(--bg-badge)' }">
                  <div
                    class="absolute inset-y-0 left-0 rounded-md transition-all duration-500"
                    :style="{
                      width: Math.round((item.count / maxLinkCount) * 100) + '%',
                      backgroundColor: i < 3 ? 'var(--accent)' : 'var(--text-muted)',
                      opacity: i < 3 ? 0.8 : 0.35,
                    }"
                  ></div>
                </div>
                <span class="text-[11px] font-mono font-bold tabular-nums w-12 text-right" :style="{ color: 'var(--text-secondary)' }">
                  {{ item.count }}
                </span>
              </div>
            </div>
          </div>

          <!-- Country distribution -->
          <div
            class="p-5 rounded-[var(--radius-lg)] border space-y-4"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
              🌍 访问者国家/地区分布
            </h3>
            <div v-if="countryDist.length === 0" class="space-y-2">
              <p class="text-xs" :style="{ color: 'var(--text-muted)' }">
                暂无国家数据 — 点击 "IP 解析" 按钮解析访问者IP
              </p>
            </div>
            <div v-else class="space-y-2.5">
              <div
                v-for="(item, i) in countryDist"
                :key="item.country"
                class="flex items-center gap-3"
              >
                <span class="text-xs font-medium truncate w-20" :style="{ color: 'var(--text-primary)' }">
                  {{ item.country }}
                </span>
                <div class="flex-1 h-5 rounded-md relative overflow-hidden" :style="{ backgroundColor: 'var(--bg-badge)' }">
                  <div
                    class="absolute inset-y-0 left-0 rounded-md transition-all duration-500"
                    :style="{
                      width: Math.round((item.count / maxCountryCount) * 100) + '%',
                      backgroundColor: 'var(--accent)',
                      opacity: 0.15 + (i < 5 ? 0.55 - i * 0.08 : 0.08),
                    }"
                  ></div>
                </div>
                <span class="text-[11px] font-mono font-bold tabular-nums w-12 text-right" :style="{ color: 'var(--text-secondary)' }">
                  {{ item.count }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- ── Daily Timeline ── -->
        <div
          class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-card)',
            boxShadow: 'var(--shadow-card)',
          }"
        >
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
            📊 7日点击趋势
          </h3>
          <div v-if="dailyTimeline.length === 0" class="text-xs" :style="{ color: 'var(--text-muted)' }">
            暂无数据
          </div>
          <div v-else class="flex items-end gap-1.5 sm:gap-2 h-32">
            <div
              v-for="(day, i) in dailyTimeline"
              :key="day.date"
              class="flex-1 flex flex-col items-center gap-1.5 min-w-0"
            >
              <span class="text-[10px] font-mono tabular-nums font-semibold" :style="{ color: day.count > 0 ? 'var(--text-secondary)' : 'var(--text-muted)' }">
                {{ day.count }}
              </span>
              <div
                class="w-full rounded-t-md transition-all duration-500 min-h-[2px]"
                :style="{
                  height: Math.max(2, Math.round((day.count / maxDailyCount) * 100)) + '%',
                  backgroundColor: day.count > 0 ? 'var(--accent)' : 'var(--border-color)',
                  opacity: day.count > 0 ? 0.7 : 0.3,
                }"
              ></div>
              <span class="text-[9px] font-medium whitespace-nowrap" :style="{ color: 'var(--text-muted)' }">
                {{ formatDateShort(day.date) }}
              </span>
            </div>
          </div>
        </div>
      </template>

      <!-- ═══════ USERS TAB ═══════ -->
      <template v-if="activeTab === 'users'">
        <!-- Search -->
        <div class="flex items-center gap-2 px-3 py-2 rounded-lg border w-full max-w-sm"
          :style="{
            backgroundColor: 'var(--bg-input)',
            borderColor: 'var(--border-input)',
          }"
        >
          <Search :size="13" :stroke-width="1.5" :color="'var(--text-muted)'" />
          <input
            v-model="userSearch"
            type="text"
            placeholder="搜索用户名或邮箱..."
            class="flex-1 bg-transparent outline-none text-xs"
            :style="{ color: 'var(--text-primary)' }"
          />
        </div>

        <!-- Users table -->
        <div class="overflow-x-auto rounded-[var(--radius-lg)] border"
          :style="{ borderColor: 'var(--border-card)' }"
        >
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
              <tr
                v-for="user in filteredUsers"
                :key="user.id"
                class="border-t transition-colors duration-150"
                :style="{ borderColor: 'var(--border-card)' }"
              >
                <td class="px-4 py-3 font-mono tabular-nums" :style="{ color: 'var(--text-muted)' }">{{ user.id }}</td>
                <td class="px-4 py-3 font-semibold" :style="{ color: 'var(--text-primary)' }">{{ user.username }}</td>
                <td class="px-4 py-3 hidden sm:table-cell" :style="{ color: 'var(--text-secondary)' }">{{ user.email }}</td>
                <td class="px-4 py-3 hidden md:table-cell">
                  <span
                    class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold"
                    :style="{
                      backgroundColor: user.is_admin ? 'var(--accent-soft)' : 'var(--bg-badge)',
                      color: user.is_admin ? 'var(--accent)' : 'var(--text-muted)',
                    }"
                  >
                    <Crown v-if="user.is_admin" :size="10" :stroke-width="2" />
                    {{ user.is_admin ? '管理员' : '用户' }}
                  </span>
                </td>
                <td class="px-4 py-3 hidden md:table-cell" :style="{ color: 'var(--text-muted)' }">
                  {{ formatDate(user.created_at) }}
                </td>
                <td class="px-4 py-3 text-right">
                  <div class="flex items-center justify-end gap-1">
                    <button
                      v-if="!user.is_admin"
                      @click="promoteUser(user.id)"
                      class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
                      :style="{ color: 'var(--accent)' }"
                      :aria-label="`提升 ${user.username} 为管理员`"
                      title="提升为管理员"
                    >
                      <Shield :size="14" :stroke-width="1.5" />
                    </button>
                    <button
                      @click="deleteUser(user.id, user.username)"
                      class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
                      :style="{ color: '#EF4444' }"
                      :aria-label="`删除 ${user.username}`"
                      title="删除用户"
                    >
                      <Trash2 :size="14" :stroke-width="1.5" />
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div
            v-if="filteredUsers.length === 0"
            class="px-4 py-8 text-center text-xs"
            :style="{ color: 'var(--text-muted)' }"
          >
            {{ userSearch ? '无匹配用户' : '暂无用户' }}
          </div>
        </div>
      </template>

      <!-- ═══════ CLICKS TAB ═══════ -->
      <template v-if="activeTab === 'clicks'">
        <div class="overflow-x-auto rounded-[var(--radius-lg)] border"
          :style="{ borderColor: 'var(--border-card)' }"
        >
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
              <tr
                v-for="click in filteredClicks"
                :key="click.id"
                class="border-t transition-colors duration-150"
                :style="{ borderColor: 'var(--border-card)' }"
              >
                <td class="px-4 py-2.5 font-mono tabular-nums" :style="{ color: 'var(--text-muted)' }">{{ click.id }}</td>
                <td class="px-4 py-2.5 font-semibold max-w-[120px] truncate" :style="{ color: 'var(--text-primary)' }">
                  {{ click.link_id }}
                </td>
                <td class="px-4 py-2.5 font-mono text-[11px]" :style="{ color: 'var(--text-secondary)' }">
                  {{ click.ip_address }}
                </td>
                <td class="px-4 py-2.5">
                  <span
                    v-if="click.country"
                    class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
                    :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }"
                  >
                    {{ click.country }}
                  </span>
                  <span v-else class="text-[10px]" :style="{ color: 'var(--text-muted)' }">—</span>
                </td>
                <td class="px-4 py-2.5 hidden lg:table-cell max-w-[200px] truncate text-[10px]" :style="{ color: 'var(--text-muted)' }">
                  {{ click.user_agent?.slice(0, 60) }}{{ click.user_agent?.length > 60 ? '...' : '' }}
                </td>
                <td class="px-4 py-2.5 whitespace-nowrap" :style="{ color: 'var(--text-muted)' }">
                  {{ formatDate(click.created_at) }}
                </td>
              </tr>
            </tbody>
          </table>
          <div
            v-if="filteredClicks.length === 0"
            class="px-4 py-8 text-center text-xs"
            :style="{ color: 'var(--text-muted)' }"
          >
            暂无点击记录
          </div>
        </div>
      </template>
    </template>
  </div>
</template>
