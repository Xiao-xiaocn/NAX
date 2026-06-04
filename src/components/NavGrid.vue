<script setup>
import { inject } from 'vue'
import {
  Search, Brain, GitFork, Component, Palette, Cloud, Hash,
} from '@lucide/vue'
import NavCard from './NavCard.vue'

const { groupedFilteredLinks, isEmpty, query, isSearching } = inject('search')

const categoryIconMap = { Brain, GitFork, Component, Palette, Cloud }
</script>

<template>
  <div class="space-y-10">
    <!-- Search banner (shown when searching) -->
    <div
      v-if="isSearching"
      class="flex items-center gap-2"
    >
      <span
        class="w-1.5 h-4 rounded-full flex-shrink-0"
        :style="{ backgroundColor: 'var(--accent)' }"
      ></span>
      <h2
        class="text-xs font-black tracking-widest uppercase"
        :style="{ color: 'var(--text-muted)' }"
      >
        "{{ query }}" 搜索结果 · {{ groupedFilteredLinks.reduce((s, g) => s + g.links.length, 0) }} 个链接
      </h2>
    </div>

    <!-- ═══ CATEGORY GROUPS (always shown, even during search) ═══ -->
    <template v-if="groupedFilteredLinks.length > 0">
      <section
        v-for="group in groupedFilteredLinks"
        :key="group.id"
        :id="`category-${group.id}`"
        class="space-y-4 scroll-mt-6"
      >
        <!-- Category header -->
        <div class="flex items-center gap-2.5">
          <component
            :is="categoryIconMap[group.icon] || Hash"
            :size="16"
            :stroke-width="1.5"
            :color="'var(--accent)'"
            class="shrink-0"
          />
          <h2
            class="text-sm font-black tracking-wider uppercase"
            :style="{ color: 'var(--text-primary)' }"
          >
            {{ group.label }}
          </h2>
          <span
            class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md"
            :style="{
              backgroundColor: 'var(--bg-badge)',
              color: 'var(--text-muted)',
            }"
          >
            {{ group.links.length }}
          </span>
        </div>

        <!-- Category grid -->
        <div
          class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5"
        >
          <div
            v-for="link in group.links"
            :key="link.id"
            class="animate-fade-in"
          >
            <NavCard :link="link" />
          </div>
        </div>
      </section>
    </template>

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

    <!-- Fallback: empty data -->
    <div
      v-if="groupedFilteredLinks.length === 0 && !isEmpty"
      class="flex flex-col items-center justify-center py-16 gap-4 animate-scale-in"
    >
      <div
        class="p-4 rounded-full"
        :style="{ backgroundColor: 'var(--bg-badge)' }"
      >
        <Search :size="28" :stroke-width="1.5" :color="'var(--text-muted)'" />
      </div>
      <p class="text-sm font-semibold" :style="{ color: 'var(--text-secondary)' }">
        暂无导航链接
      </p>
    </div>
  </div>
</template>
