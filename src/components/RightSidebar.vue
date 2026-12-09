<script setup>
import { inject, ref, computed, onMounted, onUnmounted } from 'vue'
import {
  X, Settings, User, Palette, LogIn, LogOut, UserPlus,
  Search, Check, EyeOff, Eye,
  MousePointerClick, Clock, LayoutGrid,
  Monitor, Sun, Moon, Smartphone,
} from '@lucide/vue'
import CustomSelect from './CustomSelect.vue'
import { useSidebar } from '../composables/useSidebar'
import { useNavData } from '../composables/useNavData'
import { useGridColumns } from '../composables/useGridColumns'

const { showRightSidebar, closeRight } = useSidebar()
const auth = inject('auth')
const isLoggedIn = computed(() => auth.isLoggedIn.value)
const siteSettings = inject('siteSettings', null)
const registrationEnabled = computed(() => siteSettings?.registrationEnabled?.value !== false)
const userCustomizationEnabled = computed(() => siteSettings?.userCustomizationEnabled?.value !== false)
const {
  currentTheme, themes, themeMode, setThemeMode,
  lightTheme, darkTheme, setLightTheme, setDarkTheme,
} = inject('theme')
const { searchEngine, searchEngines, setSearchEngine } = inject('search')
const { customizationEnabled, fetchNavData } = useNavData()
const { gridColsMobile, gridColsDesktop, setGridColsMobile, setGridColsDesktop } = useGridColumns()

const searchEnabled = computed(() => siteSettings?.searchEnabled?.value !== false)

const lightThemes = computed(() => themes.filter(t => t.mode === 'light'))
const darkThemes = computed(() => themes.filter(t => t.mode === 'dark'))
const modeOptions = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
]
const searchEngineOptions = computed(() => searchEngines.map(e => ({ value: e.id, label: e.label })))

const savingPrefs = ref(false)

// Can user customize? Per-user override > global setting
const canUserCustomize = computed(() => {
  const override = auth.canCustomize?.value
  if (override === 1) return true
  if (override === 0) return false
  return customizationEnabled.value
})

// Can user toggle hide-default-nav in preferences?
// Gated by the global site switch AND the admin-granted hide_nav_permission.
// The toggle STATE is hideDefaultNav (effective preference).
const userHideDefaultNavEnabled = computed(() => siteSettings?.userHideDefaultNavEnabled?.value !== false)
const canToggleHideDefault = computed(() => {
  return auth.hideNavPermission.value === true && userHideDefaultNavEnabled.value
})

// Escape key to close
function onKeydown(e) {
  if (e.key === 'Escape' && showRightSidebar.value) {
    closeRight()
  }
}

async function toggleHideDefault() {
  savingPrefs.value = true
  try {
    const newVal = !auth.hideDefaultNav.value
    await auth.updatePreferences({ hide_default_nav: newVal })
    await fetchNavData()
  } catch (err) {
    console.error('[RightSidebar] Failed to save preference:', err)
  } finally {
    savingPrefs.value = false
  }
}

const hoverDelayOptions = [
  { value: 200, label: '200ms — 即时' },
  { value: 500, label: '500ms — 默认' },
  { value: 1000, label: '1000ms — 稍慢' },
  { value: 1500, label: '1500ms — 延迟' },
]

async function toggleHoverEnabled() {
  try {
    const newVal = !auth.hoverEnabled.value
    await auth.updatePreferences({ hover_enabled: newVal })
  } catch (err) {
    console.error('[RightSidebar] Failed to save hover preference:', err)
  }
}

async function setHoverDelay(delay) {
  try {
    await auth.updatePreferences({ hover_delay: delay })
  } catch (err) {
    console.error('[RightSidebar] Failed to save hover delay:', err)
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
})

function handleLoginClick(tab) {
  const targetTab = (typeof tab === 'string') ? tab : 'login'
  closeRight()
  setTimeout(() => auth.openLogin(targetTab), 150)
}
</script>

<template>
  <Teleport to="body">
    <!-- Backdrop -->
    <Transition name="sb-backdrop">
      <div
        v-if="showRightSidebar"
        class="fixed inset-0 z-30"
        style="background-color: rgba(0,0,0,0.45); backdrop-filter: blur(4px);"
        @click="closeRight"
        aria-hidden="true"
      ></div>
    </Transition>

    <!-- Panel -->
    <Transition name="sb-panel">
      <aside
        v-if="showRightSidebar"
        class="fixed right-0 top-0 bottom-0 z-40 w-[360px] max-w-[88vw] flex flex-col border-l shadow-2xl"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
          backdropFilter: 'blur(var(--card-blur, 0px)) saturate(var(--card-saturate, 1))',
          WebkitBackdropFilter: 'blur(var(--card-blur, 0px)) saturate(var(--card-saturate, 1))',
        }"
        role="complementary"
        aria-label="用户设置"
      >
        <!-- Header -->
        <div
          class="flex items-center justify-between px-6 py-4 border-b shrink-0"
          :style="{ borderColor: 'var(--border-card)' }"
        >
          <div class="flex items-center gap-2.5">
            <Settings :size="16" :stroke-width="1.5" :color="'var(--accent)'" />
            <h3
              class="text-xs font-black tracking-widest uppercase"
              :style="{ color: 'var(--text-primary)' }"
            >
              设置
            </h3>
          </div>
          <button
            @click="closeRight"
            aria-label="关闭设置"
            class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
            :style="{ color: 'var(--text-muted)' }"
          >
            <X :size="16" :stroke-width="2" />
          </button>
        </div>

        <!-- Content -->
        <div class="flex-1 overflow-y-auto py-5 px-6 space-y-8">
          <!-- ═══ Account Section ═══ -->
          <section class="space-y-3.5">
            <div class="flex items-center gap-2">
              <User :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
              <h4
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                账户
              </h4>
            </div>

            <!-- Logged in -->
            <div
              v-if="isLoggedIn"
              class="p-4 rounded-[var(--radius-md)] border space-y-3.5"
              :style="{
                backgroundColor: 'var(--bg-secondary)',
                borderColor: 'var(--border-card)',
              }"
            >
              <div class="flex items-center gap-3">
                <div
                  class="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                  :style="{ backgroundColor: 'var(--accent-soft)' }"
                >
                  <User :size="18" :stroke-width="1.5" :color="'var(--accent)'" />
                </div>
                <div class="min-w-0">
                  <p class="text-sm font-bold truncate" :style="{ color: 'var(--text-primary)' }">
                    {{ auth.currentUser.value }}
                  </p>
                  <p class="text-[10px] uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
                    已登录
                  </p>
                </div>
              </div>
              <button
                @click="auth.logout"
                class="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold uppercase tracking-wider rounded-[var(--radius-md)] border cursor-pointer transition-all duration-200 select-none"
                :style="{
                  backgroundColor: 'transparent',
                  color: 'var(--text-muted)',
                  borderColor: 'var(--border-card)',
                }"
                @mouseenter="(e) => {
                  e.target.style.backgroundColor = 'rgba(239,68,68,0.08)';
                  e.target.style.color = '#EF4444';
                  e.target.style.borderColor = 'rgba(239,68,68,0.25)';
                }"
                @mouseleave="(e) => {
                  e.target.style.backgroundColor = 'transparent';
                  e.target.style.color = 'var(--text-muted)';
                  e.target.style.borderColor = 'var(--border-card)';
                }"
              >
                <LogOut :size="13" :stroke-width="2" />
                退出登录
              </button>
            </div>

            <!-- Logged out -->
            <div
              v-else
              class="p-4 rounded-[var(--radius-md)] border space-y-3.5"
              :style="{
                backgroundColor: 'var(--bg-secondary)',
                borderColor: 'var(--border-card)',
              }"
            >
              <p class="text-xs leading-relaxed" :style="{ color: 'var(--text-muted)' }">
                登录以同步偏好设置，或注册新账户。
              </p>
              <div class="flex gap-2.5">
                <button
                  @click="handleLoginClick"
                  class="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold uppercase tracking-wider rounded-[var(--radius-md)] cursor-pointer transition-all duration-200 select-none"
                  :style="{
                    background: 'var(--btn-primary-bg)',
                    color: 'var(--btn-primary-text)',
                  }"
                  @mouseenter="(e) => { e.target.style.background = 'var(--btn-primary-hover)'; }"
                  @mouseleave="(e) => { e.target.style.background = 'var(--btn-primary-bg)'; }"
                >
                  <LogIn :size="13" :stroke-width="2" />
                  登录
                </button>
                <button
                  v-if="registrationEnabled"
                  @click="handleLoginClick('register')"
                  class="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold uppercase tracking-wider rounded-[var(--radius-md)] border cursor-pointer transition-all duration-200 select-none"
                  :style="{
                    backgroundColor: 'transparent',
                    color: 'var(--text-secondary)',
                    borderColor: 'var(--border-card)',
                  }"
                  @mouseenter="(e) => {
                    e.target.style.backgroundColor = 'var(--btn-secondary-bg)';
                    e.target.style.color = 'var(--text-primary)';
                  }"
                  @mouseleave="(e) => {
                    e.target.style.backgroundColor = 'transparent';
                    e.target.style.color = 'var(--text-secondary)';
                  }"
                >
                  <UserPlus :size="13" :stroke-width="2" />
                  注册
                </button>
              </div>
            </div>
          </section>

          <!-- ═══ Display Section (logged-in users with customization or hide_default_nav) ═══ -->
          <section v-if="isLoggedIn && canToggleHideDefault" class="space-y-3.5">
            <div class="flex items-center gap-2">
              <Eye :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
              <h4
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                显示
              </h4>
            </div>

            <div
              class="p-4 rounded-[var(--radius-md)] border space-y-3.5"
              :style="{
                backgroundColor: 'var(--bg-secondary)',
                borderColor: 'var(--border-card)',
              }"
            >
              <p class="text-xs leading-relaxed" :style="{ color: 'var(--text-muted)' }">
                隐藏默认导航后，仅显示你自己创建的链接和分类。
              </p>

              <button
                @click="toggleHideDefault"
                :disabled="savingPrefs"
                class="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold rounded-[var(--radius-md)] transition-all duration-200 cursor-pointer select-none border text-left"
                :style="{
                  backgroundColor: auth.hideDefaultNav.value ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                  color: auth.hideDefaultNav.value ? 'var(--accent)' : 'var(--text-secondary)',
                  borderColor: auth.hideDefaultNav.value ? 'var(--accent)' : 'var(--border-card)',
                }"
                @mouseenter="(e) => {
                  if (!auth.hideDefaultNav.value) {
                    e.currentTarget.style.backgroundColor = 'var(--bg-card-hover)';
                    e.currentTarget.style.color = 'var(--text-primary)';
                  }
                }"
                @mouseleave="(e) => {
                  if (!auth.hideDefaultNav.value) {
                    e.currentTarget.style.backgroundColor = 'var(--bg-secondary)';
                    e.currentTarget.style.color = 'var(--text-secondary)';
                  }
                }"
              >
                <component :is="auth.hideDefaultNav.value ? EyeOff : Eye" :size="18" :stroke-width="1.5" class="shrink-0" />
                <span class="truncate">{{ savingPrefs ? '保存中…' : (auth.hideDefaultNav.value ? '仅显示我的导航' : '显示全部导航') }}</span>
              </button>
            </div>
          </section>

          <!-- ═══ Hover Tooltip Section (always visible when logged in) ═══ -->
          <section v-if="isLoggedIn" class="space-y-3.5">
            <div class="flex items-center gap-2">
              <MousePointerClick :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
              <h4
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                悬停提示
              </h4>
            </div>

            <div
              class="p-4 rounded-[var(--radius-md)] border space-y-3.5"
              :style="{
                backgroundColor: 'var(--bg-secondary)',
                borderColor: 'var(--border-card)',
              }"
            >
              <p class="text-xs leading-relaxed" :style="{ color: 'var(--text-muted)' }">
                鼠标悬停在链接上时显示详细信息（描述、创建者、标签等）。
              </p>

              <!-- Enable/disable toggle -->
              <button
                @click="toggleHoverEnabled"
                class="w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold rounded-[var(--radius-md)] transition-all duration-200 cursor-pointer select-none border text-left"
                :style="{
                  backgroundColor: auth.hoverEnabled.value ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                  color: auth.hoverEnabled.value ? 'var(--accent)' : 'var(--text-secondary)',
                  borderColor: auth.hoverEnabled.value ? 'var(--accent)' : 'var(--border-card)',
                }"
                @mouseenter="(e) => {
                  if (!auth.hoverEnabled.value) {
                    e.currentTarget.style.backgroundColor = 'var(--bg-card-hover)';
                    e.currentTarget.style.color = 'var(--text-primary)';
                  }
                }"
                @mouseleave="(e) => {
                  if (!auth.hoverEnabled.value) {
                    e.currentTarget.style.backgroundColor = 'var(--bg-secondary)';
                    e.currentTarget.style.color = 'var(--text-secondary)';
                  }
                }"
              >
                <component :is="auth.hoverEnabled.value ? MousePointerClick : EyeOff" :size="18" :stroke-width="1.5" class="shrink-0" />
                <span class="truncate">{{ auth.hoverEnabled.value ? '悬停提示：开启' : '悬停提示：关闭' }}</span>
              </button>

              <!-- Delay selector -->
              <div class="space-y-1.5">
                <div class="flex items-center gap-1.5">
                  <Clock :size="11" :stroke-width="1.5" :color="'var(--text-muted)'" />
                  <span class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
                    显示延迟
                  </span>
                </div>
                <div class="space-y-1">
                  <button
                    v-for="opt in hoverDelayOptions"
                    :key="opt.value"
                    @click="setHoverDelay(opt.value)"
                    class="w-full flex items-center gap-2 px-3 py-1.5 text-xs rounded-md transition-all duration-150 cursor-pointer select-none border text-left"
                    :style="{
                      backgroundColor: auth.hoverDelay.value === opt.value ? 'var(--accent-soft)' : 'transparent',
                      color: auth.hoverDelay.value === opt.value ? 'var(--accent)' : 'var(--text-muted)',
                      borderColor: auth.hoverDelay.value === opt.value ? 'var(--accent)' : 'transparent',
                    }"
                    @mouseenter="(e) => {
                      if (auth.hoverDelay.value !== opt.value) {
                        e.currentTarget.style.backgroundColor = 'var(--bg-card-hover)';
                      }
                    }"
                    @mouseleave="(e) => {
                      if (auth.hoverDelay.value !== opt.value) {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }
                    }"
                  >
                    <span class="truncate">{{ opt.label }}</span>
                    <Check
                      v-if="auth.hoverDelay.value === opt.value"
                      :size="12"
                      :stroke-width="2.5"
                      :color="'var(--accent)'"
                      class="shrink-0 ml-auto"
                    />
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- ═══ Grid Columns Section ═══ -->
          <section class="space-y-3.5">
            <div class="flex items-center gap-2">
              <LayoutGrid :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
              <h4
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                每行链接数
              </h4>
            </div>

            <!-- Mobile -->
            <div class="space-y-1.5">
              <span class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
                <Smartphone :size="11" :stroke-width="1.5" />
                移动端
              </span>
              <div class="flex gap-1.5">
                <button
                  v-for="opt in [
                    { value: 0, label: '自动' },
                    { value: 1, label: '1' },
                    { value: 2, label: '2' },
                  ]"
                  :key="'m'+opt.value"
                  @click="setGridColsMobile(opt.value)"
                  class="flex-1 px-2 py-1.5 text-xs font-bold rounded-lg border cursor-pointer transition-all duration-200 select-none text-center"
                  :style="{
                    backgroundColor: gridColsMobile === opt.value ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                    color: gridColsMobile === opt.value ? 'var(--accent)' : 'var(--text-muted)',
                    borderColor: gridColsMobile === opt.value ? 'var(--accent)' : 'var(--border-card)',
                  }"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <!-- Desktop -->
            <div class="space-y-1.5">
              <span class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">
                <Monitor :size="11" :stroke-width="1.5" />
                桌面端
              </span>
              <div class="flex gap-1.5">
                <button
                  v-for="opt in [
                    { value: 0, label: '自动' },
                    { value: 2, label: '2' },
                    { value: 3, label: '3' },
                    { value: 4, label: '4' },
                    { value: 5, label: '5' },
                    { value: 6, label: '6' },
                  ]"
                  :key="'d'+opt.value"
                  @click="setGridColsDesktop(opt.value)"
                  class="flex-1 px-2 py-1.5 text-xs font-bold rounded-lg border cursor-pointer transition-all duration-200 select-none text-center"
                  :style="{
                    backgroundColor: gridColsDesktop === opt.value ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                    color: gridColsDesktop === opt.value ? 'var(--accent)' : 'var(--text-muted)',
                    borderColor: gridColsDesktop === opt.value ? 'var(--accent)' : 'var(--border-card)',
                  }"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <p class="text-[10px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
              默认：移动端2列 · 桌面端自动
            </p>
          </section>

          <!-- ═══ Theme Section ═══ -->
          <section class="space-y-3.5">
            <div class="flex items-center gap-2">
              <Palette :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
              <h4
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                主题
              </h4>
            </div>

            <!-- Theme mode: follow system / light / dark -->
            <div
              class="grid grid-cols-3 gap-1 p-1 rounded-xl"
              :style="{ backgroundColor: 'var(--bg-badge)' }"
              role="radiogroup"
              aria-label="主题模式"
            >
              <button
                v-for="m in modeOptions"
                :key="m.value"
                @click="setThemeMode(m.value)"
                class="flex items-center justify-center gap-1.5 px-2 py-2 text-[11px] font-bold rounded-lg cursor-pointer select-none transition-all duration-200"
                :style="themeMode === m.value
                  ? { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', boxShadow: 'var(--shadow-card)' }
                  : { color: 'var(--text-muted)' }"
                :aria-pressed="themeMode === m.value"
              >
                <component :is="m.icon" :size="12" :stroke-width="1.8" />
                {{ m.label }}
              </button>
            </div>

            <!-- Light theme preference -->
            <div class="space-y-2">
              <p class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">浅色主题</p>
              <div class="grid grid-cols-2 gap-2">
                <button
                  v-for="t in lightThemes"
                  :key="t.id"
                  @click="setLightTheme(t.id)"
                  class="relative flex flex-col gap-1.5 p-2.5 rounded-xl border text-left cursor-pointer transition-all duration-200"
                  :style="{
                    backgroundColor: lightTheme === t.id ? 'var(--accent-soft)' : 'var(--bg-input)',
                    borderColor: lightTheme === t.id ? 'var(--accent)' : 'var(--border-card)',
                  }"
                  :aria-pressed="lightTheme === t.id"
                >
                  <div class="flex items-center gap-1">
                    <span
                      v-for="(c, i) in [t.preview.bg, t.preview.card, t.preview.accent]"
                      :key="i"
                      class="w-2.5 h-2.5 rounded-full border"
                      :style="{ backgroundColor: c, borderColor: 'var(--border-card)' }"
                    ></span>
                  </div>
                  <span
                    class="text-[11px] font-bold leading-tight"
                    :style="{ color: lightTheme === t.id ? 'var(--accent)' : 'var(--text-primary)' }"
                  >{{ t.label }}</span>
                  <span
                    v-if="currentTheme === t.id"
                    class="absolute top-2 right-2 w-1.5 h-1.5 rounded-full"
                    :style="{ backgroundColor: 'var(--accent)' }"
                    title="使用中"
                  ></span>
                </button>
              </div>
            </div>

            <!-- Dark theme preference -->
            <div class="space-y-2">
              <p class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">深色主题</p>
              <div class="grid grid-cols-2 gap-2">
                <button
                  v-for="t in darkThemes"
                  :key="t.id"
                  @click="setDarkTheme(t.id)"
                  class="relative flex flex-col gap-1.5 p-2.5 rounded-xl border text-left cursor-pointer transition-all duration-200"
                  :style="{
                    backgroundColor: darkTheme === t.id ? 'var(--accent-soft)' : 'var(--bg-input)',
                    borderColor: darkTheme === t.id ? 'var(--accent)' : 'var(--border-card)',
                  }"
                  :aria-pressed="darkTheme === t.id"
                >
                  <div class="flex items-center gap-1">
                    <span
                      v-for="(c, i) in [t.preview.bg, t.preview.card, t.preview.accent]"
                      :key="i"
                      class="w-2.5 h-2.5 rounded-full border"
                      :style="{ backgroundColor: c, borderColor: 'var(--border-card)' }"
                    ></span>
                  </div>
                  <span
                    class="text-[11px] font-bold leading-tight"
                    :style="{ color: darkTheme === t.id ? 'var(--accent)' : 'var(--text-primary)' }"
                  >{{ t.label }}</span>
                  <span
                    v-if="currentTheme === t.id"
                    class="absolute top-2 right-2 w-1.5 h-1.5 rounded-full"
                    :style="{ backgroundColor: 'var(--accent)' }"
                    title="使用中"
                  ></span>
                </button>
              </div>
            </div>
          </section>

          <!-- ═══ Search Engine Section ═══ -->
          <section v-if="searchEnabled" class="space-y-3.5">
            <div class="flex items-center gap-2">
              <Search :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
              <h4
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                默认搜索引擎
              </h4>
            </div>

            <p class="text-[11px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
              在搜索框中按 <strong style="color: var(--text-primary)">Enter</strong> 将使用所选引擎搜索
            </p>

            <!-- Search engine dropdown -->
            <CustomSelect
              :model-value="searchEngine"
              :options="searchEngineOptions"
              placeholder="选择搜索引擎"
              @change="setSearchEngine"
            />
          </section>
        </div>

        <!-- Footer -->
        <div
          class="px-6 py-3 border-t shrink-0"
          :style="{ borderColor: 'var(--border-card)' }"
        >
          <p class="text-[10px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
            设置自动保存 · Esc 关闭
          </p>
        </div>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* ── Backdrop fade ── */
.sb-backdrop-enter-active,
.sb-backdrop-leave-active {
  transition: opacity 0.3s ease;
}
.sb-backdrop-enter-from,
.sb-backdrop-leave-to {
  opacity: 0;
}

/* ── Panel slide ── */
.sb-panel-enter-active {
  transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.sb-panel-leave-active {
  transition: transform 0.22s ease-in;
}
.sb-panel-enter-from {
  transform: translateX(100%);
}
.sb-panel-leave-to {
  transform: translateX(100%);
}
</style>
