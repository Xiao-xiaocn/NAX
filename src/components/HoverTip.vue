<template>
  <span
    ref="triggerEl"
    class="hover-tip-trigger"
    @mouseenter="scheduleShow"
    @mouseleave="hide"
    @focusin="scheduleShow"
    @focusout="hide"
  >
    <slot />
  </span>

  <Teleport to="body">
    <Transition name="hover-tip">
      <div v-if="visible" ref="tipEl" class="hover-tip" role="tooltip" :style="tipStyle">
        <slot name="content">
          <span class="hover-tip-text">{{ content }}</span>
        </slot>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useSlots } from 'vue'

const props = defineProps({
  content: { type: String, default: '' },
  maxWidth: { type: Number, default: 300 },
  delay: { type: Number, default: 140 },
})

const slots = useSlots()
const triggerEl = ref(null)
const tipEl = ref(null)
const visible = ref(false)
const pos = reactive({ top: 0, left: 0 })
let timer = null

const tipStyle = computed(() => ({
  top: `${pos.top}px`,
  left: `${pos.left}px`,
  maxWidth: `${props.maxWidth}px`,
}))

function scheduleShow() {
  if (!props.content && !slots.content) return
  clearTimeout(timer)
  timer = setTimeout(show, props.delay)
}

async function show() {
  visible.value = true
  await nextTick()
  place()
}

function place() {
  const tip = tipEl.value
  const trigger = triggerEl.value
  if (!tip || !trigger) return
  const rect = trigger.getBoundingClientRect()
  const box = tip.getBoundingClientRect()
  const margin = 10
  let top = rect.top - box.height - 8
  if (top < margin) top = rect.bottom + 8
  if (top + box.height > window.innerHeight - margin) top = window.innerHeight - box.height - margin
  let left = rect.left + rect.width / 2 - box.width / 2
  left = Math.max(margin, Math.min(left, window.innerWidth - box.width - margin))
  pos.top = Math.round(top)
  pos.left = Math.round(left)
}

function hide() {
  clearTimeout(timer)
  visible.value = false
}

function onViewportChange() {
  if (visible.value) hide()
}

onMounted(() => {
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
})
</script>

<style scoped>
.hover-tip-trigger {
  display: block;
  min-width: 0;
}

.hover-tip {
  position: fixed;
  z-index: 9999;
  padding: 7px 10px;
  border-radius: 10px;
  background-color: var(--bg-card);
  border: 1px solid var(--border-card);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.16), 0 2px 8px rgba(0, 0, 0, 0.06);
  color: var(--text-primary);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.6;
  text-align: left;
  overflow-wrap: anywhere;
  pointer-events: none;
}

.hover-tip-text {
  display: block;
}

.hover-tip-enter-active,
.hover-tip-leave-active {
  transition: opacity 0.13s ease, transform 0.13s ease;
}

.hover-tip-enter-from,
.hover-tip-leave-to {
  opacity: 0;
  transform: translateY(3px);
}

@media (prefers-reduced-motion: reduce) {
  .hover-tip-enter-active,
  .hover-tip-leave-active {
    transition: none;
  }
}
</style>
