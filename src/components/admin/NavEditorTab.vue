<script setup>
import { ref, computed, onMounted, nextTick, inject } from 'vue'
import {
  Plus, Edit3, Trash2, GripVertical, MousePointerClick,
  AlertTriangle, RefreshCw, ChevronRight,
  FolderOpen, ExternalLink,
} from '@lucide/vue'
import { useNavData } from '../../composables/useNavData'
import { useSortable } from '../../composables/useSortable'
import { useAuth } from '../../composables/useAuth'
const { confirm, alert } = inject('confirm', {})
import CategoryFormModal from './CategoryFormModal.vue'
import LinkFormModal from './LinkFormModal.vue'
import JsonImportExport from './JsonImportExport.vue'
import IconRenderer from './IconRenderer.vue'
import ClickDetailModal from './ClickDetailModal.vue'

const {
  navLinks, categories, fetchNavData,
  createCategory, updateCategory, deleteCategory, reorderCategories,
  createLink, updateLink, deleteLink, reorderLinks,
} = useNavData()
const { initSortable } = useSortable()
const { isSuperAdmin } = useAuth()

// System default items (user_id IS NULL) can only be deleted by super admin
function canDeleteItem(item) {
  if (item.user_id === null && !isSuperAdmin.value) return false
  return true
}

// ── UI State ───────────────────────────────────
const selectedCategoryId = ref('')
const toast = ref('')
const toastType = ref('success')

// Modals
const showCategoryForm = ref(false)
const editingCategory = ref(null)
const showLinkForm = ref(false)
const editingLink = ref(null)
const showClickDetail = ref(false)
const clickDetailLink = ref(null)

// Sortable containers
const categoryListRef = ref(null)
const linkListRefs = {}

// ── Computed ───────────────────────────────────

const selectedCategory = computed(() =>
  categories.value.find(c => c.id === selectedCategoryId.value),
)

const categoryLinks = computed(() =>
  navLinks.value.filter(l => (l.category_id || l.category) === selectedCategoryId.value),
)

const linksByCategory = computed(() => {
  const map = {}
  for (const l of navLinks.value) {
    const cid = l.category_id || l.category
    if (!map[cid]) map[cid] = []
    map[cid].push(l)
  }
  return map
})

// Total links count
const totalLinks = computed(() => navLinks.value.length)

// ── Toast ──────────────────────────────────────

let toastTimer = null
function showToast(msg, type = 'success') {
  toast.value = msg
  toastType.value = type
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 3000)
}

function handleError(err) {
  showToast(typeof err === 'string' ? err : err.message, 'error')
}

// ── Lifecycle ──────────────────────────────────

onMounted(async () => {
  await fetchNavData()
  if (categories.value.length > 0) {
    selectedCategoryId.value = categories.value[0].id
  }
  await nextTick()
  initCategorySortable()
  if (selectedCategoryId.value) {
    initLinkSortable(selectedCategoryId.value)
  }
})

// ── Category Drag ──────────────────────────────

function initCategorySortable() {
  if (!categoryListRef.value) return
  initSortable(categoryListRef.value, {
    handle: '.cat-drag-handle',
    onEnd: async () => {
      const items = categoryListRef.value.querySelectorAll('[data-cat-id]')
      const orderedIds = Array.from(items).map(el => el.dataset.catId)
      try {
        await reorderCategories(orderedIds)
        showToast('分类排序已保存')
      } catch (err) {
        handleError(err)
      }
    },
  })
}

function initLinkSortable(categoryId) {
  const el = linkListRefs[categoryId]
  if (!el) return
  initSortable(el, {
    handle: '.link-drag-handle',
    group: 'nav-links',
    onEnd: async (evt) => {
      const items = el.querySelectorAll('[data-link-id]')
      const orderedIds = Array.from(items).map(el => el.dataset.linkId)
      const targetCatId = evt.to?.closest?.('[data-link-cat]')?.dataset?.linkCat || categoryId

      try {
        await reorderLinks(targetCatId, orderedIds)
        showToast('链接排序已保存')
      } catch (err) {
        handleError(err)
        await fetchNavData()
      }
    },
  })
}

function onCategorySelect(catId) {
  selectedCategoryId.value = catId
  nextTick(() => {
    initLinkSortable(catId)
  })
}

// ── Category actions ───────────────────────────

function openNewCategory() {
  editingCategory.value = null
  showCategoryForm.value = true
}

function openEditCategory(cat) {
  editingCategory.value = cat
  showCategoryForm.value = true
}

async function handleCategorySaved({ id, label, icon, is_public, isEdit }) {
  showCategoryForm.value = false
  try {
    if (isEdit) {
      await updateCategory(id, { label, icon, is_public })
      showToast('分类已更新')
    } else {
      await createCategory({ id, label, icon, is_public })
      selectedCategoryId.value = id
      showToast('分类已创建')
      await nextTick()
      initLinkSortable(id)
    }
  } catch (err) { handleError(err) }
}

async function handleDeleteCategory(cat) {
  const linkCount = (linksByCategory.value[cat.id] || []).length

  if (linkCount > 0) {
    const ok = await confirm(
      `确定要删除分类 "${cat.label}" 吗？\n该分类下有 ${linkCount} 个链接，删除分类后这些链接将一并被删除。`,
      { title: '删除分类', type: 'danger', confirmText: '确认删除', requireInput: '确认删除' }
    )
    if (!ok) return
  } else {
    const ok = await confirm(`确认删除分类 "${cat.label}"？`, { title: '删除分类', type: 'danger' })
    if (!ok) return
  }

  try {
    await deleteCategory(cat.id, { force: linkCount > 0 })
    if (selectedCategoryId.value === cat.id) {
      selectedCategoryId.value = categories.value[0]?.id || ''
    }
    showToast('分类已删除')
  } catch (err) { handleError(err) }
}

// ── Link actions ───────────────────────────────

function openNewLink() {
  editingLink.value = null
  showLinkForm.value = true
}

function openEditLink(link) {
  editingLink.value = link
  showLinkForm.value = true
}

async function handleLinkSaved(data) {
  showLinkForm.value = false
  try {
    if (data.isEdit) {
      await updateLink(data.id, {
        title: data.title, description: data.description,
        url: data.url, icon: data.icon, tags: data.tags,
        category_id: data.category_id,
        is_public: data.is_public,
      })
      showToast('链接已更新')
    } else {
      await createLink(data)
      showToast('链接已创建')
    }
    await nextTick()
    initLinkSortable(selectedCategoryId.value)
  } catch (err) { handleError(err) }
}

async function handleDeleteLink(link) {
  const ok = await confirm(`确认删除链接 "${link.title}"？`, { title: '删除链接', type: 'danger' })
  if (!ok) return
  try {
    await deleteLink(link.id)
    showToast('链接已删除')
  } catch (err) { handleError(err) }
}

// ── Refresh ────────────────────────────────────

async function handleRefresh() {
  await fetchNavData()
  await nextTick()
  initCategorySortable()
  if (selectedCategoryId.value) {
    initLinkSortable(selectedCategoryId.value)
  }
  showToast('数据已刷新')
}

// ── Open link in new tab ───────────────────────

function openLink(url) {
  if (!/^https?:\/\//i.test(url)) return
  window.open(url, '_blank', 'noopener,noreferrer')
}

function openClickDetail(link) {
  clickDetailLink.value = link
  showClickDetail.value = true
}
</script>

<template>
  <div class="nav-editor space-y-4">
    <!-- ═══ Toolbar ═══ -->
    <div
      class="flex flex-wrap items-center justify-between gap-3 p-4 rounded-[var(--radius-lg)] border"
      :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-card)',
      }"
    >
      <div class="flex items-center gap-2 flex-wrap">
        <button
          @click="openNewCategory"
          class="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 hover:opacity-85"
          :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
        >
          <Plus :size="13" :stroke-width="2" />
          添加分类
        </button>
        <button
          @click="handleRefresh"
          class="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 hover:opacity-85"
          :style="{ backgroundColor: 'var(--btn-secondary-bg)', color: 'var(--btn-secondary-text)' }"
        >
          <RefreshCw :size="13" :stroke-width="2" />
          刷新
        </button>
        <span
          class="text-[10px] font-mono font-bold px-2 py-1 rounded-md"
          :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-muted)' }"
        >
          {{ categories.length }} 分类 · {{ totalLinks }} 链接
        </span>
      </div>
      <JsonImportExport @refreshed="handleRefresh" />
    </div>

    <!-- Toast -->
    <Transition name="toast-slide">
      <div
        v-if="toast"
        class="flex items-center gap-2 text-xs px-3 py-2.5 rounded-lg font-semibold"
        :style="{
          backgroundColor: toastType === 'error' ? 'rgba(239,68,68,0.12)' : toastType === 'success' ? 'rgba(34,197,94,0.12)' : 'var(--accent-soft)',
          color: toastType === 'error' ? '#EF4444' : toastType === 'success' ? '#22C55E' : 'var(--accent)',
        }"
      >
        <AlertTriangle v-if="toastType === 'error'" :size="13" :stroke-width="2" />
        <span>{{ toast }}</span>
      </div>
    </Transition>

    <!-- ═══ Editor Layout ═══ -->
    <div
      class="grid grid-cols-1 md:grid-cols-2 gap-0 border rounded-[var(--radius-lg)] overflow-hidden"
      :style="{ borderColor: 'var(--border-card)' }"
    >
      <!-- ── LEFT: Category List ── -->
      <div
        class="flex flex-col border-r md:border-b-0 border-b"
        :style="{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-secondary)' }"
      >
        <!-- Header -->
        <div class="flex items-center justify-between px-4 py-3 border-b" :style="{ borderColor: 'var(--border-card)' }">
          <div class="flex items-center gap-2">
            <FolderOpen :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
            <h3 class="text-[10px] font-black uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
              分类列表
            </h3>
          </div>
          <span
            class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded"
            :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-muted)' }"
          >
            {{ categories.length }}
          </span>
        </div>

        <!-- Empty state -->
        <div
          v-if="categories.length === 0"
          class="flex-1 flex flex-col items-center justify-center gap-3 py-12 px-4"
        >
          <FolderOpen :size="28" :stroke-width="1" :color="'var(--text-muted)'" class="opacity-30" />
          <p class="text-xs text-center" :style="{ color: 'var(--text-muted)' }">
            暂无分类<br>
            <span class="text-[10px] opacity-60">点击上方"添加分类"按钮创建</span>
          </p>
        </div>

        <!-- Category list -->
        <div
          v-else
          ref="categoryListRef"
          class="flex-1 overflow-y-auto space-y-0.5 p-2"
        >
          <div
            v-for="cat in categories"
            :key="cat.id"
            :data-cat-id="cat.id"
            @click="onCategorySelect(cat.id)"
            class="cat-item flex items-center gap-2.5 px-3 py-2.5 rounded-lg cursor-pointer transition-all duration-150 group border select-none"
            :style="{
              backgroundColor: selectedCategoryId === cat.id ? 'var(--accent-soft)' : 'var(--bg-card)',
              borderColor: selectedCategoryId === cat.id ? 'var(--accent)' : 'transparent',
            }"
          >
            <!-- Drag handle -->
            <span
              class="cat-drag-handle p-0.5 cursor-grab active:cursor-grabbing shrink-0 opacity-40 hover:opacity-80 transition-opacity"
              :style="{ color: 'var(--text-muted)' }"
            >
              <GripVertical :size="14" :stroke-width="1.5" />
            </span>

            <!-- Category icon -->
            <span
              class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors"
              :style="{
                backgroundColor: selectedCategoryId === cat.id ? 'var(--bg-badge)' : 'var(--bg-secondary)',
                color: selectedCategoryId === cat.id ? 'var(--text-primary)' : 'var(--text-muted)',
              }"
            >
              <IconRenderer
                :icon="cat.icon"
                :size="15"
                :stroke-width="1.5"
              />
            </span>

            <!-- Label + count -->
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="text-xs font-semibold truncate" :style="{ color: 'var(--text-primary)' }">
                  {{ cat.label }}
                </span>
                <span
                  v-if="cat.is_public && cat.user_id && cat.review_status === 'approved'"
                  class="text-[9px] font-semibold px-1 py-0.5 rounded shrink-0"
                  :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }"
                >公开</span>
                <span
                  v-if="cat.user_id && cat.review_status && cat.review_status !== 'approved'"
                  class="text-[9px] font-semibold px-1 py-0.5 rounded shrink-0"
                  :style="{
                    backgroundColor: cat.review_status === 'pending' ? 'rgba(245,158,11,0.12)' : 'rgba(239,68,68,0.12)',
                    color: cat.review_status === 'pending' ? '#F59E0B' : '#EF4444',
                  }"
                >{{ cat.review_status === 'pending' ? '审核中' : cat.review_status === 'rejected' ? '已打回' : '已封禁' }}</span>
              </div>
            </div>

            <!-- Link count badge -->
            <span
              class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md shrink-0"
              :style="{
                backgroundColor: selectedCategoryId === cat.id ? 'var(--bg-badge)' : 'var(--bg-secondary)',
                color: 'var(--text-muted)',
              }"
            >
              {{ (linksByCategory[cat.id] || []).length }}
            </span>

            <!-- Chevr on right -->
            <ChevronRight
              :size="12"
              :stroke-width="2"
              :class="selectedCategoryId === cat.id ? 'opacity-70' : 'opacity-0 group-hover:opacity-40'"
              :style="{ color: 'var(--text-muted)', transition: 'opacity 150ms' }"
            />

            <!-- Actions (appear on hover) -->
            <div
              class="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1"
            >
              <button
                @click.stop="openEditCategory(cat)"
                class="p-1 rounded hover:opacity-70 transition-opacity"
                :style="{ color: 'var(--text-muted)' }"
                :aria-label="`编辑 ${cat.label}`"
              >
                <Edit3 :size="12" :stroke-width="1.5" />
              </button>
              <button
                v-if="canDeleteItem(cat)"
                @click.stop="handleDeleteCategory(cat)"
                class="p-1 rounded hover:opacity-70 transition-opacity"
                style="color: #EF4444"
                :aria-label="`删除 ${cat.label}`"
              >
                <Trash2 :size="12" :stroke-width="1.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ── RIGHT: Link List ── -->
      <div
        class="flex flex-col"
        :style="{ backgroundColor: 'var(--bg-card)' }"
      >
        <!-- Header -->
        <div class="flex items-center justify-between px-4 py-3 border-b" :style="{ borderColor: 'var(--border-card)' }">
          <div class="flex items-center gap-2 min-w-0">
            <span
              v-if="selectedCategory"
              class="w-6 h-6 rounded-lg flex items-center justify-center shrink-0"
              :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-primary)' }"
            >
              <IconRenderer
                :icon="selectedCategory.icon"
                :size="12"
                :stroke-width="1.5"
              />
            </span>
            <h3 class="text-[10px] font-black uppercase tracking-wider truncate" :style="{ color: 'var(--text-muted)' }">
              {{ selectedCategory ? selectedCategory.label + ' — 链接' : '请选择分类' }}
            </h3>
          </div>
          <div class="flex items-center gap-2">
            <span
              v-if="selectedCategory"
              class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded"
              :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-muted)' }"
            >
              {{ categoryLinks.length }}
            </span>
            <button
              v-if="selectedCategory"
              @click="openNewLink"
              class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer transition-all duration-200 hover:opacity-85"
              :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
            >
              <Plus :size="11" :stroke-width="2.5" />
              添加链接
            </button>
          </div>
        </div>

        <!-- Empty state: no category selected -->
        <div
          v-if="!selectedCategory"
          class="flex-1 flex flex-col items-center justify-center gap-3 py-16"
        >
          <ChevronRight :size="28" :stroke-width="1" :color="'var(--text-muted)'" class="opacity-30" />
          <p class="text-xs text-center" :style="{ color: 'var(--text-muted)' }">
            选择左侧分类查看链接
          </p>
        </div>

        <!-- Empty state: no links in category -->
        <div
          v-else-if="categoryLinks.length === 0"
          class="flex-1 flex flex-col items-center justify-center gap-3 py-16"
        >
          <ExternalLink :size="28" :stroke-width="1" :color="'var(--text-muted)'" class="opacity-30" />
          <p class="text-xs text-center" :style="{ color: 'var(--text-muted)' }">
            该分类下暂无链接<br>
            <span class="text-[10px] opacity-60">点击上方"添加链接"按钮创建</span>
          </p>
        </div>

        <!-- Link sortable list -->
        <div
          v-else
          :ref="(el) => { if (el) linkListRefs[selectedCategoryId] = el }"
          :data-link-cat="selectedCategoryId"
          class="flex-1 overflow-y-auto space-y-0.5 p-2"
        >
          <div
            v-for="link in categoryLinks"
            :key="link.id"
            :data-link-id="link.id"
            class="link-item flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-all duration-150 group border select-none"
            :style="{
              backgroundColor: 'var(--bg-secondary)',
              borderColor: 'transparent',
            }"
          >
            <!-- Drag handle -->
            <span
              class="link-drag-handle p-0.5 cursor-grab active:cursor-grabbing shrink-0 opacity-40 hover:opacity-80 transition-opacity"
              :style="{ color: 'var(--text-muted)' }"
            >
              <GripVertical :size="14" :stroke-width="1.5" />
            </span>

            <!-- Link icon (favicon + Lucide fallback) -->
            <IconRenderer
              :url="link.url"
              :icon="link.icon"
              :size="18"
              :stroke-width="1.5"
              class="w-8 h-8 rounded-lg shrink-0"
              :style="{
                backgroundColor: 'var(--bg-badge)',
                color: 'var(--text-muted)',
              }"
            />

            <!-- Link info -->
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="text-xs font-semibold truncate" :style="{ color: 'var(--text-primary)' }">
                  {{ link.title }}
                </span>
                <button
                  @click.stop="openLink(link.url)"
                  class="p-0.5 rounded opacity-0 group-hover:opacity-70 hover:opacity-100 transition-all shrink-0"
                  :style="{ color: 'var(--text-muted)' }"
                  :title="`打开 ${link.url}`"
                >
                  <ExternalLink :size="10" :stroke-width="2" />
                </button>
              </div>
              <div class="flex items-center gap-2">
                <span class="text-[10px] truncate" :style="{ color: 'var(--text-muted)' }">
                  {{ link.url }}
                </span>
                <span
                  v-if="link.user_id"
                  class="text-[9px] font-semibold px-1.5 py-0.5 rounded shrink-0"
                  :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-muted)' }"
                >
                  {{ link.owner_username || '用户#' + link.user_id }}
                </span>
                <span
                  v-else
                  class="text-[9px] font-semibold px-1.5 py-0.5 rounded shrink-0"
                  :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }"
                >系统</span>
              </div>
            </div>

            <!-- Tags -->
            <div
              v-if="link.tags && link.tags.length"
              class="hidden lg:flex items-center gap-1 shrink-0"
            >
              <span
                v-for="tag in link.tags.slice(0, 2)"
                :key="tag"
                class="text-[9px] font-semibold px-1.5 py-0.5 rounded"
                :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-muted)' }"
              >
                {{ tag }}
              </span>
            </div>

            <!-- Click count (clickable to see detail) -->
            <button
              @click.stop="openClickDetail(link)"
              class="flex items-center gap-1 text-[10px] font-mono font-bold shrink-0 cursor-pointer rounded px-1.5 py-0.5 transition-all hover:opacity-70"
              :style="{ color: (link.click_count || link.clicks) > 0 ? 'var(--accent)' : 'var(--text-muted)' }"
              :title="`查看 ${link.title} 的点击详情`"
            >
              <MousePointerClick :size="10" :stroke-width="1.5" />
              {{ link.click_count || link.clicks || 0 }}
            </button>

            <!-- Actions -->
            <div class="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              <button
                @click="openEditLink(link)"
                class="p-1 rounded hover:opacity-70 transition-opacity"
                :style="{ color: 'var(--text-muted)' }"
                :aria-label="`编辑 ${link.title}`"
              >
                <Edit3 :size="12" :stroke-width="1.5" />
              </button>
              <button
                v-if="canDeleteItem(link)"
                @click="handleDeleteLink(link)"
                class="p-1 rounded hover:opacity-70 transition-opacity"
                style="color: #EF4444"
                :aria-label="`删除 ${link.title}`"
              >
                <Trash2 :size="12" :stroke-width="1.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ═══ Modals ═══ -->
    <CategoryFormModal
      v-if="showCategoryForm"
      :category="editingCategory"
      :categories="categories"
      @close="showCategoryForm = false"
      @saved="handleCategorySaved"
    />

    <LinkFormModal
      v-if="showLinkForm"
      :link="editingLink"
      :links="navLinks"
      :categories="categories"
      :default-category-id="selectedCategoryId"
      @close="showLinkForm = false"
      @saved="handleLinkSaved"
    />

    <ClickDetailModal
      v-if="showClickDetail"
      :link="clickDetailLink"
      @close="showClickDetail = false"
    />
  </div>
</template>

<style scoped>
.nav-editor {
  min-height: 480px;
}

.cat-item,
.link-item {
  min-height: 44px; /* Touch target minimum */
}

.toast-slide-enter-active {
  animation: toastIn 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.toast-slide-leave-active {
  animation: toastOut 0.2s cubic-bezier(0.4, 0, 1, 1);
}
@keyframes toastIn {
  from { opacity: 0; transform: translateY(-6px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes toastOut {
  from { opacity: 1; transform: translateY(0); }
  to   { opacity: 0; transform: translateY(-6px); }
}
</style>
