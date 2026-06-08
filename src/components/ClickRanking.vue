<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { TrendingUp } from '@lucide/vue'
import { useClicks } from '../composables/useClicks'
import { useGridColumns } from '../composables/useGridColumns'
import NavCard from './NavCard.vue'

const { linkStats, fetchStats } = useClicks()
const auth = inject('auth', null)
const navData = inject('navLinks', null)
const { gridColsMobile, gridColsDesktop } = useGridColumns()

// Leaderboard visibility: 'public' | 'admin' | 'off'
const visibility = ref('off')

// Grid columns — follow user's grid settings (same as NavGrid)
const gridColClass = computed(() => {
  const m = gridColsMobile.value
  const d = gridColsDesktop.value
  const base = m === 0 ? 2 : m
  const sm   = m === 0 ? 2 : m === 1 ? 1 : 2
  const md   = d === 0 ? 3 : Math.max(base, d)
  const lg   = d === 0 ? 4 : d
  return [
    `grid-cols-${base}`,
    `sm:grid-cols-${sm}`,
    `md:grid-cols-${md}`,
    `lg:grid-cols-${lg}`,
  ].join(' ')
})

// Top 8 links sorted by click count — resolve full link objects
const top8Links = computed(() => {
  if (!linkStats.value || Object.keys(linkStats.value).length === 0) return []
  const navLinksArr = navData?.navLinks?.value || []
  const linkMap = {}
  for (const l of navLinksArr) {
    linkMap[l.id] = l
  }

  return Object.entries(linkStats.value)
    .map(([link_id, count]) => {
      const fullLink = linkMap[link_id]
      if (!fullLink) return null
      return { ...fullLink, click_count: Number(count) || 0 }
    })
    .filter(Boolean)
    .sort((a, b) => b.click_count - a.click_count)
    .slice(0, 8)
    .filter(e => e.click_count > 0)
})

const shouldShow = computed(() => {
  if (visibility.value === 'off') return false
  if (top8Links.value.length === 0) return false
  if (visibility.value === 'public') return true
  if (visibility.value === 'admin') return !!(auth?.isAdmin?.value)
  return false
})

async function checkVisibility() {
  try {
    const res = await fetch('/api/clicks/settings/public')
    if (res.ok) {
      const data = await res.json()
      visibility.value = data.leaderboard_visibility || 'off'
    }
  } catch {
    // Offline / error — hide leaderboard
    visibility.value = 'off'
  }
}

onMounted(async () => {
  await checkVisibility()
  if (visibility.value !== 'off') {
    fetchStats()
  }
})
</script>

<template>
  <section
    v-if="shouldShow"
    class="space-y-4 scroll-mt-6"
  >
    <!-- Category header (same style as normal categories) -->
    <div class="flex items-center gap-2.5">
      <TrendingUp
        :size="16"
        :stroke-width="1.5"
        class="shrink-0"
        style="color: var(--accent)"
      />
      <h2
        class="text-sm font-black tracking-wider uppercase"
        :style="{ color: 'var(--text-primary)' }"
      >
        热门排行
      </h2>
      <span
        class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md"
        :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-muted)' }"
      >
        {{ top8Links.length }}
      </span>
    </div>

    <!-- Grid follows user's column settings -->
    <div :class="['grid', gridColClass, 'gap-2 sm:gap-4 lg:gap-5']">
      <div
        v-for="link in top8Links"
        :key="link.id"
        class="animate-fade-in"
      >
        <NavCard
          :link="link"
          :edit-mode="false"
          :is-owner="false"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.animate-fade-in {
  animation: fadeIn 0.5s cubic-bezier(0.4, 0, 0.2, 1);
}
@keyframes fadeIn {
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
