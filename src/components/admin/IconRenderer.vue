<script setup>
import { ref, computed } from 'vue'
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

// Favicon loading
const faviconLoaded = ref(false)
const faviconError = ref(false)

const faviconUrl = computed(() => {
  if (!props.url) return ''
  try {
    const host = new URL(props.url).hostname
    return `https://www.google.com/s2/favicons?domain=${host}&sz=32`
  } catch {
    return ''
  }
})

function onFaviconLoad() {
  faviconLoaded.value = true
  faviconError.value = false
}

function onFaviconError() {
  faviconLoaded.value = false
  faviconError.value = true
}
</script>

<template>
  <span class="icon-renderer inline-flex items-center justify-center shrink-0" :style="{ width: size + 'px', height: size + 'px' }">
    <!-- Favicon attempt -->
    <img
      v-if="faviconUrl"
      :src="faviconUrl"
      :width="size"
      :height="size"
      class="rounded object-contain"
      :class="{ 'hidden': !faviconLoaded }"
      @load="onFaviconLoad"
      @error="onFaviconError"
      alt=""
      referrerpolicy="no-referrer"
    />
    <!-- Lucide fallback (shown when favicon not loaded or failed) -->
    <component
      v-show="!faviconLoaded"
      :is="LucideIcon"
      :size="size"
      :stroke-width="strokeWidth"
      :color="'currentColor'"
    />
  </span>
</template>
