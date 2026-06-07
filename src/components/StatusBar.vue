<script setup>
import { inject, computed } from 'vue'
import { useRouter } from 'vue-router'
import { Menu, Settings, Shield, Pencil } from '@lucide/vue'
import { useSidebar } from '../composables/useSidebar'
import { useEditMode } from '../composables/useEditMode'
import { useNavData } from '../composables/useNavData'
import SearchBox from './SearchBox.vue'

const router = useRouter()
const { currentTheme } = inject('theme')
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
  <div
    class="flex flex-wrap items-center gap-3 p-2.5 sm:p-3 rounded-[var(--radius-lg)] backdrop-blur-xl border"
    :style="{
      backgroundColor: 'var(--navbar-bg)',
      borderColor: 'var(--navbar-border)',
    }"
  >
    <!-- Left: Menu toggle -->
    <button
      @click="toggleLeft"
      aria-label="打开分类导航"
      class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70 select-none shrink-0"
      :style="{ color: 'var(--text-muted)' }"
    >
      <Menu :size="18" :stroke-width="2" />
    </button>

    <!-- Brand (hidden on small mobile when searching) -->
    <div class="flex items-center gap-2 shrink-0">
      <span class="relative flex h-2 w-2 sm:h-2.5 sm:w-2.5">
        <span
          class="animate-ping-slow absolute inline-flex h-full w-full rounded-full opacity-75"
          :style="{ backgroundColor: 'var(--dot-color)' }"
        ></span>
        <span
          class="relative inline-flex rounded-full h-2 w-2 sm:h-2.5 sm:w-2.5"
          :style="{ backgroundColor: 'var(--dot-color)' }"
        ></span>
      </span>
      <span
        class="hidden lg:inline text-xs font-bold tracking-widest uppercase whitespace-nowrap"
        :style="{ color: 'var(--text-secondary)' }"
      >
        {{ displayName }}
      </span>
    </div>

    <!-- Search (always visible, external search gated by site setting) -->
    <SearchBox :searchEnabled="searchEnabled" />

    <!-- Edit mode toggle (logged-in users with customization permission) -->
    <button
      v-if="isLoggedIn && canUserCustomize"
      @click="toggleEditMode"
      :aria-label="editMode ? '退出编辑模式' : '编辑模式'"
      class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70 select-none shrink-0"
      :style="{ color: editMode ? 'var(--accent)' : 'var(--text-muted)' }"
      :title="editMode ? '退出编辑模式' : '编辑模式'"
    >
      <Pencil :size="18" :stroke-width="2" />
    </button>

    <!-- Admin link -->
    <button
      v-if="showAdminLink"
      @click="goAdmin"
      aria-label="管理面板"
      class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70 select-none shrink-0"
      :style="{ color: 'var(--accent)' }"
    >
      <Shield :size="18" :stroke-width="2" />
    </button>

    <!-- Right: Settings toggle -->
    <button
      @click="toggleRight"
      aria-label="打开设置面板"
      class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70 select-none shrink-0"
      :style="{ color: 'var(--text-muted)' }"
    >
      <Settings :size="18" :stroke-width="2" />
    </button>
  </div>
</template>
