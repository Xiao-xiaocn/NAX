<script setup>
import { ref, watch, computed } from 'vue'
import { Shield, Save, AlertTriangle, Check } from '@lucide/vue'

const SESSION_KEY = 'nax-session'

function getAuthHeaders() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')
    return s?.token ? { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json' } : {}
  } catch {
    return {}
  }
}

// ── State ──────────────────────────────────────

const users = ref([])
const loading = ref(true)
const selectedUserId = ref(null)
const saving = ref(false)
const toast = ref('')
const toastType = ref('success')

const perms = ref({
  max_categories: 20,
  max_links: 50,
  can_customize: true,
  hide_default_nav: true,
  can_use_ai: true,
})

const selectedUser = computed(() =>
  users.value.find(u => u.id === selectedUserId.value)
)

// ── Fetch users ────────────────────────────────

async function fetchUsers() {
  loading.value = true
  try {
    const res = await fetch('/api/admin/users', { headers: getAuthHeaders() })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error)
    users.value = data.users || []
  } catch (err) {
    console.error('[PermissionsTab]', err)
  } finally {
    loading.value = false
  }
}

// ── Fetch / set permissions for selected user ──

watch(selectedUserId, async (id) => {
  if (!id) return
  try {
    const res = await fetch(`/api/admin/users/${id}/permissions`, {
      headers: getAuthHeaders(),
    })
    const data = await res.json()
    if (res.ok && data.user) {
      perms.value = {
        max_categories: data.user.max_categories || 20,
        max_links: data.user.max_links || 50,
        can_customize: !!data.user.can_customize,
        hide_default_nav: !!data.user.hide_default_nav,
        can_use_ai: data.user.can_use_ai !== undefined ? !!data.user.can_use_ai : true,
      }
    }
  } catch (err) {
    console.error('[PermissionsTab]', err)
  }
})

// ── Save ───────────────────────────────────────

async function handleSave() {
  if (!selectedUserId.value) return
  saving.value = true
  try {
    const body = {
      max_categories: perms.value.max_categories,
      max_links: perms.value.max_links,
      can_customize: perms.value.can_customize ? 1 : 0,
      hide_default_nav: perms.value.hide_default_nav ? 1 : 0,
      can_use_ai: perms.value.can_use_ai ? 1 : 0,
    }
    const res = await fetch(`/api/admin/users/${selectedUserId.value}/permissions`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error)
    showToast('权限已保存', 'success')
    await fetchUsers()
  } catch (err) {
    showToast(err.message, 'error')
  } finally {
    saving.value = false
  }
}

function showToast(msg, type = 'success') {
  toast.value = msg
  toastType.value = type
  setTimeout(() => { toast.value = '' }, 3000)
}

// ── Init ───────────────────────────────────────

fetchUsers()
</script>

<template>
  <div class="space-y-4">
    <!-- Toast -->
    <div
      v-if="toast"
      class="flex items-center gap-2 text-xs px-3 py-2.5 rounded-lg font-semibold"
      :style="{
        backgroundColor: toastType === 'error' ? 'rgba(239,68,68,0.12)' : 'rgba(34,197,94,0.12)',
        color: toastType === 'error' ? '#EF4444' : '#22C55E',
      }"
    >
      <AlertTriangle v-if="toastType === 'error'" :size="13" />
      <Check v-else :size="13" />
      {{ toast }}
    </div>

    <!-- User selector -->
    <div
      class="p-5 rounded-[var(--radius-lg)] border space-y-3"
      :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-card)',
      }"
    >
      <div class="flex items-center gap-2">
        <Shield :size="14" :stroke-width="1.5" :color="'var(--accent)'" />
        <label class="text-[10px] font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
          选择用户
        </label>
      </div>

      <select
        v-model="selectedUserId"
        class="w-full px-3 py-2.5 rounded-lg border text-xs font-semibold outline-none cursor-pointer transition-all duration-200"
        :style="{
          backgroundColor: 'var(--bg-input)',
          borderColor: 'var(--border-input)',
          color: 'var(--text-primary)',
        }"
      >
        <option :value="null" disabled>选择用户...</option>
        <option v-for="user in users" :key="user.id" :value="user.id">
          {{ user.username }} ({{ user.email }}) {{ user.is_super_admin ? '[超级管理员]' : user.is_admin ? '[管理员]' : '' }}
        </option>
      </select>

      <p v-if="loading" class="text-[10px]" :style="{ color: 'var(--text-muted)' }">加载中...</p>
    </div>

    <!-- Permission form -->
    <div
      v-if="selectedUser"
      class="p-5 rounded-[var(--radius-lg)] border space-y-5"
      :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-card)',
      }"
    >
      <div class="flex items-center justify-between">
        <div>
          <h3 class="text-sm font-black uppercase tracking-wider" :style="{ color: 'var(--text-primary)' }">
            权限设置
          </h3>
          <p class="text-[10px] font-semibold mt-0.5" :style="{ color: 'var(--text-muted)' }">
            {{ selectedUser.username }}
            <span v-if="selectedUser.is_super_admin" class="ml-1 px-1 py-0.5 rounded text-[9px]" style="color: #8B5CF6; background: rgba(139,92,246,0.1);">超级管理员</span>
            <span v-else-if="selectedUser.is_admin" class="ml-1 px-1 py-0.5 rounded text-[9px]" style="color: #F59E0B; background: rgba(245,158,11,0.1);">管理员</span>
            <span v-else class="ml-1 px-1 py-0.5 rounded text-[9px]" :style="{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-badge)' }">普通用户</span>
          </p>
        </div>
      </div>

      <!-- Numeric limits -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div class="space-y-1.5">
          <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            最大分类数
          </label>
          <input
            v-model.number="perms.max_categories"
            type="number"
            min="0"
            max="200"
            class="w-full px-3 py-2 rounded-lg border text-xs font-bold outline-none transition-all duration-200"
            :style="{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-input)',
              color: 'var(--text-primary)',
            }"
          />
        </div>
        <div class="space-y-1.5">
          <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
            最大链接数
          </label>
          <input
            v-model.number="perms.max_links"
            type="number"
            min="0"
            max="1000"
            class="w-full px-3 py-2 rounded-lg border text-xs font-bold outline-none transition-all duration-200"
            :style="{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-input)',
              color: 'var(--text-primary)',
            }"
          />
        </div>
      </div>

      <!-- Customization permissions -->
      <div class="space-y-3">
        <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
          自定义权限
        </label>
        <label class="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer border transition-all duration-150"
          :style="{
            backgroundColor: perms.can_customize ? 'var(--accent-soft)' : 'var(--bg-input)',
            borderColor: perms.can_customize ? 'var(--accent)' : 'var(--border-input)',
          }"
        >
          <input v-model="perms.can_customize" type="checkbox" class="checkbox-accent" />
          <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许用户自定义分类与链接</span>
        </label>
        <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">允许该用户添加、编辑、删除自己的导航分类和链接</p>
        <label class="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer border transition-all duration-150"
          :style="{
            backgroundColor: perms.hide_default_nav ? 'var(--accent-soft)' : 'var(--bg-input)',
            borderColor: perms.hide_default_nav ? 'var(--accent)' : 'var(--border-input)',
          }"
        >
          <input v-model="perms.hide_default_nav" type="checkbox" class="checkbox-accent" />
          <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许隐藏默认导航</span>
        </label>
        <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">允许该用户在偏好设置中隐藏系统默认导航链接</p>
      </div>

      <!-- AI usage permission -->
      <div class="space-y-2">
        <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
          AI 功能
        </label>
        <label class="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer border transition-all duration-150"
          :style="{
            backgroundColor: perms.can_use_ai ? 'var(--accent-soft)' : 'var(--bg-input)',
            borderColor: perms.can_use_ai ? 'var(--accent)' : 'var(--border-input)',
          }"
        >
          <input v-model="perms.can_use_ai" type="checkbox" class="checkbox-accent" />
          <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许使用 AI 补全功能</span>
        </label>
        <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
          关闭后该用户无法在创建链接时使用 AI 自动补全
        </p>
      </div>

      <!-- Save -->
      <div class="flex items-center justify-end pt-2">
        <button
          @click="handleSave"
          :disabled="saving"
          class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50 hover:opacity-85"
          :style="{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
        >
          <Save :size="12" :stroke-width="2" />
          {{ saving ? '保存中...' : '保存权限' }}
        </button>
      </div>
    </div>

    <!-- No user selected -->
    <div
      v-else-if="!loading"
      class="p-8 rounded-[var(--radius-lg)] border flex flex-col items-center justify-center gap-2"
      :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-card)',
      }"
    >
      <Shield :size="24" :stroke-width="1" :color="'var(--text-muted)'" class="opacity-30" />
      <p class="text-xs" :style="{ color: 'var(--text-muted)' }">选择一个用户以编辑其权限</p>
    </div>
  </div>
</template>
