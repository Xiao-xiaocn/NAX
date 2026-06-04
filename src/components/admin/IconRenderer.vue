<script setup>
import { ref, computed, watch } from 'vue'
import {
  GitFork, Brain, Sparkles, BookOpen, MessageCircle,
  Package, Zap, Palette, Component, PenTool,
  Triangle, LineChart, Database, FileCode, Command,
  Circle, Globe, Bot, Wrench, Cpu, Cloud,
  Camera, Music, Video, ShoppingBag, Heart, Hash,
} from '@lucide/vue'

const props = defineProps({
  url: { type: String, default: '' },
  icon: { type: String, default: 'Circle' },
  size: { type: Number, default: 20 },
  strokeWidth: { type: Number, default: 1.5 },
})

const iconMap = {
  GitFork, Brain, Sparkles, BookOpen, MessageCircle,
  Package, Zap, Palette, Component, PenTool,
  Triangle, LineChart, Database, FileCode, Command,
  Circle, Globe, Bot, Wrench, Cpu, Cloud,
  Camera, Music, Video, ShoppingBag, Heart, Hash,
}

const LucideIcon = computed(() => iconMap[props.icon] || Circle)

// ── Mode detection ──────────────────────────────

// Mode 1: icon is a URL → show it directly
const isIconUrl = computed(() =>
  props.icon && (props.icon.startsWith('http://') || props.icon.startsWith('https://'))
)

// Mode 2: url is provided (link context) → try favicon, fallback to Lucide
const isFaviconMode = computed(() => !isIconUrl.value && !!props.url)

// Mode 3: icon-only (category context) → show Lucide directly
const isLucideOnly = computed(() => !isIconUrl.value && !props.url)

// ── Favicon sources ─────────────────────────────

const currentSrcIndex = ref(0)

const faviconSources = computed(() => {
  if (!props.url) return []
  try {
    const u = new URL(props.url)
    const host = u.hostname
    return [
      `/api/favicon/${host}`,
      `https://favicon.im/${host}`,
      `${u.origin}/favicon.ico`,
    ]
  } catch {
    return []
  }
})

// Show favicon <img> while loading; hide when Lucide should show
const showFaviconImg = ref(isFaviconMode.value)

function onFaviconLoad() {
  // Favicon loaded successfully — hide Lucide
}

function onFaviconError() {
  if (currentSrcIndex.value < faviconSources.value.length - 1) {
    currentSrcIndex.value++
  } else {
    // All sources failed, hide favicon img → Lucide shows
    showFaviconImg.value = false
  }
}

// Reset when url changes
watch(() => props.url, () => {
  currentSrcIndex.value = 0
  showFaviconImg.value = true
})
</script>

<template>
  <span
    class="icon-renderer inline-flex items-center justify-center shrink-0 relative"
    :style="{ width: size + 4 + 'px', height: size + 4 + 'px' }"
  >
    <!-- Mode 1: Custom icon URL -->
    <img
      v-if="isIconUrl"
      :src="icon"
      :width="size"
      :height="size"
      class="rounded object-contain"
      alt=""
      referrerpolicy="no-referrer"
    />

    <!-- Mode 2: Favicon from link URL (with Lucide fallback) -->
    <template v-else-if="isFaviconMode">
      <img
        v-if="showFaviconImg && faviconSources.length > 0"
        :key="currentSrcIndex"
        :src="faviconSources[currentSrcIndex]"
        :width="size"
        :height="size"
        class="rounded object-contain"
        @load="onFaviconLoad"
        @error="onFaviconError"
        alt=""
        referrerpolicy="no-referrer"
      />
      <component
        v-if="!showFaviconImg || faviconSources.length === 0"
        :is="LucideIcon"
        :size="size"
        :stroke-width="strokeWidth"
        :color="'currentColor'"
      />
    </template>

    <!-- Mode 3: Lucide-only (category icons etc.) -->
    <component
      v-else-if="isLucideOnly"
      :is="LucideIcon"
      :size="size"
      :stroke-width="strokeWidth"
      :color="'currentColor'"
    />
  </span>
</template>
