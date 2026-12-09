<script setup>
import { computed, inject } from 'vue'
import { Layers, Link2 } from '@lucide/vue'
import NavGrid from '../components/NavGrid.vue'
import ClickRanking from '../components/ClickRanking.vue'

const siteSettings = inject('siteSettings', null)
const navData = inject('navLinks', null)
const auth = inject('auth', null)
const search = inject('search', null)

const siteName = computed(() =>
  siteSettings?.siteName?.value || import.meta.env.VITE_SITE_NAME || '极客全栈导航站',
)
const tagline = computed(() =>
  siteSettings?.siteTagline?.value || import.meta.env.VITE_SITE_TAGLINE || '开发者高效资源索引',
)
// While searching, the hero stats follow the filtered results
const categoryCount = computed(() => {
  if (search?.isSearching?.value) return search.groupedFilteredLinks.value.length
  return navData?.categories?.value?.length ?? 0
})
const linkCount = computed(() => {
  if (search?.isSearching?.value) return search.filteredLinks.value.length
  return navData?.navLinks?.value?.length ?? 0
})

// Skip the tagline when it duplicates the site name (common default)
const heroDesc = computed(() => {
  if (tagline.value && tagline.value !== siteName.value) {
    return `${tagline.value}。把常用站点收进一个页面，需要时一步直达。`
  }
  return '把常用站点收进一个页面，需要时一步直达。'
})

const greeting = computed(() => {
  const h = new Date().getHours()
  if (h < 5) return '夜深了'
  if (h < 9) return '早上好'
  if (h < 12) return '上午好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
})
const userName = computed(() => (auth?.isLoggedIn?.value ? auth.currentUser.value : ''))
const today = computed(() =>
  new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }),
)
</script>

<template>
  <div class="home">
    <!-- ═══ Hero masthead ═══ -->
    <header class="hero">
      <div class="hero-copy">
        <p class="hero-eyebrow">
          <span class="eyebrow-bar" aria-hidden="true"></span>
          <span class="eyebrow-text">
            {{ greeting }}<template v-if="userName">，{{ userName }}</template>
          </span>
          <span class="eyebrow-dot" aria-hidden="true"></span>
          <span class="eyebrow-date">{{ today }}</span>
        </p>

        <h1 class="hero-title">{{ siteName }}</h1>

        <p class="hero-desc">
          {{ heroDesc }}
        </p>

        <div class="hero-stats">
          <div class="stat">
            <span class="stat-num">{{ categoryCount }}</span>
            <span class="stat-label">
              <Layers :size="11" :stroke-width="1.8" />
              分类
            </span>
          </div>
          <span class="stat-divider" aria-hidden="true"></span>
          <div class="stat">
            <span class="stat-num">{{ linkCount }}</span>
            <span class="stat-label">
              <Link2 :size="11" :stroke-width="1.8" />
              资源
            </span>
          </div>
        </div>
      </div>
    </header>

    <ClickRanking />
    <NavGrid />
  </div>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  gap: 36px;
  padding-top: 26px;
}

/* ── Hero ── */
.hero {
  position: relative;
  display: flex;
  align-items: center;
  gap: 32px;
  padding: 6px 4px 0;
}

.hero-copy {
  min-width: 0;
  max-width: 620px;
}

.hero-eyebrow {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--text-muted);
  animation: heroIn 0.55s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.eyebrow-bar {
  width: 22px;
  height: 2px;
  border-radius: 2px;
  background-color: var(--accent);
  flex-shrink: 0;
}

.eyebrow-text {
  color: var(--text-secondary);
  white-space: nowrap;
}

.eyebrow-dot {
  width: 3px;
  height: 3px;
  border-radius: 9999px;
  background-color: var(--text-muted);
  opacity: 0.6;
  flex-shrink: 0;
}

.eyebrow-date {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.hero-title {
  margin-top: 12px;
  font-size: clamp(28px, 3.6vw, 42px);
  font-weight: 900;
  line-height: 1.08;
  letter-spacing: -0.015em;
  color: var(--text-primary);
  text-wrap: balance;
  animation: heroIn 0.55s cubic-bezier(0.22, 1, 0.36, 1) 60ms both;
}

.hero-desc {
  margin-top: 10px;
  max-width: 46ch;
  font-size: 13px;
  line-height: 1.75;
  color: var(--text-muted);
  animation: heroIn 0.55s cubic-bezier(0.22, 1, 0.36, 1) 120ms both;
}

.hero-stats {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 20px;
  animation: heroIn 0.55s cubic-bezier(0.22, 1, 0.36, 1) 180ms both;
}

.stat {
  display: flex;
  align-items: baseline;
  gap: 7px;
}

.stat-num {
  font-size: 21px;
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}

.stat-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.stat-divider {
  width: 1px;
  height: 18px;
  background-color: var(--border-color);
}

@keyframes heroIn {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 639px) {
  .home {
    gap: 28px;
    padding-top: 18px;
  }

  .hero {
    padding: 0;
  }

  .hero-eyebrow {
    flex-wrap: wrap;
    row-gap: 4px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero-eyebrow,
  .hero-title,
  .hero-desc,
  .hero-stats {
    animation: none;
  }
}
</style>
