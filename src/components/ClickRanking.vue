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
    <div class="cat-head">
      <span class="cat-glyph">
        <TrendingUp
          :size="15"
          :stroke-width="1.6"
          class="shrink-0"
          style="color: var(--accent)"
        />
      </span>
      <h2 class="cat-name">
        热门排行
      </h2>
      <span class="cat-rule" aria-hidden="true"></span>
      <span class="cat-count">
        {{ top8Links.length }}
      </span>
    </div>

    <!-- Grid follows user's column settings -->
    <div :class="['grid', gridColClass, 'gap-2 sm:gap-4 lg:gap-5']">
      <div
        v-for="(link, index) in top8Links"
        :key="link.id"
        class="relative animate-fade-in"
        :style="{ animationDelay: Math.min(index, 8) * 28 + 'ms' }"
      >
        <span class="rank-badge" :class="{ 'is-top': index < 3 }">{{ index + 1 }}</span>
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
.cat-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.cat-glyph {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border-radius: calc(var(--radius-sm) - 1px);
  background-color: var(--bg-badge);
  border: 1px solid var(--border-card);
}

.cat-name {
  min-width: 0;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.04em;
  line-height: 1.3;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cat-rule {
  flex: 1;
  min-width: 12px;
  height: 1px;
  background: linear-gradient(90deg, var(--border-color), transparent 88%);
}

.cat-count {
  flex-shrink: 0;
  padding: 2px 7px;
  border-radius: 9999px;
  background-color: var(--bg-badge);
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
}

.rank-badge {
  position: absolute;
  top: -7px;
  left: -7px;
  z-index: 10;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 9999px;
  background-color: var(--bg-card);
  border: 1px solid var(--border-card);
  box-shadow: var(--shadow-card);
  color: var(--text-muted);
  font-size: 9px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.rank-badge.is-top {
  background-color: var(--accent);
  border-color: var(--accent);
  color: var(--text-inverse);
  box-shadow: 0 2px 10px var(--accent-glow);
}

@media (max-width: 639px) {
  .cat-rule {
    display: none;
  }

  .cat-count {
    margin-left: auto;
  }
}

.animate-fade-in {
  animation: fadeIn 0.5s cubic-bezier(0.4, 0, 0.2, 1) both;
}
@keyframes fadeIn {
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
