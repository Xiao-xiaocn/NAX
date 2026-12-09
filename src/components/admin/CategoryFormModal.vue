<script setup>
import { ref, watch, computed, onMounted, onUnmounted } from 'vue'
import { X, Hash } from '@lucide/vue'
import {
  Brain, GitFork, Component, Palette, Cloud,
  Sparkles, Zap, BookOpen, MessageCircle, Package,
  PenTool, Triangle, LineChart, Database, FileCode,
  Command, Circle, Globe, Bot, Wrench, Cpu,
  Lock, Users,
  Camera, Music, Video, ShoppingBag, Heart,
} from '@lucide/vue'

const props = defineProps({
  category: { type: Object, default: null },
  categories: { type: Array, required: true },
})

const emit = defineEmits(['close', 'saved'])

const isEdit = !!props.category
const id = ref('')
const label = ref('')
const icon = ref('Hash')
const iconUrl = ref('')
const visibility = ref(0)
const error = ref('')
const saving = ref(false)

const iconOptions = [
  'Brain', 'GitFork', 'Component', 'Palette', 'Cloud',
  'Sparkles', 'Zap', 'BookOpen', 'MessageCircle', 'Package',
  'PenTool', 'Triangle', 'LineChart', 'Database', 'FileCode',
  'Command', 'Circle', 'Globe', 'Bot', 'Wrench', 'Cpu',
  'Camera', 'Music', 'Video', 'ShoppingBag', 'Heart', 'Hash',
]

const iconMap = {
  Brain, GitFork, Component, Palette, Cloud,
  Sparkles, Zap, BookOpen, MessageCircle, Package,
  PenTool, Triangle, LineChart, Database, FileCode,
  Command, Circle, Globe, Bot, Wrench, Cpu,
  Camera, Music, Video, ShoppingBag, Heart, Hash,
}

const currentIconComponent = computed(() => iconMap[icon.value] || Hash)

const visibilityOptions = [
  { value: 0, label: '仅自己', hint: '默认私有，只有你能看到', icon: Lock },
  { value: 2, label: '登录可见', hint: '任意登录用户可见，未登录不显示', icon: Users },
  { value: 1, label: '所有人可见', hint: '未登录访客也能看到', icon: Globe },
]

watch(() => props.category, (cat) => {
  if (cat) {
    id.value = cat.id || ''
    label.value = cat.label || ''
    if (cat.icon && (cat.icon.startsWith('http://') || cat.icon.startsWith('https://'))) {
      iconUrl.value = cat.icon
      icon.value = 'Hash'
    } else {
      icon.value = cat.icon || 'Hash'
      iconUrl.value = ''
    }
    const v = Number(cat.is_public)
    visibility.value = v === 1 || v === 2 ? v : 0
  }
}, { immediate: true })

// Esc closes the dialog (capture phase)
function onEscapeKey(e) {
  if (e.key !== 'Escape' && e.key !== 'Esc' && e.keyCode !== 27) return
  if (!saving.value) emit('close')
}

onMounted(() => document.addEventListener('keydown', onEscapeKey, true))
onUnmounted(() => document.removeEventListener('keydown', onEscapeKey, true))

function validate() {
  if (!id.value.trim()) { error.value = '请输入分类 ID'; return false }
  if (!isEdit && !/^[a-z0-9][a-z0-9-]*$/.test(id.value.trim())) { error.value = 'ID 只能包含小写字母、数字和连字符'; return false }
  if (!label.value.trim()) { error.value = '请输入分类名称'; return false }
  if (!isEdit && props.categories.some(c => c.id === id.value.trim())) {
    error.value = '该 ID 已存在'; return false
  }
  return true
}

async function handleSubmit() {
  error.value = ''
  if (!validate()) return
  saving.value = true
  emit('saved', {
    id: id.value.trim(),
    label: label.value.trim(),
    icon: iconUrl.value.trim() || icon.value,
    is_public: visibility.value,
    isEdit,
  })
}

function handleClose() {
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div class="fixed inset-0 transition-opacity duration-300" :style="{ backgroundColor: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(8px)' }"></div>

      <div
        class="relative w-full max-w-sm rounded-[var(--radius-xl)] border shadow-xl p-6 space-y-4 animate-scale-in z-10"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-card-hover)',
        }"
      >
        <!-- Header -->
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-black uppercase tracking-wider" :style="{ color: 'var(--text-primary)' }">
            {{ isEdit ? '编辑分类' : '新建分类' }}
          </h3>
          <button
            @click="handleClose"
            class="p-1 rounded-lg cursor-pointer hover:opacity-70 transition-opacity"
            :style="{ color: 'var(--text-muted)' }"
            aria-label="关闭"
          >
            <X :size="16" :stroke-width="2" />
          </button>
        </div>

        <!-- Form -->
        <div class="space-y-3">
          <!-- ID -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
              分类 ID
            </label>
            <input
              v-model="id"
              :disabled="isEdit"
              type="text"
              placeholder="例如: tools, ai"
              class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none transition-all duration-200 disabled:opacity-50 focus:shadow-[0_0_0_1px_var(--accent)]"
              :style="{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-input)',
                color: 'var(--text-primary)',
              }"
            />
          </div>

          <!-- Label -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
              名称
            </label>
            <input
              v-model="label"
              type="text"
              placeholder="例如: AI 工具"
              class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none transition-all duration-200 focus:shadow-[0_0_0_1px_var(--accent)]"
              :style="{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-input)',
                color: 'var(--text-primary)',
              }"
            />
          </div>

          <!-- Visibility -->
          <div class="space-y-1.5">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">可见范围</label>
            <div class="space-y-1.5">
              <label
                v-for="opt in visibilityOptions"
                :key="opt.value"
                class="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer border transition-all duration-150"
                :style="{
                  backgroundColor: visibility === opt.value ? 'var(--accent-soft)' : 'var(--bg-input)',
                  borderColor: visibility === opt.value ? 'var(--accent)' : 'var(--border-input)',
                }"
              >
                <input v-model="visibility" :value="opt.value" type="radio" class="radio-accent" />
                <component
                  :is="opt.icon"
                  :size="13"
                  :stroke-width="1.5"
                  :color="visibility === opt.value ? 'var(--accent)' : 'var(--text-muted)'"
                />
                <div class="min-w-0 flex-1">
                  <div class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">{{ opt.label }}</div>
                  <div class="text-[10px] mt-0.5" :style="{ color: 'var(--text-muted)' }">{{ opt.hint }}</div>
                </div>
                <span
                  v-if="visibility === opt.value"
                  class="text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0"
                  :style="{ backgroundColor: 'var(--accent)', color: '#FFFFFF' }"
                >已选择</span>
              </label>
            </div>
            <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
              分类的可见范围是其中所有链接的上限，调低后超出范围的链接会自动收窄。
            </p>
            <p v-if="visibility > 0" class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
              发布后需管理员审核，审核通过前仅自己可见。
            </p>
          </div>

          <!-- Icon preview + picker -->
          <div class="space-y-2">
            <!-- Unified icon preview: custom image or Lucide -->
            <div class="flex items-center gap-3">
              <div
                class="w-10 h-10 rounded-xl flex items-center justify-center border shrink-0"
                :style="{
                  backgroundColor: 'var(--bg-badge)',
                  borderColor: 'var(--border-card)',
                }"
              >
                <img
                  v-if="iconUrl"
                  :src="iconUrl"
                  :width="20"
                  :height="20"
                  class="rounded object-contain"
                  @error="$event.target.style.display='none'"
                  alt=""
                  referrerpolicy="no-referrer"
                />
                <component
                  v-else
                  :is="currentIconComponent"
                  :size="20"
                  :stroke-width="1.5"
                  :color="'var(--text-primary)'"
                />
              </div>
              <div class="flex-1">
                <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">图标 URL</label>
                <input v-model="iconUrl" type="url" placeholder="留空使用下方图标，或输入图片URL"
                  class="w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none focus:shadow-[0_0_0_1px_var(--accent)] mt-0.5"
                  :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
              </div>
            </div>

            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">选择图标</label>
            <div class="grid grid-cols-9 gap-1.5">
              <button
                v-for="opt in iconOptions"
                :key="opt"
                @click="icon = opt; iconUrl = ''"
                class="p-1.5 rounded-md transition-all duration-150 cursor-pointer border"
                :style="{
                  backgroundColor: icon === opt && !iconUrl ? 'var(--accent-soft)' : 'var(--bg-input)',
                  borderColor: icon === opt && !iconUrl ? 'var(--accent)' : 'var(--border-input)',
                }"
                :aria-label="opt"
                :title="opt"
              >
                <component
                  :is="iconMap[opt] || Hash"
                  :size="14"
                  :stroke-width="1.5"
                  :color="icon === opt && !iconUrl ? 'var(--text-primary)' : 'var(--text-muted)'"
                />
              </button>
            </div>
          </div>
        </div>

        <!-- Error -->
        <p v-if="error" class="text-[11px] font-semibold" style="color: #EF4444">{{ error }}</p>

        <!-- Actions -->
        <div class="flex items-center justify-end gap-2 pt-1">
          <button
            @click="handleClose"
            class="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
            :style="{
              backgroundColor: 'var(--btn-secondary-bg)',
              color: 'var(--btn-secondary-text)',
            }"
          >
            取消
          </button>
          <button
            @click="handleSubmit"
            :disabled="saving"
            class="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 disabled:opacity-50"
            :style="{
              background: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-text)',
            }"
          >
            {{ isEdit ? '保存' : '创建' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.animate-scale-in {
  animation: scaleIn 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}
@keyframes scaleIn {
  from { opacity: 0; transform: scale(0.95) translateY(-8px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}
</style>
