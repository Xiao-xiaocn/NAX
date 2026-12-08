<script setup>
defineProps({
  modelValue: { type: [String, Number, Boolean], default: null },
  options: { type: Array, required: true },
})

const emit = defineEmits(['update:modelValue'])

function select(value) {
  emit('update:modelValue', value)
}
</script>

<template>
  <div
    class="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-lg border shrink-0"
    :style="{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-card)' }"
    role="group"
  >
    <button
      v-for="opt in options"
      :key="String(opt.value)"
      type="button"
      @click="select(opt.value)"
      :aria-pressed="modelValue === opt.value"
      class="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer"
      :style="modelValue === opt.value
        ? { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', boxShadow: 'var(--shadow-card)' }
        : { color: 'var(--text-muted)' }"
    >
      <component v-if="opt.icon" :is="opt.icon" :size="11" :stroke-width="1.5" />
      {{ opt.label }}
    </button>
  </div>
</template>
