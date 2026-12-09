<script setup>
import { ref, watch, onMounted, computed } from 'vue'
import {
  Sparkles, BrainCircuit, SlidersHorizontal, KeyRound, Globe, Cpu,
  Eye, EyeOff, Save, Loader2, Bot, CheckCircle2, AlertTriangle, Info,
} from '@lucide/vue'
import SettingsSegmented from './SettingsSegmented.vue'

// ── Provider configs ──────────────────────────

const PROVIDERS = {
  deepseek: {
    label: 'DeepSeek',
    description: '官方 API，自动配置接口地址与可选模型',
    baseURL: 'https://api.deepseek.com',
    models: [
      { value: 'deepseek-flash', label: 'V4.1 Flash' },
      { value: 'deepseek-v4-pro', label: 'V4 Pro' },
    ],
    icon: BrainCircuit,
  },
  custom: {
    label: '自定义',
    description: '任意 OpenAI 兼容接口，手动填写地址与模型',
    baseURL: '',
    models: [],
    icon: SlidersHorizontal,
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

// Track original key for masking
const hasExistingKey = ref(false)
let loadingSettings = false

const providerKeys = Object.keys(PROVIDERS)

// ── Computed ──────────────────────────────────

const currentProvider = computed(() => PROVIDERS[provider.value] || PROVIDERS.deepseek)

const providerOptions = computed(() =>
  providerKeys.map(key => ({
    value: key,
    label: PROVIDERS[key].label,
    icon: PROVIDERS[key].icon,
  })),
)

const modelOptions = computed(() => currentProvider.value.models)

const statusText = computed(() => toast.value || testResult.value)
const statusIsError = computed(() =>
  toast.value ? toastType.value === 'error' : !testOk.value,
)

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

    let loadedModel = st.ai_model || ''
    if (provider.value === 'deepseek') {
      loadedModel = LEGACY_DEEPSEEK_MODELS[loadedModel] || loadedModel
      const valid = PROVIDERS.deepseek.models.some(m => m.value === loadedModel)
      model.value = valid ? loadedModel : PROVIDERS.deepseek.models[0].value
    } else {
      model.value = loadedModel
    }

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
  apiBase.value = cfg?.baseURL || ''
  // Auto-select first model
  model.value = cfg?.models[0]?.value || ''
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
      ai_api_base: apiBase.value.trim() || currentProvider.value.baseURL,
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
  <div class="space-y-4">
    <!-- Loading -->
    <div v-if="loading" class="flex items-center gap-2 py-8 text-xs" :style="{ color: 'var(--text-muted)' }">
      <Loader2 :size="13" :stroke-width="1.5" class="animate-spin" />
      加载 AI 设置...
    </div>

    <template v-else>
      <!-- ═══ Unified AI card ═══ -->
      <div
        class="rounded-[var(--radius-lg)] border overflow-hidden"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }"
      >
        <!-- Header: icon + title + toggle -->
        <div
          class="px-5 py-4 flex items-center gap-3"
          :style="aiEnabled
            ? { borderBottom: '1px solid var(--border-card)' }
            : {}"
        >
          <div
            class="flex items-center justify-center w-8 h-8 rounded-lg shrink-0 transition-colors duration-200"
            :style="{
              backgroundColor: aiEnabled ? 'var(--accent-soft)' : 'var(--bg-badge)',
              color: aiEnabled ? 'var(--accent)' : 'var(--text-muted)',
            }"
          >
            <Sparkles :size="15" :stroke-width="1.5" />
          </div>
          <div class="flex-1 min-w-0">
            <h3 class="text-sm font-bold tracking-tight" :style="{ color: 'var(--text-primary)' }">AI 智能补全</h3>
            <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">
              开启后，添加或编辑链接时可使用 AI 自动补全链接信息
            </p>
          </div>
          <button
            @click="aiEnabled = !aiEnabled"
            class="relative w-11 h-6 rounded-full transition-all duration-200 cursor-pointer shrink-0"
            :style="{ backgroundColor: aiEnabled ? 'var(--accent)' : 'var(--border-card)' }"
            role="switch"
            :aria-checked="aiEnabled"
          >
            <span
              class="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all duration-200"
              :style="{ left: aiEnabled ? '22px' : '2px' }"
            />
          </button>
        </div>

        <!-- Config rows -->
        <div v-if="aiEnabled" class="ai-rows">
          <!-- Provider -->
          <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <div class="flex-1 min-w-0">
              <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">服务提供商</div>
              <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">
                {{ currentProvider.description }}
              </p>
            </div>
            <SettingsSegmented v-model="provider" :options="providerOptions" />
          </div>

          <!-- API Key -->
          <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-2">
                <span class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">API Key</span>
                <span
                  v-if="hasExistingKey"
                  class="px-1.5 py-0.5 rounded text-[9px] font-bold"
                  :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }"
                >已配置</span>
              </div>
              <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">
                {{ hasExistingKey ? '已保存密钥，留空则保持不变' : '在服务商控制台创建的 API 密钥' }}
              </p>
            </div>
            <div class="ai-field w-full sm:w-72 shrink-0">
              <div class="ai-field-icon">
                <KeyRound :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" />
              </div>
              <input
                v-model="apiKey"
                :type="showKey ? 'text' : 'password'"
                :placeholder="hasExistingKey ? '••••••••••••' : 'sk-...'"
                class="ai-input ai-input--icon ai-input--action"
              />
              <button
                @click="showKey = !showKey"
                class="ai-field-action"
                :style="{ color: 'var(--text-muted)' }"
                :aria-label="showKey ? '隐藏' : '显示'"
              >
                <EyeOff v-if="showKey" :size="13" :stroke-width="1.5" />
                <Eye v-else :size="13" :stroke-width="1.5" />
              </button>
            </div>
          </div>

          <!-- Base URL (custom provider only) -->
          <div v-if="provider === 'custom'" class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <div class="flex-1 min-w-0">
              <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">接口地址</div>
              <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">
                自动补全 /v1 路径，兼容 OpenAI 格式
              </p>
            </div>
            <div class="ai-field w-full sm:w-72 shrink-0">
              <div class="ai-field-icon">
                <Globe :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" />
              </div>
              <input
                v-model="apiBase"
                type="text"
                placeholder="https://api.example.com"
                class="ai-input ai-input--icon"
              />
            </div>
          </div>

          <!-- Model -->
          <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <div class="flex-1 min-w-0">
              <div class="text-xs font-bold" :style="{ color: 'var(--text-primary)' }">模型</div>
              <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">
                {{ provider === 'custom' ? '填写 OpenAI 兼容的模型名称' : '选择默认使用的 DeepSeek 模型' }}
              </p>
            </div>
            <SettingsSegmented
              v-if="provider === 'deepseek'"
              v-model="model"
              :options="modelOptions"
            />
            <div v-else class="ai-field w-full sm:w-72 shrink-0">
              <div class="ai-field-icon">
                <Cpu :size="12" :stroke-width="1.5" :color="'var(--text-muted)'" />
              </div>
              <input
                v-model="model"
                type="text"
                placeholder="输入模型名称"
                class="ai-input ai-input--icon"
              />
            </div>
          </div>
        </div>

        <!-- Disabled hint -->
        <div v-else class="px-5 pt-4 pb-5">
          <div
            class="rounded-lg px-4 py-3 text-[11px] leading-relaxed"
            :style="{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-muted)' }"
          >
            当前已关闭 AI 补全。打开上方开关后，可配置服务提供商、API Key 与模型。
          </div>
        </div>

        <!-- Actions -->
        <div
          class="px-5 py-3.5 border-t flex flex-wrap items-center gap-3"
          :style="{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-secondary)' }"
        >
          <button
            @click="saveSettings"
            :disabled="saving"
            class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
            :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
          >
            <Loader2 v-if="saving" :size="12" :stroke-width="2" class="animate-spin" />
            <Save v-else :size="12" :stroke-width="2" />
            {{ saving ? '保存中...' : '保存设置' }}
          </button>
          <button
            v-if="aiEnabled"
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
            v-if="statusText"
            class="flex items-center gap-1 text-[11px] font-semibold"
            :style="{ color: statusIsError ? '#EF4444' : '#22C55E' }"
          >
            <AlertTriangle v-if="statusIsError" :size="12" :stroke-width="2" />
            <CheckCircle2 v-else :size="12" :stroke-width="2" />
            {{ statusText }}
          </span>
        </div>
      </div>

      <!-- Footnote -->
      <p class="flex items-start gap-1.5 text-[10px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
        <Info :size="12" :stroke-width="1.5" class="shrink-0 mt-[1px]" />
        <span>
          仅超级管理员可配置此页面。普通用户的 AI 权限可在「用户 → 权限设置」中单独调整
          （跟随全局 / 允许 / 禁止），并在「站点设置 → 功能与权限」中控制全局开关。
        </span>
      </p>
    </template>
  </div>
</template>

<style scoped>
.ai-rows > * + * {
  border-top: 1px solid var(--border-card);
}

.ai-field {
  position: relative;
}

.ai-field-icon {
  position: absolute;
  inset-block: 0;
  left: 0.75rem;
  display: flex;
  align-items: center;
  pointer-events: none;
}

.ai-field-action {
  position: absolute;
  inset-block: 0;
  right: 0.625rem;
  display: flex;
  align-items: center;
  cursor: pointer;
  transition: opacity 200ms;
  background: none;
  border: none;
  padding: 0;
}

.ai-field-action:hover {
  opacity: 0.7;
}

.ai-input {
  width: 100%;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--border-input);
  border-radius: 0.5rem;
  background: var(--bg-input);
  color: var(--text-primary);
  font-size: 0.75rem;
  font-weight: 500;
  line-height: 1.25rem;
  outline: none;
  transition: border-color 200ms, box-shadow 200ms;
}

.ai-input:focus {
  border-color: var(--border-input-focus);
  box-shadow: 0 0 0 1px var(--accent);
}

.ai-input--icon {
  padding-left: 2rem;
}

.ai-input--action {
  padding-right: 2.25rem;
}
</style>
