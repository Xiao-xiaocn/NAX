<script setup>
import { inject, ref, onMounted, onUnmounted } from 'vue'
import { Search, X } from '@lucide/vue'

const { query, isFocused, setQuery, clearSearch } = inject('search')
const inputRef = ref(null)

function handleInput(e) {
  setQuery(e.target.value)
}

function handleClear() {
  clearSearch()
  inputRef.value?.focus()
}

function handleKeydown(e) {
  // Escape to clear
  if (e.key === 'Escape') {
    handleClear()
    inputRef.value?.blur()
  }
}

// Global keyboard shortcut: Ctrl+K / Cmd+K to focus search
function onGlobalKeydown(e) {
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
    e.preventDefault()
    inputRef.value?.focus()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeydown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
})

defineExpose({ inputRef })
</script>

<template>
  <div class="w-full max-w-3xl mx-auto space-y-3">
    <!-- Quick links row -->
    <div
      class="flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs font-semibold tracking-wider uppercase"
      :style="{ color: 'var(--text-muted)' }"
    >
      <span :style="{ color: 'var(--accent)' }">Devv.AI</span>
      <span aria-hidden="true">·</span>
      <span>GitHub</span>
      <span aria-hidden="true">·</span>
      <span>Google</span>
      <span aria-hidden="true">·</span>
      <span>MDN</span>
      <span aria-hidden="true">·</span>
      <span>npm</span>
    </div>

    <!-- Search input -->
    <div
      class="relative overflow-hidden transition-all duration-500"
      :style="{
        backgroundColor: isFocused ? 'var(--bg-input-focus)' : 'var(--bg-input)',
        borderColor: isFocused ? 'var(--border-input-focus)' : 'var(--border-input)',
        borderRadius: 'var(--radius-lg)',
        borderWidth: '1px',
        boxShadow: isFocused ? 'var(--shadow-input-focus)' : 'var(--shadow-input)',
      }"
    >
      <!-- Search icon -->
      <div class="absolute inset-y-0 left-4 flex items-center pointer-events-none">
        <Search
          :size="18"
          :stroke-width="1.5"
          :color="isFocused ? 'var(--accent)' : 'var(--text-muted)'"
          class="transition-colors duration-300"
        />
      </div>

      <!-- Input -->
      <input
        ref="inputRef"
        type="text"
        :value="query"
        role="searchbox"
        aria-label="搜索导航链接"
        placeholder="搜索开发者资源... 按下 Ctrl+K 快速聚焦"
        class="w-full pl-12 pr-20 py-4 bg-transparent border-none outline-none text-base font-medium transition-all duration-300"
        :style="{
          color: 'var(--text-primary)',
          '::placeholder': { color: 'var(--text-placeholder)' },
        }"
        @input="handleInput"
        @focus="isFocused = true"
        @blur="isFocused = false"
        @keydown="handleKeydown"
      />

      <!-- Right side: clear button + shortcut badge -->
      <div class="absolute inset-y-0 right-3 flex items-center gap-2">
        <!-- Clear button -->
        <button
          v-if="query.length > 0"
          @click="handleClear"
          aria-label="清除搜索"
          class="p-1 rounded-md cursor-pointer transition-opacity hover:opacity-80"
          :style="{ color: 'var(--text-muted)' }"
        >
          <X :size="14" :stroke-width="2" />
        </button>

        <!-- Keyboard shortcut badge -->
        <kbd
          class="hidden sm:flex items-center gap-0.5 px-2 py-1 text-[10px] font-mono font-bold rounded-md border select-none"
          :style="{
            backgroundColor: 'var(--kbd-bg)',
            color: 'var(--kbd-text)',
            borderColor: 'var(--kbd-border)',
          }"
        >
          <span>Ctrl</span>
          <span>+</span>
          <span>K</span>
        </kbd>
      </div>
    </div>
  </div>
</template>
