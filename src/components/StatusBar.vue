<script setup>
import { inject } from 'vue'
import { LogIn, LogOut, User } from '@lucide/vue'
import ThemeSwitcher from './ThemeSwitcher.vue'

const { currentTheme } = inject('theme')
const { isLoggedIn, openLogin, logout, currentUser } = inject('auth')

const themeLabels = {
  apple: 'Design Spectrum · Apple 极简',
  obsidian: 'Design Spectrum · 暗黑钛金',
  glass: 'Design Spectrum · 奢华玻璃',
  brutal: 'Design Spectrum · 新残酷主义',
}
</script>

<template>
  <div
    class="flex flex-wrap items-center justify-between gap-4 p-3 sm:p-4 rounded-[var(--radius-lg)] backdrop-blur-xl border transition-all duration-500"
    :style="{
      backgroundColor: 'var(--navbar-bg)',
      borderColor: 'var(--navbar-border)',
    }"
  >
    <!-- Left: Brand -->
    <div class="flex items-center gap-3">
      <span class="relative flex h-2.5 w-2.5">
        <span
          class="animate-ping-slow absolute inline-flex h-full w-full rounded-full opacity-75"
          :style="{ backgroundColor: 'var(--dot-color)' }"
        ></span>
        <span
          class="relative inline-flex rounded-full h-2.5 w-2.5"
          :style="{ backgroundColor: 'var(--dot-color)' }"
        ></span>
      </span>
      <span
        class="text-xs font-bold tracking-widest uppercase whitespace-nowrap"
        :style="{ color: 'var(--text-secondary)' }"
      >
        {{ themeLabels[currentTheme.value] || 'Design Spectrum' }}
      </span>
    </div>

    <!-- Center + Right: Auth button + Theme Switcher -->
    <div class="flex items-center gap-3">
      <!-- Login / User button -->
      <button
        v-if="!isLoggedIn"
        @click="openLogin"
        class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-[var(--radius-md)] border cursor-pointer transition-all duration-300 select-none"
        :style="{
          backgroundColor: 'var(--btn-primary-bg)',
          color: 'var(--btn-primary-text)',
          borderColor: 'transparent',
        }"
        @mouseenter="(e) => { e.target.style.backgroundColor = 'var(--btn-primary-hover)'; }"
        @mouseleave="(e) => { e.target.style.backgroundColor = 'var(--btn-primary-bg)'; }"
      >
        <LogIn :size="14" :stroke-width="2" />
        <span>登录</span>
      </button>

      <button
        v-else
        @click="logout"
        class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-[var(--radius-md)] border cursor-pointer transition-all duration-300 select-none"
        :style="{
          backgroundColor: 'var(--bg-badge)',
          color: 'var(--text-secondary)',
          borderColor: 'var(--border-card)',
        }"
        @mouseenter="(e) => { e.target.style.backgroundColor = 'var(--bg-card-hover)'; e.target.style.color = 'var(--text-primary)'; }"
        @mouseleave="(e) => { e.target.style.backgroundColor = 'var(--bg-badge)'; e.target.style.color = 'var(--text-secondary)'; }"
      >
        <User :size="14" :stroke-width="2" />
        <span class="hidden sm:inline">{{ currentUser }}</span>
        <LogOut :size="14" :stroke-width="2" />
      </button>

      <ThemeSwitcher />
    </div>
  </div>
</template>
