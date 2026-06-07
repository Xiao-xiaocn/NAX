import { ref } from 'vue'

/**
 * 全局确认弹窗 composable
 * ─────────────────────────────────────────────
 * 替代浏览器原生 confirm() 和 alert()，提供统一的主题化弹窗。
 *
 * 用法:
 *   const { confirm, alert } = useConfirm()
 *
 *   // 普通确认对话框
 *   const ok = await confirm('确认删除这条记录？', { title: '删除确认', type: 'danger' })
 *   if (!ok) return
 *
 *   // 需要输入确认词的对话框
 *   const ok = await confirm('该分类下有 5 个链接', {
 *     title: '删除分类',
 *     type: 'danger',
 *     requireInput: '确认删除',
 *   })
 *   if (!ok) return  // 用户未输入正确文本或点了取消
 *
 *   // 提示对话框（仅确认按钮）
 *   await alert('操作成功', { type: 'success' })
 *
 * type: 'danger' | 'warning' | 'info' | 'success'
 */

const visible = ref(false)
const title = ref('')
const message = ref('')
const type = ref('warning')
const confirmText = ref('确认')
const cancelText = ref('取消')
const showCancel = ref(true)
const loading = ref(false)
const requireInput = ref('')

let pendingResolve = null

function open(opts) {
  title.value = opts.title || '确认操作'
  message.value = opts.message || ''
  type.value = opts.type || 'warning'
  confirmText.value = opts.confirmText || '确认'
  cancelText.value = opts.cancelText || '取消'
  showCancel.value = opts.showCancel !== false
  loading.value = false
  requireInput.value = opts.requireInput || ''
  visible.value = true

  return new Promise((resolve) => {
    pendingResolve = resolve
  })
}

function onConfirm() {
  if (pendingResolve) {
    pendingResolve(true)
    pendingResolve = null
  }
  visible.value = false
}

function onCancel() {
  if (pendingResolve) {
    pendingResolve(false)
    pendingResolve = null
  }
  visible.value = false
}

function onClose() {
  if (showCancel.value) {
    onCancel()
  }
}

/**
 * 确认对话框：有取消和确认两个按钮，返回 true/false
 */
async function confirm(message, opts = {}) {
  return open({ ...opts, message, showCancel: true })
}

/**
 * 提示对话框：仅有一个确认按钮，无返回值
 */
async function alert(message, opts = {}) {
  await open({ ...opts, message, showCancel: false, confirmText: '知道了' })
}

export function useConfirm() {
  return {
    visible,
    title,
    message,
    type,
    confirmText,
    cancelText,
    showCancel,
    loading,
    requireInput,
    onConfirm,
    onCancel,
    onClose,
    confirm,
    alert,
  }
}

// Singleton: shared across all components
const instance = {
  visible,
  title,
  message,
  type,
  confirmText,
  cancelText,
  showCancel,
  loading,
  requireInput,
  onConfirm,
  onCancel,
  onClose,
}

export default instance
