<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { AlertTriangle, Info, CheckCircle2, X, Keyboard } from '@lucide/vue'

const props = defineProps({
  visible: Boolean,
  title: { type: String, default: '确认操作' },
  message: { type: String, default: '' },
  type: { type: String, default: 'warning' },
  confirmText: { type: String, default: '确认' },
  cancelText: { type: String, default: '取消' },
  showCancel: { type: Boolean, default: true },
  loading: { type: Boolean, default: false },
  /** 需要用户手动输入的确认文本（如 "确认删除"），空字符串则不需要 */
  requireInput: { type: String, default: '' },
})

const emit = defineEmits(['confirm', 'cancel', 'close'])

const inputValue = ref('')

// Reset input when modal opens/closes
watch(() => props.visible, (val) => {
  if (val) inputValue.value = ''
})

const canConfirm = computed(() => {
  if (!props.requireInput) return true
  return inputValue.value.trim() === props.requireInput
})

const typeConfig = {
  danger:  { icon: AlertTriangle,  bg: 'rgba(239,68,68,0.08)',  color: '#EF4444', btnBg: '#EF4444', btnHover: '#DC2626' },
  warning: { icon: AlertTriangle,  bg: 'rgba(234,179,8,0.08)',  color: '#EAB308', btnBg: '#EAB308', btnHover: '#CA8A04' },
  info:    { icon: Info,           bg: 'rgba(99,102,241,0.08)', color: '#6366F1', btnBg: '#6366F1', btnHover: '#4F46E5' },
  success: { icon: CheckCircle2,   bg: 'rgba(34,197,94,0.08)',  color: '#22C55E', btnBg: '#22C55E', btnHover: '#16A34A' },
}

const current = typeConfig[props.type] || typeConfig.warning

// Esc cancels the dialog (capture phase)
function onEscapeKey(e) {
  if (!props.visible) return
  if (e.key !== 'Escape' && e.key !== 'Esc' && e.keyCode !== 27) return
  if (props.loading) return
  emit('cancel')
  emit('close')
}

onMounted(() => document.addEventListener('keydown', onEscapeKey, true))
onUnmounted(() => document.removeEventListener('keydown', onEscapeKey, true))

function handleConfirm() {
  if (!canConfirm.value) return
  inputValue.value = ''
  emit('confirm')
}
</script>

<template>
  <Teleport to="body">
    <Transition name="cfm">
      <div
        v-if="visible"
        class="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6"
      >
        <div class="absolute inset-0 bg-black/45 backdrop-blur-sm transition-opacity duration-300"></div>

        <div
          class="relative w-full max-w-sm rounded-2xl border shadow-2xl overflow-hidden animate-scale-in"
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-card)',
          }"
        >
          <!-- Header -->
          <div class="flex items-center justify-between px-5 py-4 border-b" :style="{ borderColor: 'var(--border-card)' }">
            <div class="flex items-center gap-2.5">
              <div
                class="w-8 h-8 rounded-full flex items-center justify-center"
                :style="{ backgroundColor: current.bg }"
              >
                <component :is="current.icon" :size="16" :stroke-width="1.5" :color="current.color" />
              </div>
              <h3 class="text-sm font-black tracking-tight" :style="{ color: 'var(--text-primary)' }">
                {{ title }}
              </h3>
            </div>
            <button
              v-if="showCancel"
              @click="$emit('cancel'); $emit('close')"
              class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
              :style="{ color: 'var(--text-muted)' }"
            >
              <X :size="16" :stroke-width="2" />
            </button>
          </div>

          <!-- Body -->
          <div class="px-5 py-5 space-y-4">
            <p class="text-sm leading-relaxed whitespace-pre-wrap" :style="{ color: 'var(--text-secondary)' }">
              {{ message }}
            </p>

            <!-- 输入确认模式 -->
            <div v-if="requireInput" class="space-y-2">
              <p class="text-[11px] font-semibold" :style="{ color: 'var(--text-muted)' }">
                请输入 <span class="font-black select-all" :style="{ color: 'var(--accent)' }">"{{ requireInput }}"</span> 以确认操作
              </p>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <Keyboard :size="13" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input
                  v-model="inputValue"
                  type="text"
                  :placeholder="`请输入 ${requireInput}`"
                  autocomplete="off"
                  spellcheck="false"
                  class="w-full pl-8 pr-3 py-2 text-xs font-medium border rounded-md outline-none transition-all duration-200"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    borderColor: inputValue && !canConfirm ? '#EF4444' : 'var(--border-input)',
                  }"
                  @keyup.enter="handleConfirm"
                />
              </div>
            </div>
          </div>

          <!-- Footer -->
          <div class="flex items-center justify-end gap-2.5 px-5 py-4 border-t" :style="{ borderColor: 'var(--border-card)' }">
            <button
              v-if="showCancel"
              @click="$emit('cancel'); $emit('close')"
              :disabled="loading"
              class="px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 hover:opacity-80 disabled:opacity-50"
              :style="{
                backgroundColor: 'var(--btn-secondary-bg)',
                color: 'var(--btn-secondary-text)',
              }"
            >
              {{ cancelText }}
            </button>
            <button
              @click="handleConfirm"
              :disabled="loading || !canConfirm"
              class="px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
              :style="{
                backgroundColor: canConfirm ? current.btnBg : 'var(--btn-secondary-bg)',
                color: canConfirm ? '#fff' : 'var(--text-muted)',
              }"
            >
              {{ loading ? '处理中...' : confirmText }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.cfm-enter-active { transition: opacity 0.25s ease; }
.cfm-leave-active { transition: opacity 0.2s ease; }
.cfm-enter-from, .cfm-leave-to { opacity: 0; }
</style>
