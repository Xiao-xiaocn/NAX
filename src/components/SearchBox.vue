<script setup>
import { inject, ref, computed, onMounted, onUnmounted } from 'vue'
import { Search, X, ExternalLink } from '@lucide/vue'

const props = defineProps({
  searchEnabled: { type: Boolean, default: true },
})

const {
  query, isFocused, setQuery, clearSearch,
  getSearchEngine, searchExternally,
} = inject('search')

const inputRef = ref(null)

// External search gated by site setting (关闭 = local filtering only, no third-party redirect)
const externalSearchEnabled = computed(() => props.searchEnabled !== false)

function handleInput(e) {
  setQuery(e.target.value)
}

function handleClear() {
  clearSearch()
  inputRef.value?.focus()
}

function handleKeydown(e) {
  if (e.key === 'Escape') {
    handleClear()
    inputRef.value?.blur()
  }
  // Enter → external search in new tab (only when site setting allows)
  if (e.key === 'Enter' && query.value.trim() && externalSearchEnabled.value) {
    e.preventDefault()
    searchExternally(query.value)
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
  <div
    class="relative flex-1 min-w-0 overflow-hidden transition-all duration-500"
    :style="{
      backgroundColor: isFocused ? 'var(--bg-input-focus)' : 'var(--bg-input)',
      borderColor: isFocused ? 'var(--border-input-focus)' : 'var(--border-input)',
      borderRadius: 'var(--radius-md)',
      borderWidth: '1px',
      boxShadow: isFocused ? 'var(--shadow-input-focus)' : 'var(--shadow-input)',
    }"
  >
    <!-- Search icon -->
    <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
      <Search
        :size="15"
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
      :aria-label="externalSearchEnabled ? '搜索导航链接，回车使用第三方搜索' : '搜索本地导航链接'"
      :placeholder="externalSearchEnabled ? '搜索资源...  Ctrl+K 聚焦  回车搜索' : '搜索本地资源...  Ctrl+K 聚焦'"
      class="w-full pl-9 pr-10 sm:pr-20 py-2.5 bg-transparent border-none outline-none text-sm font-medium transition-all duration-300 placeholder:text-[var(--text-placeholder)]"
      :style="{
        color: 'var(--text-primary)',
      }"
      @input="handleInput"
      @focus="isFocused = true"
      @blur="isFocused = false"
      @keydown="handleKeydown"
    />

    <!-- Right side: clear + search engine badge -->
    <div class="absolute inset-y-0 right-2 flex items-center gap-1.5">
      <!-- Clear button -->
      <button
        v-if="query.length > 0"
        @click="handleClear"
        aria-label="清除搜索"
        class="p-1 rounded-md cursor-pointer transition-opacity hover:opacity-80"
        :style="{ color: 'var(--text-muted)' }"
      >
        <X :size="13" :stroke-width="2" />
      </button>

      <!-- Enter → search hint badge (only when external search enabled) -->
      <span
        v-if="query.length > 0 && externalSearchEnabled"
        class="hidden sm:flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded select-none shrink-0"
        :style="{
          backgroundColor: 'var(--bg-badge)',
          color: 'var(--text-muted)',
        }"
      >
        <ExternalLink :size="10" :stroke-width="2" />
        <span>{{ getSearchEngine().label }}</span>
      </span>

      <!-- Keyboard shortcut badge (when empty) -->
      <kbd
        v-else
        class="hidden sm:flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-md border select-none"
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
</template>
