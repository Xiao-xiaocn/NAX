<script setup>
import { inject, computed } from 'vue'
import { Monitor, Moon, Sparkles, Zap } from '@lucide/vue'

const { currentTheme, setTheme, themes } = inject('theme')

const iconMap = { Monitor, Moon, Sparkles, Zap }

function handleThemeChange(themeId) {
  setTheme(themeId)
}
</script>

<template>
  <div
    class="flex p-1 rounded-[var(--radius-xl)] border transition-all duration-500"
    :style="{
      backgroundColor: 'var(--bg-secondary)',
      borderColor: 'var(--border-color)',
    }"
    role="radiogroup"
    aria-label="主题切换"
  >
    <button
      v-for="t in themes"
      :key="t.id"
      :aria-pressed="currentTheme.value === t.id"
      :aria-label="`切换至${t.label}主题`"
      class="relative flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-semibold rounded-[var(--radius-lg)] transition-all duration-300 cursor-pointer select-none"
      :class="[
        currentTheme.value === t.id
          ? 'shadow-sm'
          : 'hover:opacity-80'
      ]"
      :style="currentTheme.value === t.id
        ? { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }
        : { color: 'var(--text-muted)' }
      "
      @click="handleThemeChange(t.id)"
    >
      <component
        :is="iconMap[t.icon]"
        :size="14"
        :stroke-width="2"
        :color="currentTheme.value === t.id ? 'var(--accent)' : 'var(--text-muted)'"
      />
      <span class="hidden sm:inline">{{ t.label }}</span>
    </button>
  </div>
</template>
