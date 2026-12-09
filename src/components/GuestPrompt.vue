<script setup>
import { ref, inject, onMounted, onUnmounted, watch } from 'vue'
import { LogIn, X } from '@lucide/vue'

const auth = inject('auth', null)

const STORAGE_KEY = 'nax-guest-prompt-seen'
const visible = ref(false)
let timer = null

function hasSeen() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function markSeen() {
  try {
    localStorage.setItem(STORAGE_KEY, '1')
  } catch { /* storage unavailable — prompt may show again next visit */ }
}

function shouldShow() {
  return !!auth &&
    !auth.isLoggedIn.value &&
    !auth.needsSetup.value &&
    !auth.showModal.value
}

function dismiss() {
  visible.value = false
  markSeen()
}

function goLogin() {
  markSeen()
  visible.value = false
  auth?.openLogin('login')
}

function onKeydown(e) {
  if (e.key === 'Escape' && visible.value) dismiss()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  if (hasSeen()) return
  // Already signed in (restored session) — no need to prompt later
  if (auth?.isLoggedIn?.value) {
    markSeen()
    return
  }
  timer = setTimeout(() => {
    if (shouldShow()) visible.value = true
  }, 900)
})

onUnmounted(() => {
  if (timer) clearTimeout(timer)
  window.removeEventListener('keydown', onKeydown)
})

// Logging in while the prompt is visible (or waiting) — never prompt afterwards
watch(() => auth?.isLoggedIn?.value, (loggedIn) => {
  if (loggedIn) {
    visible.value = false
    markSeen()
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="guest-prompt">
      <div
        v-if="visible"
        class="fixed inset-0 z-[90] flex items-center justify-center p-4 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-prompt-title"
      >
        <!-- Backdrop -->
        <div class="absolute inset-0 bg-black/45 backdrop-blur-sm" @click="dismiss"></div>

        <!-- Card -->
        <div
          class="guest-prompt-card relative w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }"
        >
          <button
            @click="dismiss"
            class="absolute top-3 right-3 p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
            :style="{ color: 'var(--text-muted)' }"
            aria-label="关闭"
          >
            <X :size="16" :stroke-width="2" />
          </button>

          <div class="px-6 pt-8 pb-6 text-center space-y-4">
            <div
              class="mx-auto w-12 h-12 rounded-2xl flex items-center justify-center"
              :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }"
            >
              <LogIn :size="22" :stroke-width="1.5" />
            </div>

            <div class="space-y-1.5">
              <h3
                id="guest-prompt-title"
                class="text-base font-black tracking-tight"
                :style="{ color: 'var(--text-primary)' }"
              >
                登录解锁完整导航
              </h3>
              <p class="text-xs leading-relaxed" :style="{ color: 'var(--text-muted)' }">
                你正在以访客身份浏览。登录后可查看仅登录可见的分类与链接，
                以及更多个性化功能。
              </p>
            </div>

            <div class="flex items-center gap-2 pt-1">
              <button
                @click="dismiss"
                class="flex-1 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all duration-200 hover:opacity-80"
                :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
              >
                先随便看看
              </button>
              <button
                @click="goLogin"
                class="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all duration-200 hover:opacity-85"
                :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
              >
                <LogIn :size="13" :stroke-width="2" />
                登录 / 注册
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.guest-prompt-enter-active,
.guest-prompt-leave-active {
  transition: opacity 200ms ease;
}

.guest-prompt-enter-from,
.guest-prompt-leave-to {
  opacity: 0;
}

.guest-prompt-card {
  animation: guestPromptIn 240ms cubic-bezier(0.2, 0.9, 0.3, 1);
}

@keyframes guestPromptIn {
  from {
    opacity: 0;
    transform: scale(0.96) translateY(8px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .guest-prompt-card {
    animation: none;
  }
}
</style>
