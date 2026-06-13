<template>
  <div class="custom-select" ref="selectRef">
    <button
      type="button"
      class="custom-select-trigger"
      :class="{ 'custom-select-trigger--open': open }"
      :disabled="disabled"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <slot name="prefix" />
      <span
        v-if="selectedLabel"
        class="custom-select-text"
        :class="{ 'custom-select-text--placeholder': !modelValue && placeholder }"
      >{{ selectedLabel }}</span>
      <span v-else class="custom-select-text custom-select-text--placeholder">
        {{ placeholder || '请选择...' }}
      </span>
      <svg
        class="custom-select-chevron"
        :class="{ 'custom-select-chevron--open': open }"
        width="14" height="14" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" stroke-width="2.5"
        stroke-linecap="round" stroke-linejoin="round"
      >
        <polyline points="6 9 12 15 18 9" />
      </svg>
    </button>

    <Teleport to="body">
      <Transition name="dropdown">
        <div
          v-if="open"
          class="custom-select-dropdown"
          :style="dropdownStyle"
          ref="dropdownRef"
        >
          <div
            v-for="(opt, idx) in options"
            :key="opt.value"
            class="custom-select-option"
            :class="{
              'custom-select-option--selected': opt.value === modelValue,
              'custom-select-option--active': idx === activeIdx,
            }"
            @click="select(opt.value)"
            @mouseenter="activeIdx = idx"
          >
            {{ opt.label }}
          </div>
          <div v-if="options.length === 0" class="custom-select-empty">
            无可用选项
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'

const props = defineProps({
  modelValue: { type: [String, Number], default: null },
  options: { type: Array, default: () => [] },       // [{ value, label }]
  placeholder: { type: String, default: '请选择...' },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'change'])

// ── state ──

const open = ref(false)
const activeIdx = ref(-1)
const selectRef = ref(null)
const dropdownRef = ref(null)
const dropdownStyle = ref({})

// ── computed ──

const selectedLabel = computed(() => {
  const found = props.options.find(o => o.value === props.modelValue)
  return found ? found.label : props.modelValue || ''
})

// ── positioning ──

function updatePosition() {
  if (!selectRef.value) return
  const rect = selectRef.value.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const left = rect.left
  const gap = 4
  const maxHeight = 240
  const spaceBelow = vh - rect.bottom - gap
  const spaceAbove = rect.top - gap

  // Flip above if not enough space below and more space above
  const flip = spaceBelow < maxHeight && spaceAbove > spaceBelow
  const top = flip ? rect.top - gap : rect.bottom + gap

  dropdownStyle.value = {
    position: 'fixed',
    top: top + 'px',
    left: left + 'px',
    minWidth: rect.width + 'px',
    maxWidth: Math.min(360, vw - 16) + 'px',
    maxHeight: Math.min(maxHeight, (flip ? spaceAbove : spaceBelow)) + 'px',
    // Anchor transform-origin to the attached edge
    transformOrigin: flip ? 'bottom left' : 'top left',
    zIndex: 9999,
  }
}

// ── methods ──

function toggle() {
  if (props.disabled) return
  if (open.value) {
    close()
  } else {
    openMenu()
  }
}

function openMenu() {
  if (props.disabled) return
  // Find active index
  activeIdx.value = props.options.findIndex(o => o.value === props.modelValue)
  open.value = true
  nextTick(() => {
    updatePosition()
    scrollToActive()
  })
}

function close() {
  open.value = false
  activeIdx.value = -1
}

function select(value) {
  emit('update:modelValue', value)
  emit('change', value)
  nextTick(() => close())
}

function scrollToActive() {
  if (!dropdownRef.value) return
  const el = dropdownRef.value.querySelector('.custom-select-option--active')
  if (el) el.scrollIntoView({ block: 'nearest' })
}

// ── keyboard ──

function onTriggerKeydown(e) {
  switch (e.key) {
    case 'ArrowDown':
    case 'ArrowUp':
      e.preventDefault()
      openMenu()
      break
    case 'Enter':
    case ' ':
      e.preventDefault()
      toggle()
      break
  }
}

function onKeydown(e) {
  if (!open.value) return
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault()
      activeIdx.value = Math.min(activeIdx.value + 1, props.options.length - 1)
      nextTick(scrollToActive)
      break
    case 'ArrowUp':
      e.preventDefault()
      activeIdx.value = Math.max(activeIdx.value - 1, 0)
      nextTick(scrollToActive)
      break
    case 'Enter':
      e.preventDefault()
      if (activeIdx.value >= 0 && activeIdx.value < props.options.length) {
        select(props.options[activeIdx.value].value)
      }
      break
    case 'Escape':
      e.preventDefault()
      close()
      break
  }
}

// ── lifecycle ──

function onClickOutside(e) {
  if (
    selectRef.value && !selectRef.value.contains(e.target) &&
    dropdownRef.value && !dropdownRef.value.contains(e.target)
  ) {
    close()
  }
}

function onResize() {
  if (open.value) updatePosition()
}

let scrollParent = null

function findScrollParent(el) {
  while (el && el !== document.body) {
    const style = window.getComputedStyle(el)
    const overflow = style.overflowY || style.overflow
    if (overflow === 'auto' || overflow === 'scroll') return el
    el = el.parentElement
  }
  return null
}

onMounted(() => {
  document.addEventListener('click', onClickOutside)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onResize)
  scrollParent = findScrollParent(selectRef.value)
  if (scrollParent) scrollParent.addEventListener('scroll', onResize)
})

onUnmounted(() => {
  document.removeEventListener('click', onClickOutside)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onResize)
  if (scrollParent) scrollParent.removeEventListener('scroll', onResize)
})
</script>

<style scoped>
/* ── Container ── */
.custom-select {
  position: relative;
  display: block;
  width: 100%;
}

/* ── Trigger ── */
.custom-select-trigger {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--border-input);
  border-radius: 8px;
  background: var(--bg-input);
  color: var(--text-primary);
  font-size: 0.75rem;
  font-weight: 500;
  line-height: 1.25rem;
  cursor: pointer;
  transition: border-color 200ms, box-shadow 200ms;
  text-align: left;
  outline: none !important;
}

.custom-select-trigger:focus-visible {
  box-shadow: 0 0 0 1px var(--accent);
}

.custom-select-trigger--open {
  border-color: var(--border-input-focus);
  box-shadow: 0 0 0 1px var(--accent);
}

.custom-select-trigger:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ── Text ── */
.custom-select-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.custom-select-text--placeholder {
  color: var(--text-muted);
}

/* ── Chevron ── */
.custom-select-chevron {
  flex-shrink: 0;
  color: var(--text-muted);
  transition: transform 200ms;
}

.custom-select-chevron--open {
  transform: rotate(180deg);
}

/* ── Dropdown ── */
.custom-select-dropdown {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  box-shadow: var(--shadow-card-hover);
  max-height: 240px;
  overflow-y: auto;
  padding: 4px;
}

.custom-select-option {
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--text-primary);
  cursor: pointer;
  transition: background-color 120ms;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.custom-select-option--active,
.custom-select-option:hover {
  background: var(--accent-soft);
}

.custom-select-option--selected {
  color: var(--accent);
  font-weight: 600;
}

.custom-select-empty {
  padding: 0.75rem;
  text-align: center;
  font-size: 0.75rem;
  color: var(--text-muted);
}

/* ── Dropdown transition ── */
.dropdown-enter-active {
  transition: opacity 150ms ease, transform 150ms ease;
  transform-origin: top left;
}
.dropdown-leave-active {
  transition: opacity 100ms ease, transform 100ms ease;
  transform-origin: top left;
}
.dropdown-enter-from {
  opacity: 0;
  transform: scale(0.96) translateY(-4px);
}
.dropdown-leave-to {
  opacity: 0;
  transform: scale(0.96) translateY(-4px);
}
</style>
