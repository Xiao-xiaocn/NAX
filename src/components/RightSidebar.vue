<script setup>
import { inject, ref, computed, onMounted, onUnmounted } from 'vue'
import {
  X, Settings, User, Palette, LogIn, LogOut, UserPlus,
  Search, Check, Eye,
  MousePointerClick, Clock, LayoutGrid,
  Monitor, Sun, Moon, Smartphone, ShieldCheck,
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
const {
  currentTheme, themes, themeMode, setThemeMode,
  lightTheme, darkTheme, setLightTheme, setDarkTheme,
} = inject('theme')
const { searchEngine, searchEngines, setSearchEngine } = inject('search')
const { fetchNavData } = useNavData()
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

// Mini-preview tiles follow each theme's corner roundness
function tileRadius(t) {
  const r = Number(t?.preview?.radius ?? 8)
  return `${Math.max(0, Math.round(r / 3))}px`
}

// Avatar initial
const avatarLetter = computed(() => {
  const name = (auth.currentUser.value || '').trim()
  return name ? name.charAt(0).toUpperCase() : '?'
})

const savingPrefs = ref(false)

// Can user toggle hide-default-nav in preferences?
// Gated by the global site switch AND the admin-granted hide_nav_permission.
// The toggle STATE is hideDefaultNav (effective preference).
const userHideDefaultNavEnabled = computed(() => siteSettings?.userHideDefaultNavEnabled?.value !== false)
const canToggleHideDefault = computed(() => {
  return auth.hideNavPermission.value === true && userHideDefaultNavEnabled.value
})

// Escape key to close
function onKeydown(e) {
  const isEscape = e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27
  if (isEscape && showRightSidebar.value) {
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
  { value: 200, label: '200ms' },
  { value: 500, label: '500ms' },
  { value: 1000, label: '1s' },
  { value: 1500, label: '1.5s' },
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
  // Capture phase: still fires when an input inside the panel is focused
  document.addEventListener('keydown', onKeydown, true)
})

onUnmounted(() => {
  document.removeEventListener('keydown', onKeydown, true)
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
        class="fixed inset-0 z-30 sb-backdrop"
        @click="closeRight"
        aria-hidden="true"
      ></div>
    </Transition>

    <!-- Panel -->
    <Transition name="sb-panel">
      <aside
        v-if="showRightSidebar"
        class="settings-panel fixed right-0 top-0 bottom-0 z-40 flex flex-col w-[382px] max-w-[92vw]"
        role="complementary"
        aria-label="偏好设置"
      >
        <span class="panel-accent" aria-hidden="true"></span>

        <!-- Header -->
        <div class="panel-head">
          <div class="flex items-center gap-3 min-w-0">
            <span class="head-badge">
              <Settings :size="16" :stroke-width="1.7" />
            </span>
            <div class="min-w-0">
              <h3 class="panel-title">偏好设置</h3>
              <p class="panel-subtitle">个性化你的导航体验</p>
            </div>
          </div>
          <button
            @click="closeRight"
            aria-label="关闭设置"
            class="icon-btn"
          >
            <X :size="15" :stroke-width="2" />
          </button>
        </div>

        <!-- Content -->
        <div class="panel-body">
          <!-- ═══ Account Section ═══ -->
          <section class="p-section">
            <div class="section-title">
              <User :size="13" :stroke-width="1.7" />
              <span>账户</span>
              <i class="section-rule"></i>
            </div>

            <div class="s-card">
              <!-- Logged in -->
              <template v-if="isLoggedIn">
                <div class="flex items-center gap-3">
                  <span class="avatar">{{ avatarLetter }}</span>
                  <div class="min-w-0 flex-1">
                    <p class="account-name truncate">{{ auth.currentUser.value }}</p>
                    <p class="account-meta">
                      <span class="online-dot"></span>
                      已登录 · 偏好云端同步
                    </p>
                  </div>
                </div>
                <button
                  @click="auth.logout"
                  class="btn-ghost danger w-full"
                >
                  <LogOut :size="13" :stroke-width="2" />
                  退出登录
                </button>
              </template>

              <!-- Logged out -->
              <template v-else>
                <p class="s-hint">
                  登录后可同步主题、列数与悬停偏好，也可以注册一个全新的账户。
                </p>
                <div class="flex gap-2">
                  <button
                    @click="handleLoginClick"
                    class="btn-primary flex-1"
                  >
                    <LogIn :size="13" :stroke-width="2" />
                    登录
                  </button>
                  <button
                    v-if="registrationEnabled"
                    @click="handleLoginClick('register')"
                    class="btn-outline flex-1"
                  >
                    <UserPlus :size="13" :stroke-width="2" />
                    注册
                  </button>
                </div>
              </template>
            </div>
          </section>

          <!-- ═══ Display Section ═══ -->
          <section v-if="isLoggedIn && canToggleHideDefault" class="p-section">
            <div class="section-title">
              <Eye :size="13" :stroke-width="1.7" />
              <span>导航显示</span>
              <i class="section-rule"></i>
            </div>

            <div class="s-card">
              <button
                class="switch-row"
                role="switch"
                :aria-checked="auth.hideDefaultNav.value"
                :disabled="savingPrefs"
                @click="toggleHideDefault"
              >
                <span class="switch-copy">
                  <span class="switch-label">
                    {{ savingPrefs ? '保存中…' : (auth.hideDefaultNav.value ? '仅显示我的导航' : '显示全部导航') }}
                  </span>
                  <span class="switch-hint">
                    {{ auth.hideDefaultNav.value ? '已隐藏系统默认分类与链接' : '包含系统默认与个人收藏' }}
                  </span>
                </span>
                <span class="switch" :class="{ on: auth.hideDefaultNav.value }">
                  <span class="switch-thumb"></span>
                </span>
              </button>
            </div>
          </section>

          <!-- ═══ Hover Tooltip Section ═══ -->
          <section v-if="isLoggedIn" class="p-section">
            <div class="section-title">
              <MousePointerClick :size="13" :stroke-width="1.7" />
              <span>悬停提示</span>
              <i class="section-rule"></i>
            </div>

            <div class="s-card">
              <button
                class="switch-row"
                role="switch"
                :aria-checked="auth.hoverEnabled.value"
                @click="toggleHoverEnabled"
              >
                <span class="switch-copy">
                  <span class="switch-label">悬停详情卡片</span>
                  <span class="switch-hint">鼠标停留时显示描述、创建者与标签</span>
                </span>
                <span class="switch" :class="{ on: auth.hoverEnabled.value }">
                  <span class="switch-thumb"></span>
                </span>
              </button>

              <div class="s-divider"></div>

              <div class="space-y-2">
                <div class="flex items-center gap-1.5">
                  <Clock :size="11" :stroke-width="1.7" class="text-[var(--text-muted)]" />
                  <span class="field-label">触发延迟</span>
                  <span class="field-value">{{ auth.hoverDelay.value }}ms</span>
                </div>
                <div class="seg-grid seg-grid-4">
                  <button
                    v-for="opt in hoverDelayOptions"
                    :key="opt.value"
                    @click="setHoverDelay(opt.value)"
                    class="seg"
                    :class="{ active: auth.hoverDelay.value === opt.value }"
                  >
                    {{ opt.label }}
                  </button>
                </div>
                <p class="s-hint">数值越大，详情卡片出现得越从容。</p>
              </div>
            </div>
          </section>

          <!-- ═══ Grid Columns Section ═══ -->
          <section class="p-section">
            <div class="section-title">
              <LayoutGrid :size="13" :stroke-width="1.7" />
              <span>布局</span>
              <i class="section-rule"></i>
            </div>

            <div class="s-card space-y-4">
              <!-- Mobile -->
              <div class="space-y-2">
                <span class="field-label flex items-center gap-1.5">
                  <Smartphone :size="11" :stroke-width="1.7" />
                  移动端每行链接数
                </span>
                <div class="seg-grid seg-grid-3">
                  <button
                    v-for="opt in [
                      { value: 0, label: '自动' },
                      { value: 1, label: '1 列' },
                      { value: 2, label: '2 列' },
                    ]"
                    :key="'m'+opt.value"
                    @click="setGridColsMobile(opt.value)"
                    class="seg"
                    :class="{ active: gridColsMobile === opt.value }"
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>

              <!-- Desktop -->
              <div class="space-y-2">
                <span class="field-label flex items-center gap-1.5">
                  <Monitor :size="11" :stroke-width="1.7" />
                  桌面端每行链接数
                </span>
                <div class="seg-grid seg-grid-6">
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
                    class="seg"
                    :class="{ active: gridColsDesktop === opt.value }"
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>

              <p class="s-hint">默认：移动端 2 列 · 桌面端自动</p>
            </div>
          </section>

          <!-- ═══ Theme Section ═══ -->
          <section class="p-section">
            <div class="section-title">
              <Palette :size="13" :stroke-width="1.7" />
              <span>主题</span>
              <i class="section-rule"></i>
            </div>

            <div class="s-card space-y-4">
              <!-- Theme mode: follow system / light / dark -->
              <div class="seg-grid seg-grid-3" role="radiogroup" aria-label="主题模式">
                <button
                  v-for="m in modeOptions"
                  :key="m.value"
                  @click="setThemeMode(m.value)"
                  class="seg seg-with-icon"
                  :class="{ active: themeMode === m.value }"
                  role="radio"
                  :aria-checked="themeMode === m.value"
                >
                  <component :is="m.icon" :size="12" :stroke-width="1.8" />
                  {{ m.label }}
                </button>
              </div>

              <!-- Light themes -->
              <div class="space-y-2">
                <p class="theme-group-label">浅色主题</p>
                <div class="theme-grid">
                  <button
                    v-for="t in lightThemes"
                    :key="t.id"
                    @click="setLightTheme(t.id)"
                    class="theme-card"
                    :class="{ active: currentTheme === t.id, 'is-dark': t.mode === 'dark' }"
                    :aria-pressed="currentTheme === t.id"
                  >
                    <span
                      class="theme-thumb"
                      :style="{
                        backgroundColor: t.preview.bg,
                        backgroundImage: `radial-gradient(120% 120% at 0% 0%, ${t.preview.accent}26 0%, transparent 62%)`,
                        borderRadius: (t.preview.radius ?? 8) + 'px',
                      }"
                    >
                      <span class="tt-side" :style="{ backgroundColor: t.preview.card, borderRadius: tileRadius(t) }"></span>
                      <span class="tt-grid">
                        <span
                          v-for="n in 4"
                          :key="n"
                          class="tt-tile"
                          :style="{ backgroundColor: t.preview.card, borderRadius: tileRadius(t) }"
                        ></span>
                      </span>
                      <span class="tt-accent" :style="{ backgroundColor: t.preview.accent }"></span>
                    </span>
                    <span class="theme-meta">
                      <span class="theme-name" :style="{ fontFamily: t.preview.font }">{{ t.label }}</span>
                      <span v-if="currentTheme === t.id" class="theme-check">
                        <Check :size="9" :stroke-width="3" />
                      </span>
                    </span>
                  </button>
                </div>
              </div>

              <!-- Dark themes -->
              <div class="space-y-2">
                <p class="theme-group-label">深色主题</p>
                <div class="theme-grid">
                  <button
                    v-for="t in darkThemes"
                    :key="t.id"
                    @click="setDarkTheme(t.id)"
                    class="theme-card"
                    :class="{ active: currentTheme === t.id, 'is-dark': t.mode === 'dark' }"
                    :aria-pressed="currentTheme === t.id"
                  >
                    <span
                      class="theme-thumb"
                      :style="{
                        backgroundColor: t.preview.bg,
                        backgroundImage: `radial-gradient(120% 120% at 0% 0%, ${t.preview.accent}26 0%, transparent 62%)`,
                        borderRadius: (t.preview.radius ?? 8) + 'px',
                      }"
                    >
                      <span class="tt-side" :style="{ backgroundColor: t.preview.card, borderRadius: tileRadius(t) }"></span>
                      <span class="tt-grid">
                        <span
                          v-for="n in 4"
                          :key="n"
                          class="tt-tile"
                          :style="{ backgroundColor: t.preview.card, borderRadius: tileRadius(t) }"
                        ></span>
                      </span>
                      <span class="tt-accent" :style="{ backgroundColor: t.preview.accent }"></span>
                    </span>
                    <span class="theme-meta">
                      <span class="theme-name" :style="{ fontFamily: t.preview.font }">{{ t.label }}</span>
                      <span v-if="currentTheme === t.id" class="theme-check">
                        <Check :size="9" :stroke-width="3" />
                      </span>
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- ═══ Search Engine Section ═══ -->
          <section v-if="searchEnabled" class="p-section">
            <div class="section-title">
              <Search :size="13" :stroke-width="1.7" />
              <span>搜索</span>
              <i class="section-rule"></i>
            </div>

            <div class="s-card space-y-3">
              <p class="s-hint">
                在搜索框中按 <strong class="text-[var(--text-secondary)]">Enter</strong> 将使用所选引擎搜索。
              </p>
              <CustomSelect
                :model-value="searchEngine"
                :options="searchEngineOptions"
                placeholder="选择搜索引擎"
                @change="setSearchEngine"
              />
            </div>
          </section>
        </div>

        <!-- Footer -->
        <div class="panel-foot">
          <span class="flex items-center gap-1.5">
            <ShieldCheck :size="12" :stroke-width="1.7" />
            设置自动保存
          </span>
          <span class="foot-kbd">Esc 关闭</span>
        </div>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* ── Backdrop ── */
.sb-backdrop {
  background-color: rgba(0, 0, 0, 0.42);
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
}

/* ── Panel shell ── */
.settings-panel {
  background-color: var(--bg-card);
  border-left: 1px solid var(--border-card);
  box-shadow: -24px 0 64px rgba(0, 0, 0, 0.20);
  backdrop-filter: blur(calc(var(--card-blur, 0px) + 14px)) saturate(var(--card-saturate, 1));
  -webkit-backdrop-filter: blur(calc(var(--card-blur, 0px) + 14px)) saturate(var(--card-saturate, 1));
  overflow: hidden;
}

@media (min-width: 640px) {
  .settings-panel {
    top: 12px;
    right: 12px;
    bottom: 12px;
    border: 1px solid var(--border-card);
    border-radius: var(--radius-xl);
    box-shadow: 0 28px 80px rgba(0, 0, 0, 0.28), 0 2px 10px rgba(0, 0, 0, 0.10);
  }
}

.panel-accent {
  position: absolute;
  top: 0;
  left: 28px;
  right: 28px;
  height: 1px;
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  opacity: 0.55;
  pointer-events: none;
}

/* ── Header ── */
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
  padding: 18px 20px 16px;
  border-bottom: 1px solid var(--border-card);
  background-color: var(--bg-overlay);
  backdrop-filter: blur(16px) saturate(var(--card-saturate, 1));
  -webkit-backdrop-filter: blur(16px) saturate(var(--card-saturate, 1));
}

.head-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  border-radius: calc(var(--radius-md) - 1px);
  color: var(--accent);
  background-color: var(--accent-soft);
  border: 1px solid var(--border-card);
}

.panel-title {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.01em;
  line-height: 1.35;
  color: var(--text-primary);
}

.panel-subtitle {
  margin-top: 1px;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 7px;
  flex-shrink: 0;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: color 0.18s ease, background-color 0.18s ease, border-color 0.18s ease;
}

.icon-btn:hover {
  color: var(--text-primary);
  background-color: var(--bg-badge);
  border-color: var(--border-card);
}

/* ── Body ── */
.panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.p-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  animation: sectionIn 0.4s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.p-section:nth-child(2) { animation-delay: 40ms; }
.p-section:nth-child(3) { animation-delay: 80ms; }
.p-section:nth-child(4) { animation-delay: 110ms; }
.p-section:nth-child(5) { animation-delay: 140ms; }
.p-section:nth-child(6) { animation-delay: 170ms; }

.section-title {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 2px;
  color: var(--text-muted);
}

.section-title span {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  white-space: nowrap;
}

.section-rule {
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, var(--border-card), transparent);
}

/* ── Cards ── */
.s-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--border-card);
  background-color: var(--bg-secondary);
}

.s-divider {
  height: 1px;
  background-color: var(--border-card);
}

.s-hint {
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-muted);
}

.field-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.field-value {
  margin-left: auto;
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--accent);
}

/* ── Account ── */
.avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border-radius: 9999px;
  font-size: 15px;
  font-weight: 800;
  color: var(--text-inverse);
  background: linear-gradient(135deg, var(--accent), var(--accent-hover));
  box-shadow: 0 4px 14px var(--accent-glow);
}

.account-name {
  font-size: 13px;
  font-weight: 800;
  color: var(--text-primary);
}

.account-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-muted);
}

.online-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background-color: #22c55e;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.14);
}

/* ── Buttons ── */
.btn-primary,
.btn-outline,
.btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 9px 14px;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.04em;
  cursor: pointer;
  user-select: none;
  transition: opacity 0.18s ease, background-color 0.18s ease,
    color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}

.btn-primary {
  background: var(--btn-primary-bg);
  color: var(--btn-primary-text);
  box-shadow: var(--shadow-card);
}

.btn-primary:hover {
  opacity: 0.9;
  box-shadow: var(--shadow-card-hover);
}

.btn-outline {
  background-color: transparent;
  color: var(--text-secondary);
  border-color: var(--border-input);
}

.btn-outline:hover {
  color: var(--text-primary);
  background-color: var(--bg-card-hover);
}

.btn-ghost {
  background-color: transparent;
  color: var(--text-muted);
  border-color: var(--border-card);
}

.btn-ghost.danger:hover {
  color: #ef4444;
  background-color: rgba(239, 68, 68, 0.08);
  border-color: rgba(239, 68, 68, 0.26);
}

/* ── Switch rows ── */
.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  width: 100%;
  text-align: left;
  cursor: pointer;
}

.switch-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.switch-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-primary);
}

.switch-hint {
  font-size: 10px;
  line-height: 1.5;
  color: var(--text-muted);
}

.switch {
  position: relative;
  width: 38px;
  height: 22px;
  flex-shrink: 0;
  border-radius: 9999px;
  border: 1px solid var(--border-input);
  background-color: var(--bg-badge);
  transition: background-color 0.22s ease, border-color 0.22s ease, box-shadow 0.22s ease;
}

.switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  background-color: var(--bg-card);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.22s ease;
}

.switch.on {
  background-color: var(--accent);
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.switch.on .switch-thumb {
  transform: translateX(16px);
  background-color: #ffffff;
}

/* ── Segmented controls ── */
.seg-grid {
  display: grid;
  gap: 4px;
  padding: 4px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-card);
  background-color: var(--bg-badge);
}

.seg-grid-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.seg-grid-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.seg-grid-6 { grid-template-columns: repeat(6, minmax(0, 1fr)); }

.seg {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 7px 4px;
  border-radius: calc(var(--radius-sm) - 1px);
  border: 1px solid transparent;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--text-muted);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  transition: color 0.18s ease, background-color 0.18s ease,
    border-color 0.18s ease, box-shadow 0.18s ease;
}

.seg:hover {
  color: var(--text-primary);
}

.seg.active {
  color: var(--accent);
  background-color: var(--bg-card);
  border-color: var(--border-card);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.10);
}

.seg-with-icon {
  padding: 8px 4px;
}

/* ── Theme picker ── */
.theme-group-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--text-muted);
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 8px;
}

.theme-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 0;
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.theme-thumb {
  position: relative;
  display: flex;
  gap: 4px;
  height: 46px;
  padding: 6px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  overflow: hidden;
  transition: box-shadow 0.2s ease, transform 0.2s ease, border-color 0.2s ease;
}

.theme-card.is-dark .theme-thumb {
  border-color: rgba(255, 255, 255, 0.12);
}

.theme-card:hover .theme-thumb {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.14);
}

.theme-card.active .theme-thumb {
  box-shadow: 0 0 0 2px var(--accent);
}

.theme-card.active:hover .theme-thumb {
  box-shadow: 0 0 0 2px var(--accent), 0 4px 12px rgba(0, 0, 0, 0.14);
}

/* Mini page: side rail + 2×2 link cards + accent pill */
.tt-side {
  width: 20%;
  flex-shrink: 0;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.06);
}

.tt-grid {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr 1fr;
  gap: 3px;
}

.tt-tile {
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.06);
}

.theme-card.is-dark .tt-side,
.theme-card.is-dark .tt-tile {
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
}

.tt-accent {
  position: absolute;
  right: 7px;
  bottom: 5px;
  width: 14px;
  height: 3px;
  border-radius: 9999px;
}

.theme-meta {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 1px;
}

.theme-name {
  flex: 1;
  min-width: 0;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.4;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.theme-card.active .theme-name {
  color: var(--accent);
}

.theme-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  border-radius: 9999px;
  color: var(--text-inverse);
  background-color: var(--accent);
}

/* ── Footer ── */
.panel-foot {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 20px;
  border-top: 1px solid var(--border-card);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-muted);
  background-color: var(--bg-overlay);
}

.foot-kbd {
  padding: 2px 6px;
  border-radius: 5px;
  border: 1px solid var(--kbd-border);
  background-color: var(--kbd-bg);
  color: var(--kbd-text);
  font-family: var(--font-body);
  font-size: 9px;
  font-weight: 700;
}

@keyframes sectionIn {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* ── Transitions ── */
.sb-backdrop-enter-active,
.sb-backdrop-leave-active {
  transition: opacity 0.3s ease;
}
.sb-backdrop-enter-from,
.sb-backdrop-leave-to {
  opacity: 0;
}

.sb-panel-enter-active {
  transition: transform 0.36s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease;
}
.sb-panel-leave-active {
  transition: transform 0.24s ease-in, opacity 0.2s ease-in;
}
.sb-panel-enter-from,
.sb-panel-leave-to {
  transform: translateX(calc(100% + 16px));
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .p-section {
    animation: none;
  }
}
</style>
