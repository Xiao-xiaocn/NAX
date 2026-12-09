<script setup>
import { ref, watch, computed, onMounted, onUnmounted, inject } from 'vue'
import { X, Hash, Loader2 } from '@lucide/vue'
import CustomSelect from '../CustomSelect.vue'
import {
  Brain, GitFork, Component, Palette, Cloud,
  Sparkles, Zap, BookOpen, MessageCircle, Package,
  PenTool, Triangle, LineChart, Database, FileCode,
  Command, Circle, Globe, Bot, Wrench, Cpu,
  Lock, Users,
  Camera, Music, Video, ShoppingBag, Heart,
} from '@lucide/vue'

const props = defineProps({
  link: { type: Object, default: null },
  links: { type: Array, required: true },
  categories: { type: Array, required: true },
  defaultCategoryId: { type: String, default: '' },
})

const emit = defineEmits(['close', 'saved'])

const isEdit = !!props.link
const id = ref('')
const title = ref('')
const description = ref('')
const url = ref('')
const protocol = ref('https://')
const icon = ref('Circle')
const iconUrl = ref('')
const tagsInput = ref('')
const categoryId = ref('')
const visibility = ref(0)
const error = ref('')
const saving = ref(false)
const iconManuallySet = ref(false)

// ── Auto-detect protocol from pasted/typed URL ──
watch(url, (newUrl) => {
  if (!newUrl) return
  const match = newUrl.trim().match(/^(https?:\/\/)/i)
  if (match) {
    protocol.value = match[1].toLowerCase()
    url.value = newUrl.trim().slice(match[1].length)
  }
})

// ── Auth (for AI permission check) ─────────────
const auth = inject('auth', null)
const canUseAI = computed(() => auth?.canUseAI?.value ?? true)

const categoryOptions = computed(() =>
  props.categories.map(c => ({ value: c.id, label: c.label }))
)

const protocolOptions = [
  { value: 'https://', label: 'https://' },
  { value: 'http://', label: 'http://' },
]

const visibilityOptions = [
  { value: 0, label: '仅自己', hint: '默认私有，只有你能看到', icon: Lock },
  { value: 2, label: '登录可见', hint: '任意登录用户可见，未登录不显示', icon: Users },
  { value: 1, label: '所有人可见', hint: '未登录访客也能看到', icon: Globe },
]

// ── Visibility is capped by the selected category's scope ──
// 0=private (narrowest) · 2=login-only · 1=public (widest)
const visibilityRank = (v) => {
  const n = Number(v) || 0
  if (n === 1) return 2
  if (n === 2) return 1
  return 0
}

const visibilityLabelMap = { 0: '仅自己', 2: '登录可见', 1: '所有人可见' }

const selectedCategory = computed(() =>
  props.categories.find(c => c.id === categoryId.value) || null
)

// Categories from static fallback data carry no is_public — treat as unrestricted
const categoryVisibility = computed(() => {
  const cat = selectedCategory.value
  if (!cat) return null
  if (cat.is_public === undefined || cat.is_public === null) return 1
  const v = Number(cat.is_public)
  return v === 1 || v === 2 ? v : 0
})

const categoryVisibilityLabel = computed(() =>
  categoryVisibility.value === null ? '' : (visibilityLabelMap[categoryVisibility.value] || '仅自己')
)

const scopedVisibilityOptions = computed(() =>
  visibilityOptions.map(opt => ({
    ...opt,
    disabled: categoryVisibility.value !== null
      && visibilityRank(opt.value) > visibilityRank(categoryVisibility.value),
  }))
)

// Pull the chosen visibility back inside the category's scope
function clampVisibility() {
  if (categoryVisibility.value === null) return
  if (visibilityRank(visibility.value) > visibilityRank(categoryVisibility.value)) {
    visibility.value = categoryVisibility.value
  }
}

watch(categoryId, clampVisibility)

// ── AI Autocomplete ────────────────────────────
const aiLoading = ref(false)
const aiAutocompleteEnabled = ref(false)
const aiError = ref('')

// Esc closes the dialog (capture phase: wins over inner widgets)
function onEscapeKey(e) {
  if (e.key !== 'Escape' && e.key !== 'Esc' && e.keyCode !== 27) return
  if (!saving.value) emit('close')
}

onMounted(() => document.addEventListener('keydown', onEscapeKey, true))
onUnmounted(() => document.removeEventListener('keydown', onEscapeKey, true))

onMounted(async () => {
  try {
    const res = await fetch('/api/clicks/settings/public')
    if (res.ok) {
      const data = await res.json()
      aiAutocompleteEnabled.value = data.ai_autocomplete_enabled === true
    }
  } catch { /* ignore - feature stays disabled */ }
})

async function aiAutocomplete() {
  aiError.value = ''
  aiLoading.value = true
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch('/api/ai/autocomplete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(s?.token ? { Authorization: `Bearer ${s.token}` } : {}),
      },
      body: JSON.stringify({
        link_id: id.value.trim() || undefined,
        title: title.value.trim() || undefined,
        url: url.value.trim() ? (protocol.value + url.value.trim()) : undefined,
        categories: props.categories,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      aiError.value = data.error || 'AI 补全失败'
      return
    }

    const sug = data.suggestion
    // Fill only empty fields (or always overwrite with AI suggestions for better consistency)
    if (sug.id && !id.value.trim()) id.value = sug.id
    if (sug.title && !title.value.trim()) title.value = sug.title
    if (sug.url && !url.value.trim()) {
      const urlMatch = sug.url.match(/^(https?:\/\/)/i)
      if (urlMatch) {
        protocol.value = urlMatch[1].toLowerCase()
        url.value = sug.url.slice(urlMatch[1].length)
      } else {
        url.value = sug.url
      }
    }
    if (sug.description && !description.value.trim()) description.value = sug.description
    if (sug.tags && Array.isArray(sug.tags) && sug.tags.length && !tagsInput.value.trim()) {
      tagsInput.value = sug.tags.join(', ')
    }
    if (sug.category_id && !categoryId.value) {
      // Check if the suggested category exists in the options
      const match = props.categories.find(c => c.id === sug.category_id)
      if (match) categoryId.value = sug.category_id
    }
  } catch (err) {
    aiError.value = '网络错误，请重试'
  } finally {
    aiLoading.value = false
  }
}

// Auto-fill icon from URL favicon (uses combined protocol + URL)
watch([url, protocol], ([newUrl, newProtocol]) => {
  if (iconManuallySet.value) return
  if (!newUrl || !newUrl.trim()) {
    iconUrl.value = ''
    return
  }
  try {
    const fullUrl = (newProtocol || 'https://') + newUrl.trim()
    const u = new URL(fullUrl)
    if (u.hostname) {
      iconUrl.value = `/api/favicon/${u.hostname}`
    }
  } catch {
    iconUrl.value = ''
  }
})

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
    // Parse protocol from existing URL
    const urlMatch = (link.url || '').match(/^(https?:\/\/)/i)
    if (urlMatch) {
      protocol.value = urlMatch[1].toLowerCase()
      url.value = (link.url || '').slice(urlMatch[1].length)
    } else {
      protocol.value = 'https://'
      url.value = link.url || ''
    }
    // If stored icon is an http(s) URL or data URL, put it in iconUrl; otherwise use Lucide name
    if (link.icon && (link.icon.startsWith('http://') || link.icon.startsWith('https://') || link.icon.startsWith('data:'))) {
      iconUrl.value = link.icon
      icon.value = 'Circle'
      iconManuallySet.value = true
    } else {
      icon.value = link.icon || 'Circle'
      iconUrl.value = ''
      iconManuallySet.value = !!(link.icon && link.icon !== 'Circle')
    }
    tagsInput.value = Array.isArray(link.tags) ? link.tags.join(', ') : ''
    categoryId.value = link.category_id || link.category || ''
    const v = Number(link.is_public)
    visibility.value = v === 1 || v === 2 ? v : 0
    // Legacy data may sit above the category's scope — show the effective value
    clampVisibility()
  } else {
    // New link — reset, auto-select category from homepage context
    iconManuallySet.value = false
    visibility.value = 0
    categoryId.value = props.defaultCategoryId || ''
  }
}, { immediate: true })

function validate() {
  const fullUrl = protocol.value + url.value.trim()
  if (!id.value.trim()) { error.value = '请输入链接 ID'; return false }
  if (!isEdit && !/^[a-z0-9][a-z0-9-]*$/.test(id.value.trim())) { error.value = 'ID 只能包含小写字母、数字和连字符'; return false }
  if (!title.value.trim()) { error.value = '请输入标题'; return false }
  if (!url.value.trim()) { error.value = '请输入 URL'; return false }
  if (!/^https?:\/\//i.test(fullUrl)) { error.value = 'URL 仅支持 http:// 或 https:// 协议'; return false }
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

  const fullUrl = protocol.value + url.value.trim()
  emit('saved', {
    id: id.value.trim(),
    title: title.value.trim(),
    description: description.value.trim(),
    url: fullUrl,
    icon: iconUrl.value.trim() || icon.value,
    tags,
    category_id: categoryId.value,
    category: categoryId.value,
    is_public: visibility.value,
    isEdit,
  })
}
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div class="fixed inset-0 transition-opacity duration-300" :style="{ backgroundColor: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(8px)' }"></div>

      <div
        class="relative w-full max-w-md rounded-[var(--radius-xl)] border shadow-xl animate-scale-in z-10 flex flex-col"
        style="max-height: 85vh"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-card-hover)',
        }"
      >
        <!-- Header -->
        <div class="flex items-center justify-between px-6 pt-5 pb-1 shrink-0">
          <div class="flex items-center gap-2">
            <h3 class="text-sm font-black uppercase tracking-wider" :style="{ color: 'var(--text-primary)' }">
              {{ isEdit ? '编辑链接' : '新建链接' }}
            </h3>
            <button
              v-if="aiAutocompleteEnabled && canUseAI"
              @click="aiAutocomplete"
              :disabled="aiLoading"
              class="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
              :style="{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }"
              title="AI 自动补全链接信息"
            >
              <Loader2 v-if="aiLoading" :size="11" :stroke-width="2.5" class="animate-spin" />
              <Sparkles v-else :size="11" :stroke-width="2" />
              {{ aiLoading ? '补全中...' : 'AI 补全' }}
            </button>
          </div>
          <button
            @click="$emit('close')"
            class="p-1 rounded-lg cursor-pointer hover:opacity-70 transition-opacity"
            :style="{ color: 'var(--text-muted)' }"
            aria-label="关闭"
          >
            <X :size="16" :stroke-width="2" />
          </button>
        </div>

        <!-- AI Error -->
        <p v-if="aiError" class="text-[11px] font-semibold px-6" style="color: #EF4444">{{ aiError }}</p>

        <!-- Form body -->
        <div class="space-y-3 overflow-y-auto px-6 py-4 no-scrollbar-form">
          <!-- ID -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">链接 ID</label>
            <input v-model="id" :disabled="isEdit" type="text" placeholder="例如: github, chatgpt"
              class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none transition-all duration-200 disabled:opacity-50 focus:shadow-[0_0_0_1px_var(--accent)]"
              :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
          </div>

          <!-- Title + Category -->
          <div class="grid grid-cols-2 gap-3">
            <div class="space-y-1">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">标题</label>
              <input v-model="title" type="text" placeholder="链接标题"
                class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none focus:shadow-[0_0_0_1px_var(--accent)]"
                :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
            </div>
            <div class="space-y-1">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">分类</label>
              <CustomSelect v-model="categoryId" :options="categoryOptions" placeholder="选择分类..." />
            </div>
          </div>

          <!-- URL (protocol selector + input) -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">URL</label>
            <div class="flex url-input-row">
              <CustomSelect v-model="protocol" :options="protocolOptions" class="protocol-select" />
              <input v-model="url" type="text" placeholder="example.com"
                class="url-domain-input flex-1 min-w-0 px-3 py-2 rounded-r-lg text-xs font-medium outline-none"
                :style="{ backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border-input)' }" />
            </div>
          </div>

          <!-- Description -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">描述</label>
            <input v-model="description" type="text" placeholder="简短描述"
              class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none focus:shadow-[0_0_0_1px_var(--accent)]"
              :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
          </div>

          <!-- Tags -->
          <div class="space-y-1">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">标签 (逗号分隔)</label>
            <input v-model="tagsInput" type="text" placeholder="AI, 工具, 开发"
              class="w-full px-3 py-2 rounded-lg border text-xs font-medium outline-none focus:shadow-[0_0_0_1px_var(--accent)]"
              :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
          </div>

          <!-- Visibility -->
          <div class="space-y-1.5">
            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">可见范围</label>
            <div class="space-y-1.5">
              <label
                v-for="opt in scopedVisibilityOptions"
                :key="opt.value"
                class="flex items-center gap-3 p-2.5 rounded-lg border transition-all duration-150"
                :class="opt.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'"
                :title="opt.disabled ? '该选项超出所属分类的可见范围' : ''"
                :style="{
                  backgroundColor: visibility === opt.value ? 'var(--accent-soft)' : 'var(--bg-input)',
                  borderColor: visibility === opt.value ? 'var(--accent)' : 'var(--border-input)',
                }"
              >
                <input v-model="visibility" :value="opt.value" type="radio" class="radio-accent" :disabled="opt.disabled" />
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
                <span
                  v-else-if="opt.disabled"
                  class="text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0"
                  :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-muted)' }"
                >分类限制</span>
              </label>
            </div>
            <p v-if="categoryVisibility !== null" class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
              所属分类的上限为「{{ categoryVisibilityLabel }}」，链接可见范围不能超过该范围。
            </p>
            <p v-if="visibility > 0" class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
              发布后需管理员审核，审核通过前仅自己可见。
            </p>
          </div>

          <!-- Icon preview + picker -->
          <div class="space-y-2">
            <!-- Unified icon preview: favicon/custom image or Lucide -->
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
                <input v-model="iconUrl" type="text" placeholder="http(s):// 或 data:image/... 或留空使用下方图标"
                  @input="iconManuallySet = true"
                  class="w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none focus:shadow-[0_0_0_1px_var(--accent)] mt-0.5"
                  :style="{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }" />
              </div>
            </div>

            <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">选择图标</label>
            <div class="grid grid-cols-9 gap-1.5">
              <button
                v-for="opt in iconOptions" :key="opt" @click="icon = opt; iconUrl = ''; iconManuallySet = true"
                class="p-1.5 rounded-md transition-all duration-150 cursor-pointer border"
                :style="{
                  backgroundColor: icon === opt && !iconUrl ? 'var(--accent-soft)' : 'var(--bg-input)',
                  borderColor: icon === opt && !iconUrl ? 'var(--accent)' : 'var(--border-input)',
                }"
                :aria-label="opt" :title="opt">
                <component
                  :is="iconMap[opt] || Circle"
                  :size="14"
                  :stroke-width="1.5"
                  :color="icon === opt && !iconUrl ? 'var(--text-primary)' : 'var(--text-muted)'"
                />
              </button>
            </div>
          </div>
        </div>

        <!-- Error -->
        <p v-if="error" class="text-[11px] font-semibold px-6 pb-1" style="color: #EF4444">{{ error }}</p>

        <!-- Actions -->
        <div class="flex items-center justify-end gap-2 px-6 pb-5 pt-1 shrink-0">
          <button @click="$emit('close')"
            class="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
            :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }">取消</button>
          <button @click="handleSubmit" :disabled="saving"
            class="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 disabled:opacity-50"
            :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }">
            {{ isEdit ? '保存' : '创建' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style>
/* Must NOT be scoped — ::-webkit-scrollbar pseudo-elements don't work with Vue scoped selectors */
.no-scrollbar-form {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.no-scrollbar-form::-webkit-scrollbar {
  display: none;
}

/* ── URL input row ── */
.url-input-row:focus-within .custom-select-trigger,
.url-input-row:focus-within .url-domain-input {
  border-color: var(--accent) !important;
}
.url-input-row .url-domain-input:focus {
  box-shadow: none !important;
  outline: none !important;
}

/* Protocol CustomSelect — narrow, border on L/T/B, right blends with input */
.protocol-select.custom-select {
  flex-shrink: 0;
  width: 88px !important;
  min-width: 0 !important;
}
.protocol-select .custom-select-trigger {
  width: 100% !important;
  min-width: 0 !important;
  padding: 0.5rem 0.5rem;
  border-right: 0 !important;
  border-radius: 8px 0 0 8px !important;
  box-shadow: none !important;
}
.protocol-select .custom-select-text {
  flex: 0 1 auto;
  min-width: 0;
  font-size: 11px;
}
</style>

<style scoped>
.animate-scale-in {
  animation: scaleIn 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}
@keyframes scaleIn {
  from { opacity: 0; transform: scale(0.95) translateY(-8px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}
</style>
