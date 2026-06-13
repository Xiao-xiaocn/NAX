<script setup>
import { provide, onMounted, computed } from 'vue'
import { useRoute } from 'vue-router'
import { useTheme } from './composables/useTheme'
import { useSearch } from './composables/useSearch'
import { useAuth } from './composables/useAuth'
import { useSidebar } from './composables/useSidebar'
import { useClicks } from './composables/useClicks'
import { useNavData } from './composables/useNavData'
import { useEditMode } from './composables/useEditMode'
import { useSiteSettings } from './composables/useSiteSettings'
import { useConfirm } from './composables/useConfirm'
import StatusBar from './components/StatusBar.vue'
import LoginForm from './components/LoginForm.vue'
import LeftSidebar from './components/LeftSidebar.vue'
import RightSidebar from './components/RightSidebar.vue'
import ConfirmModal from './components/ConfirmModal.vue'

const route = useRoute()
const isAdminPage = computed(() => route.path === '/admin')

const theme = useTheme()
const auth = useAuth()
const { navLinks, categories, fetchNavData } = useNavData()
const search = useSearch(navLinks, categories, auth.currentUserId)
const { checkInitStatus } = auth
const sidebar = useSidebar()
const clicks = useClicks()
const { editMode } = useEditMode()
const siteSettings = useSiteSettings()
const confirmCtx = useConfirm()

// Provide theme, search, auth, sidebar, clicks, nav data, site settings, edit mode, and confirm
provide('theme', theme)
provide('search', search)
provide('auth', auth)
provide('sidebar', sidebar)
provide('clicks', clicks)
provide('navLinks', { navLinks, categories })
provide('editMode', editMode)
provide('siteSettings', siteSettings)
provide('confirm', { confirm: confirmCtx.confirm, alert: confirmCtx.alert })

// On mount: check init status first, then everything else
// Body stays hidden (initial-loading) until nav data is loaded — prevents all flashes
onMounted(async () => {
  try {
    await auth.checkInitStatus()
    await siteSettings.fetchSiteSettings()
    siteSettings.applyBranding()
    theme.applyDefaultTheme()
    auth.verifySession()
    // Wait for nav data before revealing the body — prevents all flashes
    await fetchNavData()
    clicks.fetchStats()
    // Auto-open login if system needs initial setup
    if (auth.needsSetup.value && !auth.isLoggedIn.value) {
      auth.openLogin('register')
    }
  } finally {
    // Always reveal body — even if something above threw, don't leave user staring at a blank page
    document.documentElement.removeAttribute('data-no-transition')
    document.documentElement.classList.remove('initial-loading')
    document.documentElement.style.backgroundColor = ''
  }
})
</script>

<template>
  <div class="h-screen flex overflow-hidden" style="background-color: var(--bg-primary); color: var(--text-primary)">
    <!-- Decorative background blobs for glass theme -->
    <div
      v-if="theme.currentTheme.value === 'glass' || theme.currentTheme.value === 'glass-light'"
      aria-hidden="true"
      class="fixed inset-0 pointer-events-none overflow-hidden z-0"
    >
      <!-- Glass (dark): purple/magenta/indigo blobs -->
      <template v-if="theme.currentTheme.value === 'glass'">
        <div class="absolute -top-40 -left-40 w-[600px] h-[600px] rounded-full opacity-[0.07] blur-[80px]"
          style="background: radial-gradient(circle, #8B5CF6 0%, transparent 70%)">
        </div>
        <div class="absolute -bottom-40 -right-40 w-[500px] h-[500px] rounded-full opacity-[0.06] blur-[80px]"
          style="background: radial-gradient(circle, #EC4899 0%, transparent 70%)">
        </div>
        <div class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[400px] h-[400px] rounded-full opacity-[0.04] blur-[100px]"
          style="background: radial-gradient(circle, #6366F1 0%, transparent 70%)">
        </div>
      </template>
      <!-- Glass Light: warm peach/lavender/rose blobs -->
      <template v-if="theme.currentTheme.value === 'glass-light'">
        <div class="absolute -top-32 -right-32 w-[500px] h-[500px] rounded-full opacity-[0.10] blur-[100px]"
          style="background: radial-gradient(circle, #E8C4B8 0%, transparent 70%)">
        </div>
        <div class="absolute -bottom-20 -left-20 w-[450px] h-[450px] rounded-full opacity-[0.08] blur-[90px]"
          style="background: radial-gradient(circle, #C4B5F0 0%, transparent 70%)">
        </div>
        <div class="absolute top-1/3 left-1/2 -translate-x-1/2 w-[350px] h-[350px] rounded-full opacity-[0.06] blur-[110px]"
          style="background: radial-gradient(circle, #F0C4D8 0%, transparent 70%)">
        </div>
      </template>
    </div>

    <!-- Left sidebar (in-flow, pushes content on desktop) -->
    <LeftSidebar />

    <!-- Main content area (flex column: fixed top bar + scrollable grid) -->
    <div class="flex-1 min-w-0 relative z-10 flex flex-col overflow-hidden">
      <!-- Fixed top bar (hidden on admin page) -->
      <div v-if="!isAdminPage" class="shrink-0 px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10">
        <div class="max-w-6xl mx-auto">
          <StatusBar />
        </div>
      </div>
      <!-- Scrollable content -->
      <div class="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 pb-6 sm:pb-10" :class="{ 'pt-6 sm:pt-10': isAdminPage }">
        <div class="max-w-6xl mx-auto">
          <router-view />
        </div>
      </div>
    </div>

    <!-- Right sidebar (overlay via Teleport) -->
    <RightSidebar />

    <!-- Login modal (via Teleport) -->
    <LoginForm />

    <!-- Confirm modal (replaces native confirm/alert) -->
    <ConfirmModal
      :visible="confirmCtx.visible.value"
      :title="confirmCtx.title.value"
      :message="confirmCtx.message.value"
      :type="confirmCtx.type.value"
      :confirm-text="confirmCtx.confirmText.value"
      :cancel-text="confirmCtx.cancelText.value"
      :show-cancel="confirmCtx.showCancel.value"
      :loading="confirmCtx.loading.value"
      :require-input="confirmCtx.requireInput.value"
      @confirm="confirmCtx.onConfirm()"
      @cancel="confirmCtx.onCancel()"
      @close="confirmCtx.onClose()"
    />
  </div>
</template>
