<script setup>
import { inject, computed } from 'vue'
import { useRouter } from 'vue-router'
import { Menu, Settings, Shield, Pencil } from '@lucide/vue'
import { useSidebar } from '../composables/useSidebar'
import { useEditMode } from '../composables/useEditMode'
import { useNavData } from '../composables/useNavData'
import SearchBox from './SearchBox.vue'

const router = useRouter()
const auth = inject('auth', null)
const siteSettings = inject('siteSettings', null)
const { toggleLeft, toggleRight } = useSidebar()
const { editMode, toggleEditMode } = useEditMode()
const { customizationEnabled } = useNavData()

const showAdminLink = computed(() => auth?.isAdmin?.value || false)
const isLoggedIn = computed(() => auth?.isLoggedIn?.value || false)

// Site name from settings, fallback to theme labels
const displayName = computed(() => siteSettings?.siteName?.value || import.meta.env.VITE_SITE_NAME || '极客全栈导航站')
const searchEnabled = computed(() => siteSettings?.searchEnabled?.value !== false)

// Can user customize? Per-user override > global setting
const canUserCustomize = computed(() => {
  if (!isLoggedIn.value) return false
  const override = auth?.canCustomize?.value
  if (override === 1) return true
  if (override === 0) return false
  return customizationEnabled.value
})

function goAdmin() {
  router.push('/admin')
}
</script>

<template>
  <div class="status-bar">
    <!-- Left: Menu toggle -->
    <button
      @click="toggleLeft"
      aria-label="打开分类导航"
      class="tool-btn shrink-0"
    >
      <Menu :size="18" :stroke-width="2" />
    </button>

    <!-- Brand -->
    <div class="brand shrink-0">
      <span class="ping-wrap">
        <span
          class="animate-ping-slow absolute inline-flex h-full w-full rounded-full opacity-60"
          :style="{ backgroundColor: 'var(--dot-color)' }"
        ></span>
        <span
          class="relative inline-flex rounded-full h-full w-full"
          :style="{ backgroundColor: 'var(--dot-color)' }"
        ></span>
      </span>
      <span class="brand-name">
        {{ displayName }}
      </span>
    </div>

    <span class="bar-divider hidden sm:block" aria-hidden="true"></span>

    <!-- Search (always visible, external search gated by site setting) -->
    <SearchBox :searchEnabled="searchEnabled" />

    <!-- Actions -->
    <div class="flex items-center gap-0.5 shrink-0">
      <!-- Edit mode toggle (logged-in users with customization permission) -->
      <button
        v-if="isLoggedIn && canUserCustomize"
        @click="toggleEditMode"
        :aria-label="editMode ? '退出编辑模式' : '编辑模式'"
        class="tool-btn"
        :class="{ 'is-active': editMode }"
        :title="editMode ? '退出编辑模式' : '编辑模式'"
      >
        <Pencil :size="17" :stroke-width="2" />
      </button>

      <!-- Admin link -->
      <button
        v-if="showAdminLink"
        @click="goAdmin"
        aria-label="管理面板"
        class="tool-btn is-accent"
        title="管理面板"
      >
        <Shield :size="17" :stroke-width="2" />
      </button>

      <span class="bar-divider hidden sm:block" aria-hidden="true"></span>

      <!-- Right: Settings toggle -->
      <button
        @click="toggleRight"
        aria-label="打开设置面板"
        class="tool-btn"
        title="偏好设置"
      >
        <Settings :size="17" :stroke-width="2" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.status-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding: 9px 10px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--navbar-border);
  background-color: var(--navbar-bg);
  backdrop-filter: blur(var(--navbar-blur, 20px)) saturate(var(--card-saturate, 1));
  -webkit-backdrop-filter: blur(var(--navbar-blur, 20px)) saturate(var(--card-saturate, 1));
  box-shadow: var(--shadow-card);
}

.tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 7px;
  border-radius: calc(var(--radius-sm) + 1px);
  border: 1px solid transparent;
  color: var(--text-muted);
  cursor: pointer;
  user-select: none;
  transition: color 0.18s ease, background-color 0.18s ease, border-color 0.18s ease;
}

.tool-btn:hover {
  color: var(--text-primary);
  background-color: var(--bg-badge);
  border-color: var(--border-card);
}

.tool-btn.is-active {
  color: var(--accent);
  background-color: var(--accent-soft);
  border-color: transparent;
}

.tool-btn.is-accent {
  color: var(--accent);
}

.tool-btn.is-accent:hover {
  background-color: var(--accent-soft);
  border-color: var(--accent-soft);
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-left: 2px;
}

.ping-wrap {
  position: relative;
  display: inline-flex;
  width: 8px;
  height: 8px;
}

.brand-name {
  display: none;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  white-space: nowrap;
  color: var(--text-secondary);
}

.bar-divider {
  width: 1px;
  height: 20px;
  flex-shrink: 0;
  background-color: var(--border-color);
}

@media (min-width: 1024px) {
  .brand-name {
    display: inline;
  }
}
</style>
