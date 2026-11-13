<script setup>
import { ref, inject, computed } from 'vue'
import { X, Pencil, Trash2 } from '@lucide/vue'
import { useSidebar } from '../composables/useSidebar'
import { useEditMode } from '../composables/useEditMode'
import { useNavData } from '../composables/useNavData'
import IconRenderer from './admin/IconRenderer.vue'

const { showLeftSidebar, closeLeft } = useSidebar()
const { categories } = inject('navLinks')
const auth = inject('auth', null)
const { editMode } = useEditMode()
const { customizationEnabled } = useNavData()

const activeCategoryId = ref('')

const currentUserId = computed(() => auth?.currentUserId?.value || null)
const isSuperAdmin = computed(() => auth?.isSuperAdmin?.value ?? false)

// Can user customize? Per-user override > global setting
const canUserCustomize = computed(() => {
  const override = auth?.canCustomize?.value
  if (override === 1) return true
  if (override === 0) return false
  return customizationEnabled.value
})

function isCategoryOwner(cat) {
  if (!currentUserId.value) return false
  // User's own categories
  if (cat.user_id == currentUserId.value) return true
  // Super admin can manage system default categories
  if (cat.user_id === null && isSuperAdmin.value) return true
  return false
}

const emit = defineEmits(['editCategory', 'deleteCategory'])

// Scroll to a category section
function scrollToCategory(categoryId) {
  activeCategoryId.value = categoryId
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
      backdropFilter: 'blur(20px) saturate(var(--card-saturate, 1))',
      WebkitBackdropFilter: 'blur(20px) saturate(var(--card-saturate, 1))',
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
        <IconRenderer
          :icon="cat.icon"
          :size="17"
          :stroke-width="1.5"
          class="shrink-0 transition-colors duration-200"
          :style="{ color: activeCategoryId === cat.id ? 'var(--accent)' : 'var(--icon-color)' }"
        />
        <!-- Label -->
        <span class="flex-1 text-left truncate">{{ cat.label }}</span>
        <!-- Edit mode buttons -->
        <span v-if="editMode && canUserCustomize && isCategoryOwner(cat)" class="flex items-center gap-0.5 shrink-0" @click.stop>
          <button
            @click.stop="$emit('editCategory', cat)"
            class="p-1 rounded hover:opacity-70"
            :style="{ color: 'var(--text-muted)' }"
            :title="`编辑 ${cat.label}`"
          >
            <Pencil :size="11" :stroke-width="2" />
          </button>
          <button
            @click.stop="$emit('deleteCategory', cat)"
            class="p-1 rounded hover:opacity-70"
            style="color: #EF4444"
            :title="`删除 ${cat.label}`"
          >
            <Trash2 :size="11" :stroke-width="2" />
          </button>
        </span>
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
