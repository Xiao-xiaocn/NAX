<script setup>
import { ref, watch, onMounted, computed } from 'vue'
import {
  Bot, Sparkles, Eye, EyeOff, Save, Loader2,
  Globe, Server, Cpu,
} from '@lucide/vue'

// ── Provider configs ──────────────────────────

const PROVIDERS = {
  deepseek: {
    label: 'DeepSeek',
    description: 'DeepSeek V4 Flash / V3',
    baseURL: 'https://api.deepseek.com',
    models: ['deepseek-v4-flash', 'deepseek-chat'],
    icon: '🔮',
  },
  openai: {
    label: 'OpenAI',
    description: 'GPT-4o / GPT-4.1 / o4',
    baseURL: 'https://api.openai.com',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'o4-mini'],
    icon: '🧠',
  },
  custom: {
    label: '自定义',
    description: '任意 OpenAI 兼容 API',
    baseURL: '',
    models: [],
    icon: '⚙️',
  },
}

// ── State ─────────────────────────────────────

const loading = ref(true)
const saving = ref(false)
const toast = ref('')
const toastType = ref('success')
const showKey = ref(false)

const aiEnabled = ref(false)
const provider = ref('deepseek')
const apiKey = ref('')
const apiBase = ref('')
const model = ref('')
const customModel = ref('')

// Track original key for masking
const hasExistingKey = ref(false)

const providerKeys = Object.keys(PROVIDERS)

// ── Computed ──────────────────────────────────

const currentProvider = computed(() => PROVIDERS[provider.value] || PROVIDERS.deepseek)

const modelOptions = computed(() => {
  const p = currentProvider.value
  if (p.models.length === 0) return []
  return p.models
})

const isCustomModel = computed(() => {
  if (modelOptions.value.length === 0) return true
  return !modelOptions.value.includes(model.value) && model.value.trim() !== ''
})

const displayModel = computed(() => {
  if (isCustomModel.value) return model.value
  return model.value
})

// ── Lifecycle ─────────────────────────────────

onMounted(async () => {
  await loadSettings()
})

// ── Methods ───────────────────────────────────

async function loadSettings() {
  loading.value = true
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch('/api/admin/settings', {
      headers: s?.token ? { Authorization: `Bearer ${s.token}` } : {},
    })
    if (!res.ok) throw new Error('加载失败')
    const data = await res.json()
    const st = data.settings || {}

    aiEnabled.value = st.ai_autocomplete_enabled === 'true'
    provider.value = st.ai_provider || 'deepseek'
    apiBase.value = st.ai_api_base || PROVIDERS[provider.value]?.baseURL || ''
    model.value = st.ai_model || (PROVIDERS[provider.value]?.models[0] || '')

    if (st.ai_api_key) {
      hasExistingKey.value = true
      apiKey.value = '' // Don't reveal the key, input starts empty
    } else {
      hasExistingKey.value = false
      apiKey.value = ''
    }
  } catch (err) {
    showToast('加载 AI 设置失败: ' + err.message, 'error')
  } finally {
    loading.value = false
  }
}

// Auto-fill base URL on provider change
watch(provider, (newProvider) => {
  const cfg = PROVIDERS[newProvider]
  if (cfg && cfg.baseURL) {
    apiBase.value = cfg.baseURL
  }
  // Auto-select first model
  if (cfg && cfg.models.length > 0) {
    model.value = cfg.models[0]
  } else {
    model.value = ''
  }
})

async function saveSettings() {
  saving.value = true
  toast.value = ''
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null

    const body = {
      ai_autocomplete_enabled: aiEnabled.value,
      ai_provider: provider.value,
      ai_api_base: apiBase.value.trim(),
      ai_model: model.value.trim(),
    }

    // Only send API key if changed (non-empty)
    if (apiKey.value.trim()) {
      body.ai_api_key = apiKey.value.trim()
    }

    const res = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(s?.token ? { Authorization: `Bearer ${s.token}` } : {}),
      },
      body: JSON.stringify(body),
    })

    if (!res.ok) {
      const data = await res.json()
      throw new Error(data.error || '保存失败')
    }

    if (apiKey.value.trim()) {
      hasExistingKey.value = true
      apiKey.value = '' // Clear input after save
    }

    showToast('AI 设置已保存', 'success')
    window.location.reload()
  } catch (err) {
    showToast('保存失败: ' + err.message, 'error')
  } finally {
    saving.value = false
  }
}

function showToast(msg, type = 'success') {
  toast.value = msg
  toastType.value = type
  setTimeout(() => { toast.value = '' }, 3000)
}
</script>

<template>
  <div class="space-y-5">
    <!-- Loading -->
    <div v-if="loading" class="flex items-center gap-2 py-8 text-xs" :style="{ color: 'var(--text-muted)' }">
      <Loader2 :size="13" :stroke-width="1.5" class="animate-spin" />
      加载 AI 设置...
    </div>

    <template v-else>
      <!-- ═══ Enable Toggle ═══ -->
      <div
        class="p-5 rounded-[var(--radius-lg)] border space-y-4"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }"
      >
        <div class="flex items-center justify-between">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <Sparkles :size="15" :stroke-width="1.5" :color="aiEnabled ? 'var(--accent)' : 'var(--text-muted)'" />
              <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
                AI 智能补全
              </h3>
            </div>
            <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
              开启后，添加/编辑链接时可使用 AI 自动补全链接信息
            </p>
          </div>
          <button
            @click="aiEnabled = !aiEnabled"
            class="relative w-11 h-6 rounded-full transition-all duration-200 cursor-pointer shrink-0"
            :style="{
              backgroundColor: aiEnabled ? 'var(--accent)' : 'var(--border-card)',
            }"
            role="switch"
            :aria-checked="aiEnabled"
          >
            <span
              class="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all duration-200"
              :style="{ left: aiEnabled ? '22px' : '2px' }"
            />
          </button>
        </div>
      </div>

      <!-- Only show provider config when AI is enabled -->
      <template v-if="aiEnabled">
        <!-- ═══ Provider Selection ═══ -->
        <div
          class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }"
        >
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
            🤖 AI 模型提供商
          </h3>
          <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
            选择 AI 服务提供商。DeepSeek 和 OpenAI 使用标准的 OpenAI 兼容 API。
          </p>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              v-for="key in providerKeys"
              :key="key"
              @click="provider = key"
              class="p-4 rounded-lg border text-left cursor-pointer transition-all duration-200"
              :style="{
                backgroundColor: provider === key ? 'var(--accent-soft)' : 'var(--bg-input)',
                borderColor: provider === key ? 'var(--accent)' : 'var(--border-input)',
              }"
            >
              <div class="text-lg mb-1">{{ PROVIDERS[key].icon }}</div>
              <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">
                {{ PROVIDERS[key].label }}
              </div>
              <div class="text-[10px] mt-0.5" :style="{ color: 'var(--text-muted)' }">
                {{ PROVIDERS[key].description }}
              </div>
            </button>
          </div>
        </div>

        <!-- ═══ API Configuration ═══ -->
        <div
          class="p-5 rounded-[var(--radius-lg)] border space-y-4"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }"
        >
          <h3 class="text-xs font-black uppercase tracking-wider" :style="{ color: 'var(--text-secondary)' }">
            ⚙️ API 配置
          </h3>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <!-- API Key -->
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
                API Key
              </label>
              <div class="relative">
                <input
                  v-model="apiKey"
                  :type="showKey ? 'text' : 'password'"
                  :placeholder="hasExistingKey ? '•••••••• (已配置，留空不变)' : 'sk-...'"
                  class="w-full px-3 py-2 pr-9 rounded-lg border text-xs font-medium outline-none transition-all duration-200 focus:shadow-[0_0_0_1px_var(--accent)]"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-input)',
                    color: 'var(--text-primary)',
                  }"
                />
                <button
                  @click="showKey = !showKey"
                  class="absolute right-2.5 inset-y-0 flex items-center cursor-pointer hover:opacity-70 transition-opacity"
                  :style="{ color: 'var(--text-muted)' }"
                  :aria-label="showKey ? '隐藏' : '显示'"
                >
                  <EyeOff v-if="showKey" :size="13" :stroke-width="1.5" />
                  <Eye v-else :size="13" :stroke-width="1.5" />
                </button>
              </div>
              <p v-if="hasExistingKey" class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                已配置 API Key。如需更换请输入新 Key。
              </p>
            </div>

            <!-- API Base URL -->
            <div class="space-y-1.5">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
                API Base URL
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <Globe :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input
                  v-model="apiBase"
                  type="text"
                  placeholder="https://api.deepseek.com"
                  class="w-full pl-8 pr-3 py-2 rounded-lg border text-xs font-medium outline-none transition-all duration-200 focus:shadow-[0_0_0_1px_var(--accent)]"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-input)',
                    color: 'var(--text-primary)',
                  }"
                />
              </div>
              <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                自动添加 /v1 路径，兼容 OpenAI 格式
              </p>
            </div>

            <!-- Model -->
            <div class="space-y-1.5 sm:col-span-2">
              <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
                模型
              </label>
              <div class="flex items-center gap-2">
                <div class="relative flex-1" v-if="modelOptions.length > 0">
                  <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                    <Cpu :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" />
                  </div>
                  <select
                    v-model="model"
                    class="w-full pl-8 pr-3 py-2 rounded-lg border text-xs font-medium outline-none cursor-pointer appearance-none transition-all duration-200 focus:shadow-[0_0_0_1px_var(--accent)]"
                    :style="{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: isCustomModel ? 'var(--accent)' : 'var(--border-input)',
                      color: 'var(--text-primary)',
                    }"
                  >
                    <option v-for="m in modelOptions" :key="m" :value="m">{{ m }}</option>
                    <option value="__custom__">自定义模型...</option>
                  </select>
                </div>
                <input
                  v-if="isCustomModel || modelOptions.length === 0"
                  v-model="model"
                  type="text"
                  placeholder="输入模型名称，如 deepseek-chat"
                  class="flex-1 px-3 py-2 rounded-lg border text-xs font-medium outline-none transition-all duration-200 focus:shadow-[0_0_0_1px_var(--accent)]"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-input)',
                    color: 'var(--text-primary)',
                  }"
                />
              </div>
              <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                {{ provider === 'custom' ? '输入任意 OpenAI 兼容的模型名称' : '选择预设模型或输入自定义模型名称' }}
              </p>
            </div>
          </div>
        </div>
      </template>

      <!-- ═══ Save ═══ -->
      <div class="flex items-center gap-3">
        <button
          @click="saveSettings"
          :disabled="saving"
          class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
          :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
        >
          <Loader2 v-if="saving" :size="12" :stroke-width="2" class="animate-spin" />
          <Save v-else :size="12" :stroke-width="2" />
          {{ saving ? '保存中...' : '保存 AI 设置' }}
        </button>
        <span
          v-if="toast"
          class="text-[11px] font-semibold"
          :style="{ color: toastType === 'error' ? '#EF4444' : '#22C55E' }"
        >
          {{ toast }}
        </span>
      </div>
    </template>
  </div>
</template>
