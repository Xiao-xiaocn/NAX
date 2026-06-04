<script setup>
import { provide } from 'vue'
import { useTheme } from './composables/useTheme'
import { useSearch } from './composables/useSearch'
import { useAuth } from './composables/useAuth'
import { navLinks } from './data/navLinks'
import StatusBar from './components/StatusBar.vue'
import SearchBox from './components/SearchBox.vue'
import NavGrid from './components/NavGrid.vue'
import LoginForm from './components/LoginForm.vue'

const theme = useTheme()
const search = useSearch(navLinks)
const auth = useAuth()

// Provide theme, search, and auth to all child components
provide('theme', theme)
provide('search', search)
provide('auth', auth)
provide('navLinks', navLinks)
</script>

<template>
  <div class="min-h-screen transition-all duration-500" style="background-color: var(--bg-primary); color: var(--text-primary)">
    <!-- Decorative background blobs for glass theme -->
    <div
      v-if="theme.currentTheme.value === 'glass'"
      aria-hidden="true"
      class="fixed inset-0 pointer-events-none overflow-hidden z-0"
    >
      <div class="absolute -top-40 -left-40 w-[600px] h-[600px] rounded-full opacity-[0.07] blur-[80px]"
        style="background: radial-gradient(circle, #8B5CF6 0%, transparent 70%)">
      </div>
      <div class="absolute -bottom-40 -right-40 w-[500px] h-[500px] rounded-full opacity-[0.06] blur-[80px]"
        style="background: radial-gradient(circle, #EC4899 0%, transparent 70%)">
      </div>
      <div class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[400px] h-[400px] rounded-full opacity-[0.04] blur-[100px]"
        style="background: radial-gradient(circle, #6366F1 0%, transparent 70%)">
      </div>
    </div>

    <div class="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-8 sm:space-y-14">
      <StatusBar />
      <SearchBox />
      <NavGrid />
    </div>

    <!-- Login modal (rendered via Teleport to body) -->
    <LoginForm />
  </div>
</template>
