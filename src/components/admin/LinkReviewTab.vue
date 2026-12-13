<script setup>
import { ref, computed, onMounted } from 'vue'
import {
  Shield, ShieldCheck, AlertTriangle, Ban,
  Check, X, ExternalLink, User, Search, Loader2, RefreshCw,
} from '@lucide/vue'

const links = ref([])
const statusCounts = ref({ pending: 0, approved: 0, rejected: 0, banned: 0 })
const loading = ref(false)
const error = ref('')
const toast = ref('')
const toastType = ref('success')

// Filters
const statusFilter = ref('pending')
const userSearch = ref('')

// Modals
const reasonModal = ref(null) // { linkId, action: 'reject'|'ban' }
const reasonText = ref('')

function safeUrl(url) {
  return /^https?:\/\//i.test(url) ? url : '#'
}

// ── Auth headers ──────────────────────────────────
function getAuthHeaders() {
  try {
    const s = JSON.parse(localStorage.getItem('nax-session') || 'null')
    return s?.token ? { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json' } : {}
  } catch {
    return {}
  }
}

// ── Fetch ────────────────────────────────────────
async function fetchReviewLinks() {
  loading.value = true
  error.value = ''
  try {
    const params = new URLSearchParams()
    if (statusFilter.value && statusFilter.value !== 'all') {
      params.set('status', statusFilter.value)
    }
    if (userSearch.value.trim()) {
      params.set('user_id', userSearch.value.trim())
    }

    const res = await fetch(`/api/admin/links/review?${params.toString()}`, {
      headers: getAuthHeaders(),
    })

    if (res.status === 401 || res.status === 403) {
      error.value = '需要管理员权限'
      loading.value = false
      return
    }
    if (!res.ok) throw new Error('获取审核列表失败')

    const data = await res.json()
    links.value = data.links || []

    // Only set statusCounts from unfiltered fetch
    if (!statusFilter.value || statusFilter.value === 'all') {
      statusCounts.value = data.statusCounts || { pending: 0, approved: 0, rejected: 0, banned: 0 }
    }
  } catch (err) {
    error.value = err.message
    console.error('[LinkReviewTab]', err)
  } finally {
    loading.value = false
  }
}

// ── Actions ──────────────────────────────────────
async function doReview(linkId, action, reason) {
  try {
    const res = await fetch(`/api/admin/links/review/${encodeURIComponent(linkId)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ action, reason: reason || undefined }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || '操作失败')

    const labels = { approve: '已批准', reject: '已打回', ban: '已封禁' }
    showToast(data.message || `链接${labels[action]}`, 'success')
    await fetchReviewLinks()
  } catch (err) {
    showToast(err.message, 'error')
  }
}

function openReasonModal(linkId, action) {
  reasonModal.value = { linkId, action }
  reasonText.value = ''
}

function closeReasonModal() {
  reasonModal.value = null
  reasonText.value = ''
}

function confirmReasonAction() {
  if (reasonModal.value) {
    doReview(reasonModal.value.linkId, reasonModal.value.action, reasonText.value.trim() || null)
    closeReasonModal()
  }
}

// ── Toast ────────────────────────────────────────
let toastTimer = null
function showToast(msg, type = 'success') {
  toast.value = msg
  toastType.value = type
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 3000)
}

// ── Helpers ──────────────────────────────────────
function formatDate(d) {
  if (!d) return ''
  return new Date(d).toLocaleString('zh-CN', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function statusBadge(status) {
  const map = {
    pending: { label: '待审核', icon: Shield, color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
    approved: { label: '已通过', icon: ShieldCheck, color: '#22C55E', bg: 'rgba(34,197,94,0.12)' },
    rejected: { label: '已打回', icon: AlertTriangle, color: '#EF4444', bg: 'rgba(239,68,68,0.12)' },
    banned: { label: '已封禁', icon: Ban, color: '#DC2626', bg: 'rgba(220,38,38,0.12)' },
  }
  return map[status] || { label: status, icon: Shield, color: 'var(--text-muted)', bg: 'var(--bg-badge)' }
}

function visibilityBadge(value) {
  const v = Number(value) || 0
  if (v === 1) return { label: '所有人', color: '#22C55E', bg: 'rgba(34,197,94,0.12)' }
  if (v === 2) return { label: '登录可见', color: '#6B9FFF', bg: 'rgba(107,159,255,0.12)' }
  return { label: '仅自己', color: 'var(--text-muted)', bg: 'var(--bg-badge)' }
}

const statusTabs = [
  { key: 'all', label: '全部', icon: null },
  { key: 'pending', label: '待审核', icon: Shield },
  { key: 'approved', label: '已通过', icon: ShieldCheck },
  { key: 'rejected', label: '已打回', icon: AlertTriangle },
  { key: 'banned', label: '已封禁', icon: Ban },
]

const filteredLinks = computed(() => links.value)

onMounted(fetchReviewLinks)
</script>

<template>
  <div class="mt-6 space-y-6">
    <!-- ═══ Toast ═══ -->
    <div
      v-if="toast"
      class="fixed top-4 right-4 z-50 px-4 py-2.5 rounded-lg text-xs font-bold shadow-lg transition-all duration-300"
      :style="{
        backgroundColor: toastType === 'success' ? '#22C55E' : '#EF4444',
        color: '#fff',
      }"
    >
      {{ toast }}
    </div>

    <!-- ═══ Status Tabs ═══ -->
    <div class="flex items-center gap-1 p-1 rounded-xl w-fit" :style="{ backgroundColor: 'var(--admin-chrome)' }">
      <button
        v-for="tab in statusTabs"
        :key="tab.key"
        @click="statusFilter = tab.key; fetchReviewLinks()"
        class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 cursor-pointer"
        :style="{
          backgroundColor: statusFilter === tab.key ? 'var(--bg-card)' : 'transparent',
          color: statusFilter === tab.key ? 'var(--text-primary)' : 'var(--text-muted)',
          boxShadow: statusFilter === tab.key ? 'var(--shadow-card)' : 'none',
        }"
      >
        <component v-if="tab.icon" :is="tab.icon" :size="12" :stroke-width="1.5" />
        {{ tab.label }}
      </button>
    </div>

    <!-- ═══ Toolbar ═══ -->
    <div class="flex items-center gap-3 flex-wrap">
      <button
        @click="fetchReviewLinks"
        :disabled="loading"
        class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 disabled:opacity-50"
        :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
      >
        <RefreshCw :size="12" :stroke-width="2" :class="{ 'animate-spin': loading }" />
        刷新
      </button>
    </div>

    <!-- ═══ Loading ═══ -->
    <div v-if="loading" class="flex items-center justify-center py-12 gap-3">
      <Loader2 :size="18" :stroke-width="1.5" class="animate-spin" :color="'var(--text-muted)'" />
      <span class="text-xs" :style="{ color: 'var(--text-muted)' }">加载审核列表...</span>
    </div>

    <!-- ═══ Error ═══ -->
    <div v-else-if="error" class="flex flex-col items-center gap-3 py-12">
      <AlertTriangle :size="24" :stroke-width="1.5" :color="'var(--text-muted)'" />
      <span class="text-xs font-semibold" :style="{ color: 'var(--text-secondary)' }">{{ error }}</span>
    </div>

    <!-- ═══ Link Table ═══ -->
    <div v-else class="overflow-x-auto rounded-[var(--radius-lg)] border" :style="{ borderColor: 'var(--border-card)' }">
      <table class="w-full text-left text-xs">
        <thead :style="{ backgroundColor: 'var(--admin-chrome)' }">
          <tr>
            <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">链接</th>
            <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">分类</th>
            <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">创建者</th>
            <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">状态</th>
            <th class="px-4 py-3 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">可见范围</th>
            <th class="px-4 py-3 font-bold uppercase tracking-wider hidden md:table-cell" :style="{ color: 'var(--text-muted)' }">创建时间</th>
            <th class="px-4 py-3 font-bold uppercase tracking-wider text-right" :style="{ color: 'var(--text-muted)' }">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="link in filteredLinks"
            :key="link.id"
            class="border-t transition-colors duration-150"
            :style="{ borderColor: 'var(--border-card)' }"
          >
            <!-- Link info -->
            <td class="px-4 py-3">
              <div class="max-w-[200px]">
                <div class="flex items-center gap-1.5">
                  <span class="font-semibold truncate" :style="{ color: 'var(--text-primary)' }">{{ link.title }}</span>
                  <a
                    :href="safeUrl(link.url)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="shrink-0 p-0.5 rounded hover:opacity-70 transition-opacity"
                    :style="{ color: 'var(--text-muted)' }"
                    @click.stop
                  >
                    <ExternalLink :size="10" :stroke-width="1.5" />
                  </a>
                </div>
                <p class="text-[10px] truncate mt-0.5" :style="{ color: 'var(--text-muted)' }">{{ link.url }}</p>
                <p v-if="link.review_reason" class="text-[10px] truncate mt-0.5 font-medium" :style="{ color: '#EF4444' }">
                  原因: {{ link.review_reason }}
                </p>
              </div>
            </td>

            <!-- Category -->
            <td class="px-4 py-3">
              <span
                class="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold"
                :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-muted)' }"
              >
                {{ link.category_id || link.category || '—' }}
              </span>
            </td>

            <!-- Owner -->
            <td class="px-4 py-3">
              <div class="flex items-center gap-1">
                <User :size="10" :stroke-width="1.5" :color="'var(--text-muted)'" />
                <span :style="{ color: 'var(--text-secondary)' }">
                  {{ link.owner_username || '系统' }}
                </span>
              </div>
            </td>

            <!-- Status -->
            <td class="px-4 py-3">
              <span
                class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold"
                :style="{
                  backgroundColor: statusBadge(link.review_status).bg,
                  color: statusBadge(link.review_status).color,
                }"
              >
                <component :is="statusBadge(link.review_status).icon" :size="10" :stroke-width="2" />
                {{ statusBadge(link.review_status).label }}
              </span>
            </td>

            <!-- Visibility -->
            <td class="px-4 py-3">
              <span
                class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold"
                :style="{
                  backgroundColor: visibilityBadge(link.is_public).bg,
                  color: visibilityBadge(link.is_public).color,
                }"
              >
                {{ visibilityBadge(link.is_public).label }}
              </span>
            </td>

            <!-- Created at -->
            <td class="px-4 py-3 hidden md:table-cell" :style="{ color: 'var(--text-muted)' }">
              {{ formatDate(link.created_at) }}
            </td>

            <!-- Actions -->
            <td class="px-4 py-3 text-right">
              <div class="flex items-center justify-end gap-1">
                <!-- Approve (only pending links) -->
                <button
                  v-if="link.review_status === 'pending'"
                  @click="doReview(link.id, 'approve')"
                  class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
                  :style="{ color: '#22C55E' }"
                  :title="`批准 ${link.title}`"
                >
                  <Check :size="14" :stroke-width="2" />
                </button>

                <!-- Reject -->
                <button
                  v-if="link.review_status !== 'rejected'"
                  @click="openReasonModal(link.id, 'reject')"
                  class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
                  :style="{ color: '#F59E0B' }"
                  :title="`打回 ${link.title}`"
                >
                  <X :size="14" :stroke-width="2" />
                </button>

                <!-- Ban -->
                <button
                  v-if="link.review_status !== 'banned'"
                  @click="openReasonModal(link.id, 'ban')"
                  class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
                  :style="{ color: '#DC2626' }"
                  :title="`封禁 ${link.title}`"
                >
                  <Ban :size="14" :stroke-width="2" />
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <div
        v-if="filteredLinks.length === 0"
        class="px-4 py-10 text-center text-xs"
        :style="{ color: 'var(--text-muted)' }"
      >
        暂无{{ statusFilter === 'all' ? '' : statusTabs.find(t => t.key === statusFilter)?.label || '' }}链接
      </div>
    </div>

    <!-- ═══ Reason Modal ═══ -->
    <Teleport to="body">
      <template v-if="reasonModal">
        <!-- Backdrop -->
        <div
          class="fixed inset-0 z-50"
          style="background-color: rgba(0,0,0,0.45); backdrop-filter: blur(4px);"
          @click="closeReasonModal"
        ></div>

        <!-- Modal -->
        <div
          class="fixed top-1/2 left-1/2 z-50 p-6 rounded-[var(--radius-lg)] border shadow-2xl w-[400px] max-w-[90vw] space-y-4"
          style="transform: translate(-50%, -50%); background-color: var(--bg-card); border-color: var(--border-card);"
        >
          <h3 class="text-sm font-black" :style="{ color: 'var(--text-primary)' }">
            {{ reasonModal.action === 'reject' ? '打回链接' : '封禁链接' }}
          </h3>

          <p class="text-xs" :style="{ color: 'var(--text-muted)' }">
            {{ reasonModal.action === 'reject' ? '请输入打回原因（可选），用户可见此原因。' : '请输入封禁原因（可选），用户可见此原因。' }}
          </p>

          <textarea
            v-model="reasonText"
            rows="3"
            :placeholder="reasonModal.action === 'reject' ? '例如：描述不准确，请修改后重新提交' : '例如：违规内容，永久封禁'"
            class="w-full px-3 py-2 text-xs border outline-none rounded-md resize-none transition-all duration-200"
            :style="{
              backgroundColor: 'var(--bg-input)',
              color: 'var(--text-primary)',
              borderColor: 'var(--border-input)',
            }"
          ></textarea>

          <div class="flex items-center gap-2 justify-end">
            <button
              @click="closeReasonModal"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
              :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
            >
              取消
            </button>
            <button
              @click="confirmReasonAction"
              class="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200"
              :style="{
                backgroundColor: reasonModal.action === 'reject' ? '#F59E0B' : '#DC2626',
                color: '#fff',
              }"
            >
              确认{{ reasonModal.action === 'reject' ? '打回' : '封禁' }}
            </button>
          </div>
        </div>
      </template>
    </Teleport>
  </div>
</template>
