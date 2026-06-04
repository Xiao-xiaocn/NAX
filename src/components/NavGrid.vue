<script setup>
import { inject } from 'vue'
import { Search } from '@lucide/vue'
import NavCard from './NavCard.vue'

const { filteredLinks, isEmpty, query } = inject('search')
</script>

<template>
  <div class="space-y-6">
    <!-- Section header -->
    <div class="flex items-center gap-2">
      <span
        class="w-1.5 h-4 rounded-full flex-shrink-0"
        :style="{ backgroundColor: 'var(--accent)' }"
      ></span>
      <h2
        class="text-xs font-black tracking-widest uppercase"
        :style="{ color: 'var(--text-muted)' }"
      >
        {{ query.trim() ? `搜索结果 (${filteredLinks.length})` : '常用高频开发资源' }}
      </h2>
    </div>

    <!-- Grid -->
    <div
      v-if="filteredLinks.length > 0"
      class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5"
    >
      <div
        v-for="link in filteredLinks"
        :key="link.id"
        class="animate-fade-in"
      >
        <NavCard :link="link" />
      </div>
    </div>

    <!-- Empty state -->
    <div
      v-if="isEmpty"
      class="flex flex-col items-center justify-center py-16 gap-4 animate-scale-in"
    >
      <div
        class="p-4 rounded-full"
        :style="{ backgroundColor: 'var(--bg-badge)' }"
      >
        <Search :size="28" :stroke-width="1.5" :color="'var(--text-muted)'" />
      </div>
      <div class="text-center space-y-1">
        <p class="text-sm font-semibold" :style="{ color: 'var(--text-secondary)' }">
          未找到 "{{ query }}" 的相关结果
        </p>
        <p class="text-xs" :style="{ color: 'var(--text-muted)' }">
          试试其他关键词，如 "AI", "文档", "构建" 或 "数据库"
        </p>
      </div>
    </div>
  </div>
</template>
