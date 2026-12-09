<script setup>
import { inject, ref, computed } from 'vue'
import {
  Search, Pencil, Trash2, Plus, Globe, Lock,
} from '@lucide/vue'
import { useEditMode } from '../composables/useEditMode'
import { useNavData } from '../composables/useNavData'
import { useGridColumns } from '../composables/useGridColumns'
import NavCard from './NavCard.vue'
import IconRenderer from './admin/IconRenderer.vue'
import CategoryFormModal from './admin/CategoryFormModal.vue'
import LinkFormModal from './admin/LinkFormModal.vue'

const { groupedFilteredLinks, isEmpty, query, isSearching } = inject('search')
const auth = inject('auth', null)
const { confirm, alert } = inject('confirm', {})
const { editMode } = useEditMode()
const { navLinks, categories, loading: navDataLoading, customizationEnabled, deleteMyCategory, deleteMyLink, createMyCategory,
  updateMyCategory, createMyLink, updateMyLink } = useNavData()
const { gridColsMobile, gridColsDesktop } = useGridColumns()

// Is the initial nav data still loading? (no data yet + loading = first fetch)
const isInitialLoading = computed(() => navDataLoading.value && navLinks.value.length === 0 && categories.value.length === 0)

// Can user customize? Per-user override > global setting
const canUserCustomize = computed(() => {
  const override = auth?.canCustomize?.value
  if (override === 1) return true
  if (override === 0) return false
  return customizationEnabled.value
})

// Grid columns: mobile + desktop settings with dynamic Tailwind classes.
// 0 = auto (responsive fallback chain)
const gridColClass = computed(() => {
  const m = gridColsMobile.value   // 0=auto(2), 1, 2
  const d = gridColsDesktop.value  // 0=auto, 2-6

  // Resolve each breakpoint to a concrete column count
  const base = m === 0 ? 2 : m               // auto→2, or user choice
  const sm   = m === 0 ? 2 : m === 1 ? 1 : 2 // auto→2, 1→1, 2→2
  const md   = d === 0 ? 3 : Math.max(base, d)
  const lg   = d === 0 ? 4 : d

  return [
    `grid-cols-${base}`,
    `sm:grid-cols-${sm}`,
    `md:grid-cols-${md}`,
    `lg:grid-cols-${lg}`,
  ].join(' ')
})

// ── Category edit modals ──
const editingCategory = ref(null)
const showCategoryForm = ref(false)

function openEditCategory(cat) {
  editingCategory.value = cat
  showCategoryForm.value = true
}

function openNewCategory() {
  editingCategory.value = null
  showCategoryForm.value = true
}

async function handleCategorySaved({ id, label, icon, is_public, isEdit }) {
  showCategoryForm.value = false
  try {
    if (isEdit) {
      await updateMyCategory(id, { label, icon, is_public })
    } else {
      await createMyCategory({ id, label, icon, is_public })
    }
  } catch (err) {
    alert(typeof err === 'string' ? err : err.message)
  }
}

async function handleDeleteCategory(cat) {
  // cat 本身就是 groupedFilteredLinks 中的一项（{ ...category, links: [] }）
  const linkCount = cat.links?.length || 0

  if (linkCount > 0) {
    // 有链接：必须输入"确认删除"才能删除
    const ok = await confirm(
      `确定要删除分类 "${cat.label}" 吗？\n该分类下有 ${linkCount} 个链接，删除分类后这些链接将一并被删除。`,
      { title: '删除分类', type: 'danger', confirmText: '确认删除', requireInput: '确认删除' }
    )
    if (!ok) return
  } else {
    // 无链接：普通确认即可
    const ok = await confirm(`确认删除分类 "${cat.label}"？`, { title: '删除分类', type: 'danger' })
    if (!ok) return
  }

  try {
    await deleteMyCategory(cat.id, { force: linkCount > 0 })
  } catch (err) {
    alert(typeof err === 'string' ? err : err.message)
  }
}

// ── Link edit modals ──
const editingLink = ref(null)
const showLinkForm = ref(false)

function openEditLink(link) {
  editingLink.value = link
  showLinkForm.value = true
}

function openNewLink() {
  editingLink.value = null
  showLinkForm.value = true
}

async function handleLinkSaved(data) {
  showLinkForm.value = false
  try {
    if (data.isEdit) {
      await updateMyLink(data.id, {
        title: data.title, description: data.description,
        url: data.url, icon: data.icon, tags: data.tags,
        category_id: data.category_id,
        is_public: data.is_public,
      })
    } else {
      await createMyLink(data)
    }
  } catch (err) {
    alert(typeof err === 'string' ? err : err.message)
  }
}

async function handleDeleteLink(link) {
  const ok = await confirm(`确认删除链接 "${link.title}"？`, { title: '删除链接', type: 'danger' })
  if (!ok) return
  try {
    await deleteMyLink(link.id)
  } catch (err) {
    alert(typeof err === 'string' ? err : err.message)
  }
}

// ── Ownership helpers ──
const currentUserId = computed(() => auth?.currentUserId?.value || null)
const isSuperAdmin = computed(() => auth?.isSuperAdmin?.value || false)

function isCategoryOwner(cat) {
  if (!currentUserId.value) return false
  if (cat.user_id == currentUserId.value) return true
  // Super admin can manage system default categories
  if (cat.user_id === null && isSuperAdmin.value) return true
  return false
}

function isLinkOwner(link) {
  if (!currentUserId.value) return false
  return link.user_id == currentUserId.value
}

// ── Active category for new link ──
const addLinkCategory = ref(null)
</script>

<template>
  <div class="space-y-12">
    <!-- Edit mode banner -->
    <div
      v-if="editMode && canUserCustomize"
      class="flex items-center justify-between px-4 py-3 rounded-[var(--radius-lg)] border"
      :style="{
        backgroundColor: 'var(--accent-soft)',
        borderColor: 'var(--accent)',
      }"
    >
      <span class="text-xs font-bold" :style="{ color: 'var(--accent)' }">
        编辑模式已开启 — 你可以编辑自己创建的链接和分类
      </span>
      <button
        @click="openNewCategory"
        class="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer transition-all duration-200"
        :style="{ background: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }"
      >
        <Plus :size="11" :stroke-width="2.5" />
        添加分类
      </button>
    </div>

    <!-- Search banner (shown when searching) -->
    <div
      v-if="isSearching"
      class="flex items-center gap-2"
    >
      <span
        class="w-1.5 h-4 rounded-full flex-shrink-0"
        :style="{ backgroundColor: 'var(--accent)' }"
      ></span>
      <h2
        class="text-xs font-black tracking-widest uppercase"
        :style="{ color: 'var(--text-muted)' }"
      >
        "{{ query }}" 搜索结果 · {{ groupedFilteredLinks.reduce((s, g) => s + g.links.length, 0) }} 个链接
      </h2>
    </div>

    <!-- ═══ LOADING SKELETON (initial fetch, before any data arrives) ═══ -->
    <template v-if="isInitialLoading && !isSearching">
      <section v-for="skeleton in 3" :key="'sk-'+skeleton" class="space-y-4">
        <!-- Skeleton category header -->
        <div class="flex items-center gap-2.5 animate-pulse">
          <div class="w-4 h-4 rounded" style="background-color: var(--bg-badge)"></div>
          <div class="h-3.5 w-20 rounded" style="background-color: var(--bg-badge)"></div>
        </div>
        <!-- Skeleton grid -->
        <div :class="['grid', gridColClass, 'gap-2 sm:gap-4 lg:gap-5']">
          <div v-for="card in 4" :key="card" class="animate-pulse">
            <div
              class="h-24 sm:h-28 rounded-[var(--radius-lg)]"
              style="background-color: var(--bg-card); border: 1px solid var(--border-card)"
            ></div>
          </div>
        </div>
      </section>
    </template>

    <!-- ═══ CATEGORY GROUPS (always shown, even during search) ═══ -->
    <template v-if="groupedFilteredLinks.length > 0">
      <section
        v-for="group in groupedFilteredLinks"
        :key="group.id"
        :id="`category-${group.id}`"
        class="space-y-4 scroll-mt-6"
      >
        <!-- Category header -->
        <div class="cat-head">
          <span class="cat-glyph">
            <IconRenderer
              :icon="group.icon"
              :size="15"
              :stroke-width="1.6"
              class="shrink-0"
              style="color: var(--accent)"
            />
          </span>
          <h2 class="cat-name">
            {{ group.label }}
          </h2>
          <span
            v-if="group.is_public && group.user_id && group.review_status === 'approved'"
            class="text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0"
            :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }"
          >{{ Number(group.is_public) === 2 ? '登录可见' : '公开' }}</span>
          <span
            v-if="group.user_id && isCategoryOwner(group) && group.review_status && group.review_status !== 'approved'"
            class="text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0"
            :style="{
              backgroundColor: group.review_status === 'pending' ? 'rgba(245,158,11,0.12)' : 'rgba(239,68,68,0.12)',
              color: group.review_status === 'pending' ? '#F59E0B' : '#EF4444',
            }"
          >{{ group.review_status === 'pending' ? '审核中' : group.review_status === 'rejected' ? '已打回' : '已封禁' }}</span>
          <span class="cat-rule" aria-hidden="true"></span>
          <span class="cat-count">
            {{ group.links.length }}
          </span>

          <!-- Edit mode: category edit/delete buttons -->
          <template v-if="editMode && canUserCustomize && isCategoryOwner(group)">
            <button
              @click="openEditCategory(group)"
              class="p-1 rounded hover:opacity-70 transition-opacity"
              :style="{ color: 'var(--text-muted)' }"
              :title="`编辑分类 ${group.label}`"
            >
              <Pencil :size="12" :stroke-width="1.5" />
            </button>
            <button
              @click="handleDeleteCategory(group)"
              class="p-1 rounded hover:opacity-70 transition-opacity"
              style="color: #EF4444"
              :title="`删除分类 ${group.label}`"
            >
              <Trash2 :size="12" :stroke-width="1.5" />
            </button>
          </template>

          <!-- Edit mode: add link to this category -->
          <button
            v-if="editMode && canUserCustomize"
            @click="addLinkCategory = group; openNewLink()"
            class="flex items-center gap-0.5 px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer hover:opacity-75 transition-opacity"
            :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-muted)' }"
          >
            <Plus :size="10" :stroke-width="2" />
            链接
          </button>
        </div>

        <!-- Links split into public/private sub-groups -->
        <template v-for="section in [
          { key: 'public', label: '公共', icon: Globe, links: group.links.filter(l => l.is_public) },
          { key: 'private', label: '私人', icon: Lock, links: group.links.filter(l => !l.is_public) },
        ]" :key="section.key">
          <!-- Private section only shown to logged-in users -->
          <template v-if="section.links.length > 0 && (section.key === 'public' || auth?.isLoggedIn?.value)">
            <!-- Sub-header for public/private -->
            <div
              v-if="group.links.some(l => l.is_public) && group.links.some(l => !l.is_public)"
              class="flex items-center gap-1.5 pt-2"
            >
              <component
                :is="section.icon"
                :size="10"
                :stroke-width="1.5"
                :color="'var(--text-muted)'"
              />
              <span
                class="text-[10px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                {{ section.label }}
              </span>
              <span
                class="text-[9px] font-mono px-1 rounded"
                :style="{
                  backgroundColor: 'var(--bg-badge)',
                  color: 'var(--text-muted)',
                }"
              >
                {{ section.links.length }}
              </span>
            </div>

            <!-- Section grid -->
            <div
              :class="['grid', gridColClass, 'gap-2 sm:gap-4 lg:gap-5']"
            >
              <div
                v-for="(link, index) in section.links"
                :key="link.id"
                class="animate-fade-in"
                :style="{ animationDelay: Math.min(index, 8) * 28 + 'ms' }"
              >
                <NavCard
                  :link="link"
                  :edit-mode="editMode"
                  :is-owner="isLinkOwner(link)"
                  @edit="openEditLink"
                  @delete="handleDeleteLink"
                />
              </div>
            </div>
          </template>
        </template>
      </section>
    </template>

    <!-- Empty state -->
    <div
      v-if="isEmpty"
      class="flex flex-col items-center justify-center py-16 gap-4 animate-scale-in"
    >
      <div
        class="p-4 rounded-full"
        :style="{ backgroundColor: 'var(--bg-badge)' }"
      >
        <Search :size="28" :stroke-width="1.5" :color="'var(--text-muted)'" />
      </div>
      <div class="text-center space-y-1">
        <p class="text-sm font-semibold" :style="{ color: 'var(--text-secondary)' }">
          未找到 "{{ query }}" 的相关结果
        </p>
        <p class="text-xs" :style="{ color: 'var(--text-muted)' }">
          试试其他关键词，如 "AI", "文档", "构建" 或 "数据库"
        </p>
      </div>
    </div>

    <!-- Fallback: empty data (only show after data has been loaded) -->
    <div
      v-if="groupedFilteredLinks.length === 0 && !isEmpty"
      class="flex flex-col items-center justify-center py-16 gap-4 animate-scale-in"
    >
      <div
        class="p-4 rounded-full"
        :style="{ backgroundColor: 'var(--bg-badge)' }"
      >
        <Search :size="28" :stroke-width="1.5" :color="'var(--text-muted)'" />
      </div>
      <p class="text-sm font-semibold" :style="{ color: 'var(--text-secondary)' }">
        暂无导航链接
      </p>
    </div>
  </div>

  <!-- Category form modal -->
  <CategoryFormModal
    v-if="showCategoryForm"
    :category="editingCategory"
    :categories="categories"
    @close="showCategoryForm = false"
    @saved="handleCategorySaved"
  />

  <!-- Link form modal -->
  <LinkFormModal
    v-if="showLinkForm"
    :link="editingLink"
    :links="navLinks"
    :categories="categories"
    :defaultCategoryId="addLinkCategory?.id || ''"
    @close="showLinkForm = false"
    @saved="handleLinkSaved"
  />
</template>

<style scoped>
.cat-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.cat-glyph {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border-radius: calc(var(--radius-sm) - 1px);
  background-color: var(--bg-badge);
  border: 1px solid var(--border-card);
}

.cat-name {
  min-width: 0;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.04em;
  line-height: 1.3;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cat-rule {
  flex: 1;
  min-width: 12px;
  height: 1px;
  background: linear-gradient(90deg, var(--border-color), transparent 88%);
}

.cat-count {
  flex-shrink: 0;
  padding: 2px 7px;
  border-radius: 9999px;
  background-color: var(--bg-badge);
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
}

@media (max-width: 639px) {
  .cat-rule {
    display: none;
  }

  .cat-count {
    margin-left: auto;
  }
}
</style>
