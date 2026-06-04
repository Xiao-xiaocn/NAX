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
  can_create_links: true,
  can_edit_links: true,
  can_delete_links: true,
  can_customize: null, // null = follow global, 0 = never, 1 = always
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
        can_create_links: !!data.user.can_create_links,
        can_edit_links: !!data.user.can_edit_links,
        can_delete_links: !!data.user.can_delete_links,
        can_customize: data.user.can_customize !== undefined ? data.user.can_customize : null,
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
    const res = await fetch(`/api/admin/users/${selectedUserId.value}/permissions`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(perms.value),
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
          {{ user.username }} ({{ user.email }}) {{ user.is_admin ? '[管理员]' : '' }}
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
            <span v-if="selectedUser.is_admin" class="ml-1 px-1 py-0.5 rounded text-[9px]" style="color: #F59E0B; background: rgba(245,158,11,0.1);">管理员</span>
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

      <!-- Boolean toggles -->
      <div class="space-y-3">
        <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
          操作权限
        </label>
        <div class="space-y-2">
          <label class="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer border transition-all duration-150"
            :style="{
              backgroundColor: perms.can_create_links ? 'var(--accent-soft)' : 'var(--bg-input)',
              borderColor: perms.can_create_links ? 'var(--accent)' : 'var(--border-input)',
            }"
          >
            <input v-model="perms.can_create_links" type="checkbox" class="accent-current" />
            <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许创建链接</span>
          </label>

          <label class="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer border transition-all duration-150"
            :style="{
              backgroundColor: perms.can_edit_links ? 'var(--accent-soft)' : 'var(--bg-input)',
              borderColor: perms.can_edit_links ? 'var(--accent)' : 'var(--border-input)',
            }"
          >
            <input v-model="perms.can_edit_links" type="checkbox" class="accent-current" />
            <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许编辑链接</span>
          </label>

          <label class="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer border transition-all duration-150"
            :style="{
              backgroundColor: perms.can_delete_links ? 'var(--accent-soft)' : 'var(--bg-input)',
              borderColor: perms.can_delete_links ? 'var(--accent)' : 'var(--border-input)',
            }"
          >
            <input v-model="perms.can_delete_links" type="checkbox" class="accent-current" />
            <span class="text-xs font-semibold" :style="{ color: 'var(--text-primary)' }">允许删除链接</span>
          </label>
        </div>
      </div>

      <!-- Customization override -->
      <div class="space-y-2">
        <label class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
          自定义权限例外
        </label>
        <select
          v-model="perms.can_customize"
          class="w-full px-3 py-2.5 rounded-lg border text-xs font-semibold outline-none cursor-pointer transition-all duration-200"
          :style="{
            backgroundColor: 'var(--bg-input)',
            borderColor: 'var(--border-input)',
            color: 'var(--text-primary)',
          }"
        >
          <option :value="null">跟随全局设置</option>
          <option :value="1">始终允许自定义</option>
          <option :value="0">始终禁止自定义</option>
        </select>
        <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
          设置例外后，该用户不受全局「用户自定义」开关控制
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
