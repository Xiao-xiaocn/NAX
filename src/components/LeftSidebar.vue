<script setup>
import { ref } from 'vue'
import { inject } from 'vue'
import {
  Brain, GitFork, Component, Palette, Cloud, X, Hash,
} from '@lucide/vue'
import { useSidebar } from '../composables/useSidebar'

const { showLeftSidebar, closeLeft } = useSidebar()
const { categories } = inject('navLinks')

const categoryIconMap = { Brain, GitFork, Component, Palette, Cloud }
const activeCategoryId = ref('')

// Scroll to a category section
function scrollToCategory(categoryId) {
  activeCategoryId.value = categoryId
  // On mobile, close the sidebar after click
  if (window.innerWidth < 1024) {
    closeLeft()
    setTimeout(() => scrollTo(categoryId), 120)
  } else {
    scrollTo(categoryId)
  }
}

function scrollTo(categoryId) {
  const el = document.getElementById(`category-${categoryId}`)
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}
</script>

<template>
  <!--
    Responsive sidebar:
    - Mobile (<lg): fixed overlay, slides in from left when open
    - Desktop (lg+): sticky top-0, full viewport height, independent scroll
  -->
  <aside
    class="
      fixed inset-y-0 left-0 z-40 w-64
      lg:sticky lg:top-0 lg:z-auto lg:w-56 lg:h-screen
      flex flex-col border-r
      transition-all duration-300
      overflow-hidden
    "
    :class="showLeftSidebar
      ? 'translate-x-0'
      : '-translate-x-full lg:translate-x-0 lg:!w-0 lg:border-r-0 lg:opacity-0'
    "
    :style="{
      backgroundColor: 'var(--bg-secondary)',
      borderColor: 'var(--border-card)',
      backdropFilter: 'blur(20px)',
      WebkitBackdropFilter: 'blur(20px)',
    }"
    role="navigation"
    aria-label="分类导航"
  >
    <!-- Header -->
    <div
      class="flex items-center justify-between px-5 py-4 border-b shrink-0"
      :style="{ borderColor: 'var(--border-card)' }"
    >
      <h3
        class="text-xs font-black tracking-widest uppercase whitespace-nowrap"
        :style="{ color: 'var(--text-muted)' }"
      >
        快速导航
      </h3>
      <button
        @click="closeLeft"
        aria-label="关闭导航"
        class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70 lg:hidden"
        :style="{ color: 'var(--text-muted)' }"
      >
        <X :size="16" :stroke-width="2" />
      </button>
    </div>

    <!-- Category list -->
    <nav class="flex-1 overflow-y-auto py-3 px-3 space-y-1">
      <button
        v-for="cat in categories"
        :key="cat.id"
        @click="scrollToCategory(cat.id)"
        class="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold rounded-[var(--radius-md)] transition-all duration-200 cursor-pointer select-none text-left group whitespace-nowrap"
        :style="{
          color: activeCategoryId === cat.id ? 'var(--accent)' : 'var(--text-secondary)',
          backgroundColor: activeCategoryId === cat.id ? 'var(--accent-soft)' : 'transparent',
        }"
        @mouseenter="(e) => {
          if (activeCategoryId === cat.id) return;
          e.currentTarget.style.backgroundColor = 'var(--bg-card-hover)';
          e.currentTarget.style.color = 'var(--text-primary)';
        }"
        @mouseleave="(e) => {
          if (activeCategoryId === cat.id) return;
          e.currentTarget.style.backgroundColor = 'transparent';
          e.currentTarget.style.color = 'var(--text-secondary)';
        }"
      >
        <!-- Icon -->
        <component
          :is="categoryIconMap[cat.icon] || Hash"
          :size="17"
          :stroke-width="1.5"
          :color="activeCategoryId === cat.id ? 'var(--accent)' : 'var(--icon-color)'"
          class="shrink-0 transition-colors duration-200"
        />
        <!-- Label -->
        <span class="flex-1 text-left truncate">{{ cat.label }}</span>
      </button>
    </nav>

    <!-- Footer hint -->
    <div
      class="px-5 py-3 border-t shrink-0"
      :style="{ borderColor: 'var(--border-card)' }"
    >
      <p class="text-[10px] leading-relaxed whitespace-nowrap" :style="{ color: 'var(--text-muted)' }">
        点击分类快速定位
      </p>
    </div>
  </aside>

  <!-- Mobile backdrop (subtle, no blur - only on mobile) -->
  <Teleport to="body">
    <Transition name="sidebar-backdrop">
      <div
        v-if="showLeftSidebar"
        class="fixed inset-0 z-30 lg:hidden"
        style="background-color: rgba(0,0,0,0.25);"
        @click="closeLeft"
        aria-hidden="true"
      ></div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sidebar-backdrop-enter-active,
.sidebar-backdrop-leave-active {
  transition: opacity 0.25s ease;
}
.sidebar-backdrop-enter-from,
.sidebar-backdrop-leave-to {
  opacity: 0;
}
</style>
