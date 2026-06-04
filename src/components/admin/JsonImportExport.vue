<script setup>
import { ref } from 'vue'
import { Download, Upload, AlertTriangle } from '@lucide/vue'
import { useNavData } from '../../composables/useNavData'

const { exportData, importData } = useNavData()
const emit = defineEmits(['refreshed'])

const message = ref('')
const messageType = ref('info')
const importing = ref(false)
const fileInput = ref(null)

async function handleExport() {
  message.value = ''
  try {
    const result = await exportData()
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `nax-nav-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    message.value = '导出成功'
    messageType.value = 'success'
    setTimeout(() => { message.value = '' }, 3000)
  } catch (err) {
    message.value = '导出失败: ' + err.message
    messageType.value = 'error'
  }
}

async function handleImport() {
  const file = fileInput.value?.files?.[0]
  if (!file) return

  importing.value = true
  message.value = ''

  try {
    const text = await file.text()
    const json = JSON.parse(text)

    if (!json.data && json.categories) {
      await importData({ categories: json.categories, navLinks: json.navLinks }, 'replace')
    } else if (json.data) {
      await importData(json.data, 'replace')
    } else {
      throw new Error('无法识别的 JSON 格式')
    }

    message.value = '数据已导入'
    messageType.value = 'success'
    emit('refreshed')
  } catch (err) {
    message.value = '导入失败: ' + err.message
    messageType.value = 'error'
  } finally {
    importing.value = false
    fileInput.value.value = ''
  }
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap items-center gap-2">
      <!-- Export -->
      <button
        @click="handleExport"
        class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
        :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
      >
        <Download :size="12" :stroke-width="2" />
        导出 JSON
      </button>

      <!-- Import -->
      <label
        class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
        :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
      >
        <Upload :size="12" :stroke-width="2" />
        {{ importing ? '导入中...' : '导入 JSON' }}
        <input
          ref="fileInput"
          type="file"
          accept=".json"
          class="hidden"
          @change="handleImport"
          :disabled="importing"
        />
      </label>
    </div>

    <!-- Message -->
    <div
      v-if="message"
      class="flex items-center gap-1.5 text-xs font-semibold"
      :style="{
        color: messageType === 'error' ? '#EF4444' : messageType === 'success' ? '#22C55E' : 'var(--text-muted)',
      }"
    >
      <AlertTriangle v-if="messageType === 'error'" :size="12" :stroke-width="2" />
      {{ message }}
    </div>
  </div>
</template>
