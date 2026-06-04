<script setup>
import { computed, inject } from 'vue'
import {
  ArrowUpRight, MousePointerClick, Pencil, Trash2,
} from '@lucide/vue'
import IconRenderer from './admin/IconRenderer.vue'

const props = defineProps({
  link: { type: Object, required: true },
  editMode: { type: Boolean, default: false },
  isOwner: { type: Boolean, default: false },
})

const emit = defineEmits(['edit', 'delete'])

const clicks = inject('clicks', null)

const clickCount = computed(() => {
  if (!clicks) return props.link.clicks || ''
  return clicks.getFormattedClicks(props.link.id)
})

function handleClick() {
  if (clicks) {
    clicks.recordClick(props.link.id)
  }
}
</script>

<template>
  <a
    :href="link.url"
    target="_blank"
    rel="noopener noreferrer"
    :aria-label="`打开 ${link.title} — ${link.description}`"
    class="group relative block p-5 transition-all duration-300 cursor-pointer border select-none"
    :style="{
      backgroundColor: 'var(--bg-card)',
      borderColor: 'var(--border-card)',
      borderRadius: 'var(--radius-lg)',
      boxShadow: 'var(--shadow-card)',
    }"
    @click="handleClick"
    @mouseenter="(e) => {
      e.currentTarget.style.backgroundColor = 'var(--bg-card-hover)';
      e.currentTarget.style.boxShadow = 'var(--shadow-card-hover)';
      e.currentTarget.style.transform = 'translateY(-2px)';
    }"
    @mouseleave="(e) => {
      e.currentTarget.style.backgroundColor = 'var(--bg-card)';
      e.currentTarget.style.boxShadow = 'var(--shadow-card)';
      e.currentTarget.style.transform = 'translateY(0)';
    }"
    @mousedown="(e) => {
      e.currentTarget.style.transform = 'scale(0.985)';
    }"
    @mouseup="(e) => {
      e.currentTarget.style.transform = 'translateY(-2px)';
    }"
  >
    <!-- Edit overlay (appears in edit mode when user owns this link) -->
    <div
      v-if="editMode && isOwner"
      class="absolute top-2 right-2 flex items-center gap-0.5 z-10 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
    >
      <button
        @click.prevent.stop="$emit('edit', link)"
        class="p-1.5 rounded-lg cursor-pointer transition-all duration-150 hover:scale-110"
        :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border-card)' }"
        :aria-label="`编辑 ${link.title}`"
      >
        <Pencil :size="11" :stroke-width="2" />
      </button>
      <button
        @click.prevent.stop="$emit('delete', link)"
        class="p-1.5 rounded-lg cursor-pointer transition-all duration-150 hover:scale-110"
        :style="{ backgroundColor: 'var(--bg-card)', color: '#EF4444', border: '1px solid var(--border-card)' }"
        :aria-label="`删除 ${link.title}`"
      >
        <Trash2 :size="11" :stroke-width="2" />
      </button>
    </div>

    <!-- Card content -->
    <div class="flex items-center gap-4">
      <!-- Icon container -->
      <div
        class="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors duration-300"
        :style="{
          backgroundColor: 'var(--bg-badge)',
          borderColor: 'var(--border-card)',
          borderWidth: '1px',
        }"
      >
        <IconRenderer
          :url="link.url"
          :icon="link.icon"
          :size="24"
          :stroke-width="1.5"
          style="color: var(--icon-color)"
        />
      </div>

      <!-- Text -->
      <div class="overflow-hidden min-w-0 space-y-0.5 flex-1">
        <div class="flex items-center gap-1.5">
          <h4
            class="text-sm font-bold tracking-tight truncate"
            :style="{ color: 'var(--text-primary)' }"
          >
            {{ link.title }}
          </h4>
          <ArrowUpRight
            :size="12"
            :stroke-width="2.5"
            :color="'var(--text-muted)'"
            class="opacity-0 group-hover:opacity-100 transition-all duration-200 shrink-0 translate-x-1 group-hover:translate-x-0"
          />
        </div>
        <p
          class="text-xs leading-relaxed truncate"
          :style="{ color: 'var(--text-muted)' }"
        >
          {{ link.description }}
        </p>
      </div>

      <!-- Click count badge -->
      <div
        v-if="clickCount"
        class="flex items-center gap-1 shrink-0 opacity-40 group-hover:opacity-70 transition-opacity duration-300"
        :style="{ color: 'var(--text-muted)' }"
      >
        <MousePointerClick :size="11" :stroke-width="1.5" />
        <span class="text-[10px] font-semibold tabular-nums">{{ clickCount }}</span>
      </div>
    </div>

    <!-- Hover glow line (bottom edge) -->
    <div
      class="absolute bottom-0 left-4 right-4 h-[1px] opacity-0 group-hover:opacity-100 transition-opacity duration-300 rounded-full"
      :style="{ background: `linear-gradient(90deg, transparent, var(--accent), transparent)` }"
    ></div>
  </a>
</template>
