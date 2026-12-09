<script setup>
import { ref, inject, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { X, Compass, ArrowUp, Pencil, Trash2 } from '@lucide/vue'
import { useSidebar } from '../composables/useSidebar'
import { useEditMode } from '../composables/useEditMode'
import { useNavData } from '../composables/useNavData'
import IconRenderer from './admin/IconRenderer.vue'

const { showLeftSidebar, closeLeft } = useSidebar()
const { categories, navLinks } = inject('navLinks')
const auth = inject('auth', null)
const { editMode } = useEditMode()
const { customizationEnabled } = useNavData()

const activeCategoryId = ref('')

const currentUserId = computed(() => auth?.currentUserId?.value || null)
const isSuperAdmin = computed(() => auth?.isSuperAdmin?.value ?? false)

// Can user customize? Per-user override > global setting
const canUserCustomize = computed(() => {
  const override = auth?.canCustomize?.value
  if (override === 1) return true
  if (override === 0) return false
  return customizationEnabled.value
})

function isCategoryOwner(cat) {
  if (!currentUserId.value) return false
  // User's own categories
  if (cat.user_id == currentUserId.value) return true
  // Super admin can manage system default categories
  if (cat.user_id === null && isSuperAdmin.value) return true
  return false
}

const emit = defineEmits(['editCategory', 'deleteCategory'])

// ── Counts ─────────────────────────────────────────
const linkCounts = computed(() => {
  const map = {}
  for (const link of navLinks.value) {
    const cid = link.category_id ?? link.category
    if (cid === undefined || cid === null) continue
    map[cid] = (map[cid] || 0) + 1
  }
  return map
})
const totalLinks = computed(() =>
  Object.values(linkCounts.value).reduce((sum, n) => sum + n, 0),
)

// ── Scroll spy ─────────────────────────────────────
// Keep the active category in sync with what's visible in the grid
const SCROLL_OFFSET = 140
let rafId = 0

function syncActiveFromScroll() {
  const sections = document.querySelectorAll('[id^="category-"]')
  if (!sections.length) return
  let current = ''
  for (const el of sections) {
    if (el.getBoundingClientRect().top <= SCROLL_OFFSET) {
      current = el.id.replace(/^category-/, '')
    }
  }
  activeCategoryId.value = current
}

function onScroll() {
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    syncActiveFromScroll()
  })
}

watch(categories, () => nextTick(syncActiveFromScroll), { deep: false })

function onKeydown(e) {
  const isEscape = e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27
  if (isEscape && showLeftSidebar.value) {
    closeLeft()
  }
}

onMounted(() => {
  document.addEventListener('scroll', onScroll, { capture: true, passive: true })
  document.addEventListener('keydown', onKeydown, true)
  nextTick(syncActiveFromScroll)
})

onBeforeUnmount(() => {
  document.removeEventListener('scroll', onScroll, true)
  document.removeEventListener('keydown', onKeydown, true)
  if (rafId) cancelAnimationFrame(rafId)
})

// ── Navigation ─────────────────────────────────────
function scrollToCategory(categoryId) {
  activeCategoryId.value = String(categoryId)
  if (window.innerWidth < 1024) {
    closeLeft()
    setTimeout(() => scrollTo(categoryId), 120)
  } else {
    scrollTo(categoryId)
  }
}

function scrollTo(categoryId) {
  const el = document.getElementById(`category-${categoryId}`)
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

function scrollToTop() {
  const root = document.querySelector('[data-scroll-root]')
  if (root) root.scrollTo({ top: 0, behavior: 'smooth' })
  else window.scrollTo({ top: 0, behavior: 'smooth' })
  activeCategoryId.value = ''
  if (window.innerWidth < 1024) closeLeft()
}
</script>

<template>
  <!--
    Responsive sidebar:
    - Mobile (<lg): fixed overlay, slides in from left when open
    - Desktop (lg+): sticky top-0, full viewport height, independent scroll
  -->
  <aside
    class="nav-sidebar fixed inset-y-0 left-0 z-40 w-72 lg:sticky lg:top-0 lg:z-auto lg:h-screen flex flex-col overflow-hidden border-r"
    :class="showLeftSidebar
      ? 'translate-x-0 lg:w-[236px]'
      : '-translate-x-full lg:translate-x-0 lg:!w-0 lg:border-r-0 lg:opacity-0'
    "
    role="navigation"
    aria-label="分类导航"
  >
    <!-- Header -->
    <div class="sidebar-head">
      <div class="head-brand">
        <span class="head-badge">
          <Compass :size="15" :stroke-width="1.8" />
        </span>
        <div class="head-copy">
          <h3>快速导航</h3>
          <p>{{ categories.length }} 个分类 · {{ totalLinks }} 个链接</p>
        </div>
      </div>
      <button
        @click="closeLeft"
        aria-label="关闭导航"
        class="head-close lg:hidden"
      >
        <X :size="15" :stroke-width="2" />
      </button>
    </div>

    <!-- Category list -->
    <nav class="sidebar-nav">
      <button
        v-for="(cat, i) in categories"
        :key="cat.id"
        @click="scrollToCategory(cat.id)"
        class="cat-item"
        :class="{ 'is-active': String(cat.id) === activeCategoryId }"
        :style="{ '--i': i }"
      >
        <span class="cat-rail" aria-hidden="true"></span>

        <IconRenderer
          :icon="cat.icon"
          :size="16"
          :stroke-width="1.6"
          class="cat-icon shrink-0"
        />
        <span class="cat-label">{{ cat.label }}</span>

        <!-- Edit mode buttons (replace count to save space) -->
        <span
          v-if="editMode && canUserCustomize && isCategoryOwner(cat)"
          class="cat-actions"
          @click.stop
        >
          <button
            @click.stop="$emit('editCategory', cat)"
            class="cat-action"
            :title="`编辑 ${cat.label}`"
          >
            <Pencil :size="11" :stroke-width="2" />
          </button>
          <button
            @click.stop="$emit('deleteCategory', cat)"
            class="cat-action is-danger"
            :title="`删除 ${cat.label}`"
          >
            <Trash2 :size="11" :stroke-width="2" />
          </button>
        </span>

        <span v-else class="cat-count">{{ linkCounts[cat.id] || 0 }}</span>
      </button>

      <!-- Empty state -->
      <p v-if="categories.length === 0" class="nav-empty">暂无分类</p>
    </nav>

    <!-- Footer -->
    <div class="sidebar-foot">
      <button class="back-top" @click="scrollToTop">
        <ArrowUp :size="13" :stroke-width="2" />
        回到顶部
      </button>
      <p class="foot-hint">点击分类快速定位</p>
    </div>
  </aside>

  <!-- Mobile backdrop (subtle, no blur - only on mobile) -->
  <Teleport to="body">
    <Transition name="sidebar-backdrop">
      <div
        v-if="showLeftSidebar"
        class="fixed inset-0 z-30 lg:hidden"
        style="background-color: rgba(0,0,0,0.28); backdrop-filter: blur(2px);"
        @click="closeLeft"
        aria-hidden="true"
      ></div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.nav-sidebar {
  background-color: var(--bg-secondary);
  border-color: var(--border-card);
  backdrop-filter: blur(20px) saturate(var(--card-saturate, 1));
  -webkit-backdrop-filter: blur(20px) saturate(var(--card-saturate, 1));
  transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.32s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.24s ease;
}

@media (max-width: 1023px) {
  .nav-sidebar {
    box-shadow: 24px 0 60px rgba(0, 0, 0, 0.18);
  }
}

/* ── Header ── */
.sidebar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 18px 16px 14px;
  border-bottom: 1px solid var(--border-card);
  flex-shrink: 0;
}

.head-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.head-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: calc(var(--radius-md) - 2px);
  flex-shrink: 0;
  color: var(--accent);
  background-color: var(--accent-soft);
  border: 1px solid var(--border-card);
}

.head-copy {
  min-width: 0;
}

.head-copy h3 {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-primary);
  white-space: nowrap;
  line-height: 1.3;
}

.head-copy p {
  margin-top: 2px;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--text-muted);
  white-space: nowrap;
}

.head-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 7px;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: color 0.2s ease, background-color 0.2s ease, border-color 0.2s ease;
}

.head-close:hover {
  color: var(--text-primary);
  background-color: var(--bg-badge);
  border-color: var(--border-card);
}

/* ── Category list ── */
.sidebar-nav {
  flex: 1;
  overflow-y: auto;
  padding: 10px 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cat-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px 9px 13px;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  font-size: 13px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  color: var(--text-secondary);
  transition: color 0.18s ease, background-color 0.18s ease, border-color 0.18s ease;
  animation: catIn 0.4s cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: calc(var(--i, 0) * 24ms);
  white-space: nowrap;
  user-select: none;
}

.cat-item:hover {
  color: var(--text-primary);
  background-color: var(--bg-card-hover);
  border-color: var(--border-card);
}

.cat-item.is-active {
  color: var(--accent);
  background-color: var(--accent-soft);
  border-color: transparent;
}

.cat-item.is-active:hover {
  background-color: var(--accent-soft);
}

/* animated left rail: only visible for the active item */
.cat-rail {
  position: absolute;
  left: 3px;
  top: 50%;
  width: 3px;
  height: 16px;
  border-radius: 2px;
  background-color: var(--accent);
  transform: translateY(-50%) scaleY(0);
  transform-origin: center;
  opacity: 0;
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease;
}

.cat-item.is-active .cat-rail {
  transform: translateY(-50%) scaleY(1);
  opacity: 1;
}

.cat-icon {
  color: var(--icon-color);
  transition: color 0.18s ease, transform 0.18s ease;
}

.cat-item:hover .cat-icon {
  color: var(--text-primary);
}

.cat-item.is-active .cat-icon {
  color: var(--accent);
  transform: scale(1.05);
}

.cat-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cat-count {
  flex-shrink: 0;
  min-width: 20px;
  padding: 1px 5px;
  border-radius: 9999px;
  background-color: var(--bg-badge);
  color: var(--text-muted);
  font-size: 9px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: center;
  transition: color 0.18s ease, background-color 0.18s ease;
}

.cat-item.is-active .cat-count {
  color: var(--accent);
  background-color: var(--bg-card);
}

.cat-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.cat-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 3px;
  border-radius: 5px;
  color: var(--text-muted);
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease;
}

.cat-action:hover {
  color: var(--text-primary);
  background-color: var(--bg-badge);
}

.cat-action.is-danger {
  color: #ef4444;
}

.cat-action.is-danger:hover {
  background-color: rgba(239, 68, 68, 0.1);
}

.nav-empty {
  padding: 24px 8px;
  text-align: center;
  font-size: 11px;
  color: var(--text-muted);
}

/* ── Footer ── */
.sidebar-foot {
  flex-shrink: 0;
  padding: 10px 12px 14px;
  border-top: 1px solid var(--border-card);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.back-top {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 8px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-card);
  background-color: var(--bg-card);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
  cursor: pointer;
  transition: color 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease;
}

.back-top:hover {
  color: var(--accent);
  background-color: var(--bg-card-hover);
  box-shadow: var(--shadow-card);
}

.foot-hint {
  font-size: 10px;
  line-height: 1.5;
  text-align: center;
  color: var(--text-muted);
  white-space: nowrap;
}

@keyframes catIn {
  from {
    opacity: 0;
    transform: translateX(-6px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

/* Backdrop */
.sidebar-backdrop-enter-active,
.sidebar-backdrop-leave-active {
  transition: opacity 0.25s ease;
}
.sidebar-backdrop-enter-from,
.sidebar-backdrop-leave-to {
  opacity: 0;
}
</style>
