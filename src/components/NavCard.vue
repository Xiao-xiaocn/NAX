<script setup>
import { computed, inject, ref, onUnmounted } from 'vue'
import {
  ArrowUpRight, MousePointerClick, Pencil, Trash2,
  User, Calendar, Tag, Globe, Lock, Users, Shield, AlertTriangle, Ban,
  Copy, Flag, X, Check, Info,
} from '@lucide/vue'
import IconRenderer from './admin/IconRenderer.vue'
import { useNavData } from '../composables/useNavData'

const props = defineProps({
  link: { type: Object, required: true },
  editMode: { type: Boolean, default: false },
  isOwner: { type: Boolean, default: false },
})

const emit = defineEmits(['edit', 'delete'])

const clicks = inject('clicks', null)
const auth = inject('auth', null)
const { customizationEnabled } = useNavData()

// Reactive ownership check — computed directly from injected auth
// Handles both user-owned links (user_id matches) and system defaults (super admin)
const isOwnerReactive = computed(() => {
  const uid = auth?.currentUserId?.value
  if (!uid) return false
  // User's own link
  if (props.link.user_id == uid) return true
  // Super admin can edit system default links
  if (props.link.user_id === null && auth?.isSuperAdmin?.value) return true
  return false
})

// Can this user edit/delete links at all?
const canCustomize = computed(() => {
  const override = auth?.canCustomize?.value
  if (override === 1) return true
  if (override === 0) return false
  return customizationEnabled.value
})

// Owner + customization permission (super admins bypass the global switch)
const canModify = computed(() => {
  if (!auth?.isLoggedIn?.value) return false
  if (!(props.isOwner || isOwnerReactive.value)) return false
  return !!auth?.isSuperAdmin?.value || canCustomize.value
})

const safeUrl = computed(() => {
  const u = props.link.url
  if (!u) return '#'
  return /^https?:\/\//i.test(u) ? u : '#'
})

const clickCount = computed(() => {
  if (!clicks) return props.link.clicks || ''
  return clicks.getFormattedClicks(props.link.id)
})

const visibilityMeta = computed(() => {
  const v = Number(props.link.is_public) || 0
  if (v === 1) return { icon: Globe, label: '所有人可见' }
  if (v === 2) return { icon: Users, label: '登录可见' }
  return { icon: Lock, label: '仅自己可见' }
})

function handleClick() {
  if (clicks) {
    clicks.recordClick(props.link.id)
  }
}

// ── Module-level singleton context menu ──────────────
// Shared across ALL NavCard instances so only one menu can exist
const activeContextMenu = ref(null) // { linkId, x, y } or null
const contextMenuStyle = ref({})
const keepContextOpen = ref(false)
let contextCloseTimer = null
const contextMenuLinkId = ref(null) // which link's menu is open

// Per-instance toast state
const reportToast = ref('')
const toastIsError = ref(false)
let toastTimer = null

function handleContextMenu(e) {
  e.preventDefault()
  // Close any existing menu first
  clearTimeout(contextCloseTimer)
  document.removeEventListener('keydown', onContextMenuKeydown)
  keepContextOpen.value = false

  document.addEventListener('keydown', onContextMenuKeydown)
  window.addEventListener('scroll', closeContextMenu, { passive: true, once: true })
  const vw = window.innerWidth
  const vh = window.innerHeight
  const menuW = 200
  let menuH = 80  // base: 查看详情 + 复制链接
  if (canModify.value) menuH += 72  // separator + 编辑 + 删除
  if (auth?.isLoggedIn?.value && !(props.isOwner || isOwnerReactive.value)) menuH += 36  // 举报链接
  if (auth?.isAdmin?.value) menuH += 108  // separator + 管理员工具

  // Offset so cursor lands on first menu item (查看详情), not top-left corner
  const MENU_PADDING = 6   // p-1.5
  const ITEM_PADDING_Y = 8 // py-2
  const ITEM_HEIGHT = 32   // ~16px text + 2*8px padding
  const offsetX = MENU_PADDING + 8
  const offsetY = MENU_PADDING + ITEM_PADDING_Y + ITEM_HEIGHT / 2

  let x = e.clientX - offsetX
  let y = e.clientY - offsetY

  // Keep menu inside viewport
  if (x + menuW > vw - 8) x = vw - menuW - 8
  if (y + menuH > vh - 8) y = vh - menuH - 8
  if (x < 8) x = 8
  if (y < 8) y = 8

  contextMenuStyle.value = {
    position: 'fixed',
    left: x + 'px',
    top: y + 'px',
    zIndex: 10000,
  }
  contextMenuLinkId.value = props.link.id
  activeContextMenu.value = { linkId: props.link.id, x, y }
}

function closeContextMenu() {
  clearTimeout(contextCloseTimer)
  activeContextMenu.value = null
  contextMenuLinkId.value = null
  document.removeEventListener('keydown', onContextMenuKeydown)
  window.removeEventListener('scroll', closeContextMenu)
}

function onContextMenuMouseEnter() {
  keepContextOpen.value = true
  clearTimeout(contextCloseTimer)
}

function onContextMenuMouseLeave() {
  keepContextOpen.value = false
  scheduleContextMenuClose()
}

function scheduleContextMenuClose() {
  clearTimeout(contextCloseTimer)
  contextCloseTimer = setTimeout(() => {
    if (!keepContextOpen.value) {
      activeContextMenu.value = null
      contextMenuLinkId.value = null
      document.removeEventListener('keydown', onContextMenuKeydown)
      window.removeEventListener('scroll', closeContextMenu)
    }
  }, 200)
}

function onContextMenuKeydown(e) {
  if (e.key === 'Escape') closeContextMenu()
}

async function copyLinkUrl() {
  try {
    await navigator.clipboard.writeText(props.link.url)
    showToast('链接已复制')
  } catch {
    // Fallback for older browsers
    const ta = document.createElement('textarea')
    ta.value = props.link.url
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
    showToast('链接已复制')
  }
  closeContextMenu()
}

function editLink() {
  closeContextMenu()
  emit('edit', props.link)
}

function deleteLink() {
  closeContextMenu()
  emit('delete', props.link)
}

async function reportLink() {
  try {
    const headers = {}
    const s = JSON.parse(localStorage.getItem('nax-session') || 'null')
    if (s?.token) {
      headers['Content-Type'] = 'application/json'
      headers.Authorization = `Bearer ${s.token}`
    }
    const res = await fetch('/api/clicks/report', {
      method: 'POST',
      headers,
      body: JSON.stringify({ link_id: props.link.id }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || '举报失败')
    showToast(data.message || '举报已提交')
  } catch (err) {
    showToast(err.message, true)
  }
  closeContextMenu()
}

async function adminReviewAction(action) {
  try {
    const headers = { 'Content-Type': 'application/json' }
    const s = JSON.parse(localStorage.getItem('nax-session') || 'null')
    if (s?.token) headers.Authorization = `Bearer ${s.token}`
    const res = await fetch(`/api/admin/links/review/${encodeURIComponent(props.link.id)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ action }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || '操作失败')
    showToast(data.message || '操作成功')
  } catch (err) {
    showToast(err.message, true)
  }
  closeContextMenu()
}

function showToast(msg, isError = false) {
  reportToast.value = msg
  toastIsError.value = isError
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { reportToast.value = '' }, 2000)
}

// ── Show tooltip from context menu ─────────────────
function showDetailFromContext() {
  closeContextMenu()
  // Find the card element to get its rect
  const card = document.getElementById(`nav-card-${props.link.id}`)
  if (!card) return
  const rect = card.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const ttWidth = Math.min(TOOLTIP_WIDTH, vw * 0.9)
  const ttHeight = 240

  let left = rect.left + rect.width / 2 - ttWidth / 2
  let top = rect.bottom + TOOLTIP_GAP
  let transform = 'translateY(0)'

  if (left + ttWidth > vw - 8) left = vw - ttWidth - 8
  if (left < 8) left = 8

  if (top + ttHeight > vh - 8) {
    top = rect.top - ttHeight - TOOLTIP_GAP
    if (top < 8) {
      left = rect.right + TOOLTIP_GAP
      top = rect.top + rect.height / 2
      transform = 'translateY(-50%)'
      if (left + ttWidth > vw - 8) left = rect.left - ttWidth - TOOLTIP_GAP
      if (left < 8) left = 8
    }
  }

  tooltipStyle.value = {
    position: 'fixed',
    left: left + 'px',
    top: top + 'px',
    transform,
    zIndex: 9999,
  }
  tooltipFromContext.value = true
  showTooltip.value = true
}

// ── Hover tooltip ──────────────────────────────────
const showTooltip = ref(false)
const tooltipStyle = ref({})
const tooltipFromContext = ref(false) // true when shown via right-click "查看详情"
let hoverTimer = null

const hoverEnabled = computed(() => auth?.hoverEnabled?.value ?? true)
const hoverDelay = computed(() => auth?.hoverDelay?.value ?? 500)

const TOOLTIP_WIDTH = 320 // w-80 = 320px, max 90vw
const TOOLTIP_GAP = 12

function handleMouseEnter(e) {
  // Disable hover on touch/mobile devices (no real hover capability)
  if (!hoverEnabled.value || !window.matchMedia('(hover: hover)').matches) return
  const target = e.currentTarget
  clearTimeout(hoverTimer)
  hoverTimer = setTimeout(() => {
    if (!target) return
    const rect = target.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const ttWidth = Math.min(TOOLTIP_WIDTH, vw * 0.9)
    const ttHeight = 240 // typical tooltip height

    // Strategy: position below the card (centered) to avoid overlapping
    // adjacent grid columns. If below overflows, try above. If both overflow,
    // fall back to the right side.
    let left, top, transform

    // 1st choice: below the card, horizontally centered on card
    left = rect.left + rect.width / 2 - ttWidth / 2
    top = rect.bottom + TOOLTIP_GAP
    transform = 'translateY(0)'

    // Clamp horizontal to viewport
    if (left + ttWidth > vw - 8) left = vw - ttWidth - 8
    if (left < 8) left = 8

    // If below overflows viewport, try above
    if (top + ttHeight > vh - 8) {
      top = rect.top - ttHeight - TOOLTIP_GAP
      // If above also overflows, fall back to right side
      if (top < 8) {
        left = rect.right + TOOLTIP_GAP
        top = rect.top + rect.height / 2
        transform = 'translateY(-50%)'
        if (left + ttWidth > vw - 8) {
          left = rect.left - ttWidth - TOOLTIP_GAP
        }
        if (left < 8) left = 8
        // Vertical clamp for side position
        if (top - ttHeight / 2 < 8) {
          top = rect.top
          transform = 'translateY(0)'
        } else if (top + ttHeight / 2 > vh - 8) {
          top = rect.bottom
          transform = 'translateY(-100%)'
        }
      }
    }

    tooltipStyle.value = {
      position: 'fixed',
      left: left + 'px',
      top: top + 'px',
      transform,
      zIndex: 9999,
    }
    showTooltip.value = true
  }, hoverDelay.value)
}

function handleMouseLeave() {
  clearTimeout(hoverTimer)
  showTooltip.value = false
  tooltipFromContext.value = false
}

function keepTooltipOpen() {
  clearTimeout(hoverTimer)
}

function getReviewBadge() {
  const status = props.link.review_status
  if (!status || status === 'approved') return null
  if (status === 'pending') return { icon: Shield, label: '审核中', color: '#F59E0B' }
  if (status === 'rejected') return { icon: AlertTriangle, label: '已打回', color: '#EF4444' }
  if (status === 'banned') return { icon: Ban, label: '已封禁', color: '#DC2626' }
  return null
}

function formatDate(d) {
  if (!d) return ''
  return new Date(d).toLocaleDateString('zh-CN', {
    year: 'numeric', month: 'short', day: 'numeric',
  })
}

onUnmounted(() => {
  clearTimeout(hoverTimer)
  clearTimeout(toastTimer)
  clearTimeout(contextCloseTimer)
  document.removeEventListener('keydown', onContextMenuKeydown)
  window.removeEventListener('scroll', closeContextMenu)
})
</script>

<template>
  <a
    :id="`nav-card-${link.id}`"
    :href="safeUrl"
    target="_blank"
    rel="noopener noreferrer"
    :aria-label="`打开 ${link.title} — ${link.description}`"
    class="nav-card group relative block p-3 sm:p-5 cursor-pointer border select-none"
    @click="handleClick"
    @contextmenu="handleContextMenu"
    @mouseenter="handleMouseEnter"
    @mouseleave="handleMouseLeave"
  >
    <!-- Edit overlay (edit mode, always visible when user owns link) -->
    <div
      v-if="editMode && canModify"
      class="absolute top-2 right-2 flex items-center gap-0.5 z-10"
    >
      <button
        @click.prevent.stop="$emit('edit', link)"
        class="p-1.5 rounded-lg cursor-pointer transition-all duration-150 hover:scale-110"
        :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border-card)' }"
        :aria-label="`编辑 ${link.title}`"
      >
        <Pencil :size="11" :stroke-width="2" />
      </button>
      <button
        @click.prevent.stop="$emit('delete', link)"
        class="p-1.5 rounded-lg cursor-pointer transition-all duration-150 hover:scale-110"
        :style="{ backgroundColor: 'var(--bg-card)', color: '#EF4444', border: '1px solid var(--border-card)' }"
        :aria-label="`删除 ${link.title}`"
      >
        <Trash2 :size="11" :stroke-width="2" />
      </button>
    </div>

    <!-- Card content -->
    <div class="flex items-center gap-3 sm:gap-4">
      <!-- Icon container -->
      <div
        class="nav-icon w-9 h-9 sm:w-11 sm:h-11 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0"
        :style="{
          backgroundColor: 'var(--bg-badge)',
          borderColor: 'var(--border-card)',
          borderWidth: '1px',
        }"
      >
        <IconRenderer
          :url="link.url"
          :icon="link.icon"
          :size="20"
          :stroke-width="1.5"
          style="color: var(--icon-color)"
        />
      </div>

      <!-- Text -->
      <div class="overflow-hidden min-w-0 space-y-0.5 flex-1">
        <div class="flex items-center gap-1.5">
          <h4
            class="text-xs sm:text-sm font-bold tracking-tight truncate"
            :style="{ color: 'var(--text-primary)' }"
          >
            {{ link.title }}
          </h4>
          <!-- Review status badge (owner only, non-approved status) -->
          <span
            v-if="getReviewBadge() && isOwnerReactive"
            class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0"
            :style="{
              backgroundColor: getReviewBadge().color + '18',
              color: getReviewBadge().color,
            }"
          >
            <component :is="getReviewBadge().icon" :size="9" :stroke-width="2" />
            {{ getReviewBadge().label }}
          </span>
          <ArrowUpRight
            :size="12"
            :stroke-width="2.5"
            :color="'var(--text-muted)'"
            class="hidden sm:inline opacity-0 group-hover:opacity-100 transition-all duration-200 shrink-0 translate-x-1 group-hover:translate-x-0"
          />
        </div>
        <p
          class="text-[10px] sm:text-xs leading-relaxed truncate"
          :style="{ color: 'var(--text-muted)' }"
        >
          {{ link.description }}
        </p>
      </div>

      <!-- Click count badge -->
      <div
        v-if="clickCount"
        class="flex items-center gap-1 shrink-0 opacity-40 group-hover:opacity-70 transition-opacity duration-300"
        :style="{ color: 'var(--text-muted)' }"
      >
        <MousePointerClick :size="11" :stroke-width="1.5" />
        <span class="text-[10px] font-semibold tabular-nums">{{ clickCount }}</span>
      </div>
    </div>

    <!-- Hover glow line (bottom edge) -->
    <div
      class="absolute bottom-0 left-4 right-4 h-[1px] opacity-0 group-hover:opacity-100 transition-opacity duration-300 rounded-full"
      :style="{ background: `linear-gradient(90deg, transparent, var(--accent), transparent)` }"
    ></div>
  </a>

  <!-- Context menu (right-click) -->
  <Teleport to="body">
    <!-- Backdrop -->
    <div
      v-if="activeContextMenu && contextMenuLinkId === props.link.id"
      class="fixed inset-0 z-[9998]"
      @click="closeContextMenu"
      @touchend.prevent="closeContextMenu"
    ></div>
    <!-- Menu -->
    <Transition name="ctx-menu">
      <div
        v-if="activeContextMenu && contextMenuLinkId === props.link.id"
        class="fixed z-[9999] rounded-[var(--radius-lg)] border shadow-2xl p-1.5 min-w-[180px] space-y-0.5"
        @mouseenter="onContextMenuMouseEnter"
        @mouseleave="onContextMenuMouseLeave"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-card-hover)',
          ...contextMenuStyle,
        }"
      >
        <!-- Close button (mobile-friendly) -->
        <button
          @click="closeContextMenu"
          class="w-full flex items-center justify-between px-3 py-1.5 text-xs font-bold rounded-md transition-all duration-150 cursor-pointer md:hidden"
          :style="{ color: 'var(--text-muted)' }"
          @mouseenter="(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-badge)'; }"
          @mouseleave="(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }"
        >
          关闭菜单
          <X :size="12" :stroke-width="1.5" />
        </button>
        <div class="border-t md:hidden" :style="{ borderColor: 'var(--border-card)' }"></div>
        <!-- View details -->
        <button
          @click="showDetailFromContext"
          class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-all duration-150 cursor-pointer text-left"
          :style="{ color: 'var(--text-primary)' }"
          @mouseenter="(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-badge)'; }"
          @mouseleave="(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }"
        >
          <Info :size="12" :stroke-width="1.5" />
          查看详情
        </button>

        <!-- Copy URL -->
        <button
          @click="copyLinkUrl"
          class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-all duration-150 cursor-pointer text-left"
          :style="{ color: 'var(--text-primary)' }"
          @mouseenter="(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-badge)'; }"
          @mouseleave="(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }"
        >
          <Copy :size="12" :stroke-width="1.5" />
          复制链接
        </button>

        <!-- Edit / Delete (link owner only) -->
        <template v-if="canModify">
          <div class="my-1 border-t" :style="{ borderColor: 'var(--border-card)' }"></div>
          <button
            @click="editLink"
            class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-all duration-150 cursor-pointer text-left"
            :style="{ color: 'var(--text-primary)' }"
            @mouseenter="(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-badge)'; }"
            @mouseleave="(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }"
          >
            <Pencil :size="12" :stroke-width="1.5" />
            编辑链接
          </button>
          <button
            @click="deleteLink"
            class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-all duration-150 cursor-pointer text-left"
            style="color: #EF4444"
            @mouseenter="(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-badge)'; }"
            @mouseleave="(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }"
          >
            <Trash2 :size="12" :stroke-width="1.5" />
            删除链接
          </button>
        </template>

        <!-- Report link (logged-in users, not own link) -->
        <button
          v-if="auth?.isLoggedIn?.value && !(isOwner || isOwnerReactive)"
          @click="reportLink"
          class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-all duration-150 cursor-pointer text-left"
          :style="{ color: '#F59E0B' }"
          @mouseenter="(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-badge)'; }"
          @mouseleave="(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }"
        >
          <Flag :size="12" :stroke-width="1.5" />
          举报链接
        </button>

        <!-- Admin review actions -->
        <template v-if="auth?.isAdmin?.value">
          <div class="my-1 border-t" :style="{ borderColor: 'var(--border-card)' }"></div>
          <p class="px-3 py-1 text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            管理员工具
          </p>
          <button
            v-if="link.review_status !== 'approved'"
            @click="adminReviewAction('approve')"
            class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-all duration-150 cursor-pointer text-left"
            :style="{ color: '#22C55E' }"
            @mouseenter="(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-badge)'; }"
            @mouseleave="(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }"
          >
            <Check :size="12" :stroke-width="1.5" />
            批准此链接
          </button>
          <button
            v-if="link.review_status !== 'rejected'"
            @click="adminReviewAction('reject')"
            class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-all duration-150 cursor-pointer text-left"
            :style="{ color: '#F59E0B' }"
            @mouseenter="(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-badge)'; }"
            @mouseleave="(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }"
          >
            <X :size="12" :stroke-width="1.5" />
            打回此链接
          </button>
          <button
            v-if="link.review_status !== 'banned'"
            @click="adminReviewAction('ban')"
            class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-all duration-150 cursor-pointer text-left"
            :style="{ color: '#DC2626' }"
            @mouseenter="(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-badge)'; }"
            @mouseleave="(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }"
          >
            <Ban :size="12" :stroke-width="1.5" />
            封禁此链接
          </button>
        </template>
      </div>
    </Transition>
  </Teleport>

  <!-- Toast -->
  <Teleport to="body">
    <Transition name="tooltip">
      <div
        v-if="reportToast"
        class="fixed top-4 right-4 z-[10001] px-4 py-2.5 rounded-lg text-xs font-bold shadow-lg"
        :style="{ backgroundColor: toastIsError ? '#EF4444' : '#22C55E', color: '#fff' }"
      >
        {{ reportToast }}
      </div>
    </Transition>
  </Teleport>

  <!-- Hover tooltip (teleported to body) -->
  <Teleport to="body">
    <!-- Backdrop when shown from context menu (mobile-friendly close) -->
    <div
      v-if="showTooltip && tooltipFromContext"
      class="fixed inset-0 z-[9997]"
      @click="handleMouseLeave"
      @touchend.prevent="handleMouseLeave"
    ></div>
    <Transition name="tooltip">
      <div
        v-if="showTooltip"
        class="fixed rounded-[var(--radius-lg)] border shadow-2xl p-5 w-80 max-w-[90vw] space-y-3"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-card-hover)',
          backdropFilter: 'blur(16px)',
          ...tooltipStyle,
        }"
        @mouseenter="keepTooltipOpen"
        @mouseleave="handleMouseLeave"
      >
        <!-- Close button (mobile) -->
        <button
          v-if="tooltipFromContext"
          @click="handleMouseLeave"
          class="absolute -top-2 -right-2 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer md:hidden shadow-md"
          style="background-color: var(--bg-card); color: var(--text-muted); border: 1px solid var(--border-card);"
          aria-label="关闭详情"
        >
          <X :size="12" :stroke-width="2" />
        </button>
        <!-- Title + external link arrow -->
        <div class="flex items-center gap-2">
          <IconRenderer
            :url="link.url"
            :icon="link.icon"
            :size="20"
            :stroke-width="1.5"
            style="color: var(--icon-color)"
            class="shrink-0"
          />
          <h4 class="text-sm font-bold truncate" :style="{ color: 'var(--text-primary)' }">
            {{ link.title }}
          </h4>
          <a
            :href="safeUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="ml-auto p-1 rounded-lg cursor-pointer transition-all duration-150 hover:opacity-70 shrink-0"
            :style="{ color: 'var(--accent)' }"
            @click.stop
          >
            <ArrowUpRight :size="16" :stroke-width="2" />
          </a>
        </div>

        <!-- Full description -->
        <p
          v-if="link.description"
          class="text-xs leading-relaxed"
          :style="{ color: 'var(--text-secondary)' }"
        >
          {{ link.description }}
        </p>

        <!-- Tags -->
        <div v-if="link.tags && link.tags.length > 0" class="flex flex-wrap gap-1">
          <span
            v-for="tag in link.tags"
            :key="tag"
            class="px-1.5 py-0.5 rounded text-[10px] font-semibold"
            :style="{
              backgroundColor: 'var(--bg-badge)',
              color: 'var(--text-muted)',
            }"
          >
            {{ tag }}
          </span>
        </div>

        <!-- Meta info -->
        <div class="space-y-1.5 pt-1 border-t" :style="{ borderColor: 'var(--border-card)' }">
          <!-- Owner -->
          <div v-if="link.owner_username" class="flex items-center gap-1.5">
            <User :size="11" :stroke-width="1.5" :color="'var(--text-muted)'" />
            <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
              由 <span class="font-semibold" :style="{ color: 'var(--text-secondary)' }">{{ link.owner_username }}</span> 创建
            </span>
          </div>
          <div v-else class="flex items-center gap-1.5">
            <User :size="11" :stroke-width="1.5" :color="'var(--text-muted)'" />
            <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">系统默认</span>
          </div>

          <!-- Created date -->
          <div v-if="link.created_at" class="flex items-center gap-1.5">
            <Calendar :size="11" :stroke-width="1.5" :color="'var(--text-muted)'" />
            <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
              创建于 {{ formatDate(link.created_at) }}
            </span>
          </div>

          <!-- Visibility -->
          <div class="flex items-center gap-1.5">
            <component
              :is="visibilityMeta.icon"
              :size="11"
              :stroke-width="1.5"
              :color="'var(--text-muted)'"
            />
            <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
              {{ visibilityMeta.label }}
            </span>
          </div>

          <!-- Review status (if not approved) -->
          <div v-if="getReviewBadge()" class="flex items-center gap-1.5">
            <component
              :is="getReviewBadge().icon"
              :size="11"
              :stroke-width="1.5"
              :color="getReviewBadge().color"
            />
            <span class="text-[10px] font-semibold" :style="{ color: getReviewBadge().color }">
              {{ getReviewBadge().label }}
            </span>
            <span
              v-if="link.review_reason"
              class="text-[10px] ml-1"
              :style="{ color: 'var(--text-muted)' }"
            >
              — {{ link.review_reason }}
            </span>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* ── Card shell ── */
.nav-card {
  background-color: var(--bg-card);
  border-color: var(--border-card);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  backdrop-filter: blur(var(--card-blur, 0px)) saturate(var(--card-saturate, 1));
  -webkit-backdrop-filter: blur(var(--card-blur, 0px)) saturate(var(--card-saturate, 1));
  transition: background-color 0.3s ease, border-color 0.3s ease,
    box-shadow 0.3s ease, transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);
}

.nav-card:hover {
  background-color: var(--bg-card-hover);
  border-color: var(--accent-glow);
  box-shadow: var(--shadow-card-hover);
  transform: translateY(-2px);
}

.nav-card:active {
  transform: translateY(0) scale(0.99);
}

/* soft accent sheen sweeping in on hover */
.nav-card::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background: radial-gradient(140px 90px at 88% -12%, var(--accent-glow), transparent 72%);
  opacity: 0;
  transition: opacity 0.35s ease;
}

.nav-card:hover::after {
  opacity: 1;
}

.nav-icon {
  transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    border-color 0.3s ease, background-color 0.3s ease;
}

.nav-card:hover .nav-icon {
  transform: scale(1.05);
  border-color: var(--accent-soft);
}

/* Tooltip transition — only animate opacity since position is handled by inline style */
.tooltip-enter-active {
  transition: opacity 0.2s ease;
}
.tooltip-leave-active {
  transition: opacity 0.12s ease;
}
.tooltip-enter-from,
.tooltip-leave-to {
  opacity: 0;
}

/* Context menu transition */
.ctx-menu-enter-active {
  transition: opacity 0.15s ease, transform 0.15s ease;
}
.ctx-menu-leave-active {
  transition: opacity 0.1s ease;
}
.ctx-menu-enter-from {
  opacity: 0;
  transform: scale(0.95);
}
.ctx-menu-leave-to {
  opacity: 0;
}

</style>
