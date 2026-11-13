<script setup>
import { ref, watch, onMounted, computed } from 'vue'
import {
  Bot, Sparkles, Eye, EyeOff, Save, Loader2,
  Globe, Server, Cpu,
} from '@lucide/vue'
import CustomSelect from '../CustomSelect.vue'

// ── Provider configs ──────────────────────────

const PROVIDERS = {
  deepseek: {
    label: 'DeepSeek',
    description: 'DeepSeek V4.1 Flash / V4 Pro',
    baseURL: 'https://api.deepseek.com',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    icon: '🔮',
  },
  custom: {
    label: '自定义',
    description: '任意 OpenAI 兼容 API',
    baseURL: '',
    models: [],
    icon: '⚙️',
  },
}

// Legacy DeepSeek model names → current names
const LEGACY_DEEPSEEK_MODELS = {
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-chat': 'deepseek-flash',
}

// ── State ─────────────────────────────────────

const loading = ref(true)
const saving = ref(false)
const testing = ref(false)
const toast = ref('')
const toastType = ref('success')
const testResult = ref('')
const testOk = ref(false)
const showKey = ref(false)

const aiEnabled = ref(false)
const provider = ref('deepseek')
const apiKey = ref('')
const apiBase = ref('')
const model = ref('')
const customModel = ref('')

// Track original key for masking
const hasExistingKey = ref(false)
let loadingSettings = false

const providerKeys = Object.keys(PROVIDERS)

// ── Computed ──────────────────────────────────

const currentProvider = computed(() => PROVIDERS[provider.value] || PROVIDERS.deepseek)

const modelOptions = computed(() => {
  const p = currentProvider.value
  if (p.models.length === 0) return []
  return p.models
})

const selectModelOptions = computed(() => {
  const opts = modelOptions.value.map(m => ({ value: m, label: m }))
  opts.push({ value: '__custom__', label: '自定义模型...' })
  return opts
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
  loadingSettings = true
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
    // Keep only DeepSeek / custom; legacy "openai" config falls back to custom
    provider.value = st.ai_provider === 'deepseek' ? 'deepseek' : 'custom'
    apiBase.value = st.ai_api_base || PROVIDERS[provider.value]?.baseURL || ''
    const loadedModel = st.ai_model || (PROVIDERS[provider.value]?.models[0] || '')
    model.value = provider.value === 'deepseek'
      ? (LEGACY_DEEPSEEK_MODELS[loadedModel] || loadedModel)
      : loadedModel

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
    loadingSettings = false
    loading.value = false
  }
}

// Auto-fill base URL on provider change (skip while loading saved settings)
watch(provider, (newProvider) => {
  if (loadingSettings) return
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
}, { flush: 'sync' })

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
    await loadSettings()
  } catch (err) {
    showToast('保存失败: ' + err.message, 'error')
  } finally {
    saving.value = false
  }
}

async function testConnection() {
  testing.value = true
  testResult.value = ''
  testOk.value = false
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch('/api/admin/ai/test', {
      method: 'POST',
      headers: s?.token ? { Authorization: `Bearer ${s.token}` } : {},
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || '连接测试失败')
    testOk.value = true
    testResult.value = data.message || '连接成功'
  } catch (err) {
    testOk.value = false
    testResult.value = err.message
  } finally {
    testing.value = false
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
            选择 AI 服务提供商。DeepSeek 与自定义服务均使用标准的 OpenAI 兼容 API。
          </p>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <div class="flex-1" v-if="modelOptions.length > 0">
                  <CustomSelect v-model="model" :options="selectModelOptions" placeholder="选择模型...">
                    <template #prefix>
                      <Cpu :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" class="shrink-0" />
                    </template>
                  </CustomSelect>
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

      <!-- ═══ Save & Test ═══ -->
      <div class="flex flex-wrap items-center gap-3">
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
        <button
          @click="testConnection"
          :disabled="testing"
          class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
          :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
        >
          <Loader2 v-if="testing" :size="12" :stroke-width="2" class="animate-spin" />
          <Bot v-else :size="12" :stroke-width="2" />
          {{ testing ? '测试中...' : '测试连接' }}
        </button>
        <span
          v-if="toast"
          class="text-[11px] font-semibold"
          :style="{ color: toastType === 'error' ? '#EF4444' : '#22C55E' }"
        >
          {{ toast }}
        </span>
        <span
          v-if="testResult"
          class="text-[11px] font-semibold"
          :style="{ color: testOk ? '#22C55E' : '#EF4444' }"
        >
          {{ testResult }}
        </span>
      </div>

      <!-- ═══ Permission note ═══ -->
      <p class="text-[10px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
        仅超级管理员可配置此页面。普通用户还需要管理员在「用户 → 权限设置」中开启 AI 权限（can_use_ai），
        且全局 AI 开关必须处于开启状态，AI 补全按钮才会显示。
      </p>
    </template>
  </div>
</template>
