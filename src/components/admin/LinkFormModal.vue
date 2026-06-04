<script setup>
import { ref, watch, computed } from 'vue'
import { X, Hash } from '@lucide/vue'
import {
  Brain, GitFork, Component, Palette, Cloud,
  Sparkles, Zap, BookOpen, MessageCircle, Package,
  PenTool, Triangle, LineChart, Database, FileCode,
  Command, Circle, Globe, Bot, Wrench, Cpu,
  Camera, Music, Video, ShoppingBag, Heart,
} from '@lucide/vue'

const props = defineProps({
  link: { type: Object, default: null },
  links: { type: Array, required: true },
  categories: { type: Array, required: true },
})

const emit = defineEmits(['close', 'saved'])

const isEdit = !!props.link
const id = ref('')
const title = ref('')
const description = ref('')
const url = ref('')
const icon = ref('Circle')
const tagsInput = ref('')
const categoryId = ref('')
const error = ref('')
const saving = ref(false)

const iconOptions = [
  'Brain', 'GitFork', 'Component', 'Palette', 'Cloud',
  'Sparkles', 'Zap', 'BookOpen', 'MessageCircle', 'Package',
  'PenTool', 'Triangle', 'LineChart', 'Database', 'FileCode',
  'Command', 'Circle', 'Globe', 'Bot', 'Wrench', 'Cpu',
  'Camera', 'Music', 'Video', 'ShoppingBag', 'Heart',
]

const iconMap = {
  Brain, GitFork, Component, Palette, Cloud,
  Sparkles, Zap, BookOpen, MessageCircle, Package,
  PenTool, Triangle, LineChart, Database, FileCode,
  Command, Circle, Globe, Bot, Wrench, Cpu,
  Camera, Music, Video, ShoppingBag, Heart,
}

const currentIconComponent = computed(() => iconMap[icon.value] || Circle)

watch(() => props.link, (link) => {
  if (link) {
    id.value = link.id || ''
    title.value = link.title || ''
    description.value = link.description || ''
    url.value = link.url || ''
    icon.value = link.icon || 'Circle'
    tagsInput.value = Array.isArray(link.tags) ? link.tags.join(', ') : ''
    categoryId.value = link.category_id || link.category || ''
  }
}, { immediate: true })

function validate() {
  if (!id.value.trim()) { error.value = '请输入链接 ID'; return false }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id.value.trim())) { error.value = 'ID 只能包含小写字母、数字和连字符'; return false }
  if (!title.value.trim()) { error.value = '请输入标题'; return false }
  if (!url.value.trim()) { error.value = '请输入 URL'; return false }
  if (!categoryId.value) { error.value = '请选择分类'; return false }
  if (!isEdit && props.links.some(l => l.id === id.value.trim())) {
    error.value = '该 ID 已存在'; return false
  }
  return true
}

async function handleSubmit() {
  error.value = ''
  if (!validate()) return
  saving.value = true
  const tags = tagsInput.value
    .split(/[,，]/)
    .map(t => t.trim())
    .filter(Boolean)

  emit('saved', {
    id: id.value.trim(),
    title: title.value.trim(),
    description: description.value.trim(),
    url: url.value.trim(),
    icon: icon.value,
    tags,
    category_id: categoryId.value,
    category: categoryId.value,
    isEdit,
  })
}
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-50 flex items-center justify-center p-4"
      @click.self="$emit('close')"
    >
      <div class="fixed inset-0 transition-opacity duration-300" :style="{ backgroundColor: 'rgba(0,0,0,0.5)' }"></div>

      <div
        class="relative w-full max-w-md rounded-[var(--radius-xl)] border shadow-xl p-6 space-y-4 animate-scale-in z-10"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-card-hover)',
        }"
      >
        <!-- Header -->
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-black uppercase tracking-wider" :style="{ color: 'var(--text-primary)' }">
            {{ isEdit ? '编辑链接' : '新建链接' }}
          </h3>
          <button
            @click="$emit('close')"
            class="p-1 rounded-lg cursor-pointer hover:opacity-70 transition-opacity"
            :style="{ color: 'var(--text-muted)' }"
            aria-label="关闭"
          >
            <X :size="16" :stroke-width="2" />
          </button>
        </div>

        <!-- Form -->
        <div class="space-y-3 max-h-[60vh] overflow-y-auto">
          <!-- ID -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">链接 ID</label>
            <input v-model="id" :disabled="isEdit" type="text" placeholder="例如: github, chatgpt"
              class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none transition-all duration-200 disabled:opacity-50"
              :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
          </div>

          <!-- Title + Category -->
          <div class="grid grid-cols-2 gap-3">
            <div class="space-y-1">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">标题</label>
              <input v-model="title" type="text" placeholder="链接标题"
                class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none"
                :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
            </div>
            <div class="space-y-1">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">分类</label>
              <select v-model="categoryId"
                class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none cursor-pointer"
                :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }">
                <option value="" disabled>选择分类...</option>
                <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.label }}</option>
              </select>
            </div>
          </div>

          <!-- URL -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">URL</label>
            <input v-model="url" type="url" placeholder="https://..."
              class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none"
              :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
          </div>

          <!-- Description -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">描述</label>
            <input v-model="description" type="text" placeholder="简短描述"
              class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none"
              :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
          </div>

          <!-- Tags -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">标签 (逗号分隔)</label>
            <input v-model="tagsInput" type="text" placeholder="AI, 工具, 开发"
              class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none"
              :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
          </div>

          <!-- Icon preview + picker -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">图标预览</label>
            <div
              class="w-10 h-10 rounded-xl flex items-center justify-center border mb-2"
              :style="{
                backgroundColor: 'var(--bg-badge)',
                borderColor: 'var(--border-card)',
              }"
            >
              <component
                :is="currentIconComponent"
                :size="20"
                :stroke-width="1.5"
                :color="'var(--accent)'"
              />
            </div>

            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">选择图标</label>
            <div class="grid grid-cols-9 gap-1.5">
              <button
                v-for="opt in iconOptions" :key="opt" @click="icon = opt"
                class="p-1.5 rounded-md transition-all duration-150 cursor-pointer border"
                :style="{
                  backgroundColor: icon === opt ? 'var(--accent-soft)' : 'var(--bg-input)',
                  borderColor: icon === opt ? 'var(--accent)' : 'var(--border-input)',
                }"
                :aria-label="opt" :title="opt">
                <component
                  :is="iconMap[opt] || Circle"
                  :size="14"
                  :stroke-width="1.5"
                  :color="icon === opt ? 'var(--accent)' : 'var(--text-muted)'"
                />
              </button>
            </div>
          </div>
        </div>

        <!-- Error -->
        <p v-if="error" class="text-[11px] font-semibold" style="color: #EF4444">{{ error }}</p>

        <!-- Actions -->
        <div class="flex items-center justify-end gap-2 pt-1">
          <button @click="$emit('close')"
            class="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
            :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }">取消</button>
          <button @click="handleSubmit" :disabled="saving"
            class="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 disabled:opacity-50"
            :style="{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }">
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
