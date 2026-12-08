<script setup>
import { ref, inject } from 'vue'
import { Download, Upload, Loader2, AlertTriangle, CheckCircle2, Database } from '@lucide/vue'

const { confirm } = inject('confirm', {})
const exporting = ref(false)
const restoring = ref(false)
const message = ref('')
const messageType = ref('success')
const fileInput = ref(null)

function getAuthHeaders() {
  try {
    const session = JSON.parse(localStorage.getItem('nax-session') || 'null')
    return session?.token ? { Authorization: `Bearer ${session.token}` } : {}
  } catch {
    return {}
  }
}

async function handleExport() {
  exporting.value = true
  message.value = ''
  try {
    const res = await fetch('/api/admin/backup/export', { headers: getAuthHeaders() })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      throw new Error(data?.error || `导出失败 (${res.status})`)
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `nax-full-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    message.value = '全站备份已导出'
    messageType.value = 'success'
  } catch (err) {
    message.value = err.message || '导出失败'
    messageType.value = 'error'
  } finally {
    exporting.value = false
  }
}

function pickFile() {
  if (exporting.value || restoring.value) return
  fileInput.value?.click()
}

async function handleFileChange(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return

  if (file.size > 25 * 1024 * 1024) {
    message.value = '备份文件超过 25MB，无法恢复'
    messageType.value = 'error'
    return
  }

  const ok = await confirm(
    '恢复会用备份文件覆盖当前全站数据（用户、分类、链接、点击记录、站点设置），操作不可撤销，恢复后可能需要重新登录。',
    { title: '全站恢复', type: 'danger', confirmText: '确认恢复', requireInput: '恢复' },
  )
  if (!ok) return

  restoring.value = true
  message.value = ''
  try {
    const json = JSON.parse(await file.text())
    const res = await fetch('/api/admin/backup/restore', {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(json),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok) throw new Error(data?.error || `恢复失败 (${res.status})`)
    message.value = data?.message || '恢复完成'
    messageType.value = 'success'
    setTimeout(() => window.location.reload(), 1500)
  } catch (err) {
    message.value = err.message || '恢复失败'
    messageType.value = 'error'
  } finally {
    restoring.value = false
  }
}
</script>

<template>
  <div class="rounded-[var(--radius-lg)] border overflow-hidden"
    :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }">
    <div class="px-5 py-4 border-b flex items-center gap-3" :style="{ borderColor: 'var(--border-card)' }">
      <div class="flex items-center justify-center w-8 h-8 rounded-lg shrink-0"
        :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }">
        <Database :size="15" :stroke-width="1.5" />
      </div>
      <div class="min-w-0">
        <h3 class="text-sm font-bold tracking-tight" :style="{ color: 'var(--text-primary)' }">全站备份与恢复</h3>
        <p class="text-[11px] mt-0.5" :style="{ color: 'var(--text-muted)' }">导出或恢复用户、分类、链接、点击记录与站点设置</p>
      </div>
    </div>

    <div class="px-5 py-4 space-y-3">
      <div class="flex flex-wrap items-center gap-2">
      <button
        @click="handleExport"
        :disabled="exporting || restoring"
        class="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all duration-200 disabled:opacity-50"
        :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
      >
        <Loader2 v-if="exporting" :size="12" :stroke-width="2" class="animate-spin" />
        <Download v-else :size="12" :stroke-width="2" />
        {{ exporting ? '导出中...' : '导出全站备份' }}
      </button>

      <button
        @click="pickFile"
        :disabled="exporting || restoring"
        class="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border cursor-pointer transition-all duration-200 disabled:opacity-50"
        :style="{ backgroundColor: 'var(--bg-input)', color: '#DC2626', borderColor: 'rgba(220,38,38,0.35)' }"
      >
        <Loader2 v-if="restoring" :size="12" :stroke-width="2" class="animate-spin" />
        <Upload v-else :size="12" :stroke-width="2" />
        {{ restoring ? '恢复中...' : '从备份恢复' }}
      </button>

      <input
        ref="fileInput"
        type="file"
        accept=".json,application/json"
        class="hidden"
        :disabled="restoring"
        @change="handleFileChange"
      />
    </div>

    <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
      备份文件包含用户密码哈希及邮件 / AI 等敏感配置，请妥善保管，不要公开分享。
    </p>

    <div
      v-if="message"
      class="flex items-center gap-1.5 text-[11px] font-semibold"
      :style="{ color: messageType === 'error' ? '#EF4444' : '#22C55E' }"
    >
      <AlertTriangle v-if="messageType === 'error'" :size="12" :stroke-width="2" />
      <CheckCircle2 v-else :size="12" :stroke-width="2" />
      {{ message }}
    </div>
    </div>
  </div>
</template>
