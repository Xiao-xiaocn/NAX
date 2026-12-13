import { ref, computed, watchEffect } from 'vue'
import { useSiteSettings } from './useSiteSettings'

const MODE_KEY = 'nax-theme-mode'
const LIGHT_KEY = 'nax-theme-light'
const DARK_KEY = 'nax-theme-dark'
const LEGACY_KEY = 'nax-theme'
const THEME_USER_SET_KEY = 'nax-theme-user-set'

function readStorage(key) {
  try { return localStorage.getItem(key) } catch { return null }
}

function writeStorage(key, value) {
  try { localStorage.setItem(key, value) } catch { /* ignore */ }
}

// ── Theme catalogue ───────────────────────────────
// Two families of five. `preview` powers the swatch cards in the UI.
export const THEME_META = [
  {
    id: 'apple', label: '苹果极简', mode: 'light', icon: 'Monitor',
    preview: { bg: '#F5F5F7', card: '#FFFFFF', accent: '#0071E3', radius: 12, font: "Inter, -apple-system, 'Segoe UI', sans-serif" },
  },
  {
    id: 'sakura', label: '樱花物语', mode: 'light', icon: 'Flower2',
    preview: { bg: '#FBF3EE', card: '#FFFCFA', accent: '#C94F6D', radius: 10, font: "Georgia, 'Songti SC', serif" },
  },
  {
    id: 'mint', label: '薄荷清风', mode: 'light', icon: 'Leaf',
    preview: { bg: '#F0F8F2', card: '#FFFFFF', accent: '#0F9D6E', radius: 16, font: "'Avenir Next', 'PingFang SC', sans-serif" },
  },
  {
    id: 'glass-light', label: '玻璃光韵', mode: 'light', icon: 'Sparkles',
    preview: { bg: '#FAF6F0', card: '#FFFFFF', accent: '#7C5CFC', radius: 18, font: "Optima, 'PingFang SC', sans-serif" },
  },
  {
    id: 'brutal', label: '新残酷主义', mode: 'light', icon: 'Zap',
    preview: { bg: '#FFF8E7', card: '#FFFFFF', accent: '#FF4D00', radius: 0, font: "'JetBrains Mono', monospace" },
  },
  {
    id: 'midnight', label: '午夜蓝调', mode: 'dark', icon: 'Cloud',
    preview: { bg: '#0B0E1E', card: '#14203A', accent: '#6B9FFF', radius: 10, font: 'Inter, -apple-system, sans-serif' },
  },
  {
    id: 'obsidian', label: '暗黑钛金', mode: 'dark', icon: 'Moon',
    preview: { bg: '#09090A', card: '#1C1B19', accent: '#C9A96A', radius: 4, font: "'Helvetica Neue', 'PingFang SC', sans-serif" },
  },
  {
    id: 'glass', label: '奢华玻璃', mode: 'dark', icon: 'Sparkles',
    preview: { bg: '#030711', card: '#0E2A2A', accent: '#2DD4BF', radius: 18, font: "Optima, 'PingFang SC', sans-serif" },
  },
  {
    id: 'cyberpunk', label: '赛博朋克', mode: 'dark', icon: 'Zap',
    preview: { bg: '#07070A', card: '#101018', accent: '#FF2E88', radius: 2, font: "'JetBrains Mono', monospace" },
  },
  {
    id: 'forest', label: '翡翠森林', mode: 'dark', icon: 'TreePine',
    preview: { bg: '#050D08', card: '#0E2318', accent: '#34D399', radius: 14, font: "'Avenir Next', 'PingFang SC', sans-serif" },
  },
]

export const LIGHT_THEME_IDS = THEME_META.filter(t => t.mode === 'light').map(t => t.id)
export const DARK_THEME_IDS = THEME_META.filter(t => t.mode === 'dark').map(t => t.id)
export const DEFAULT_LIGHT_THEME = 'apple'
export const DEFAULT_DARK_THEME = 'midnight'

// ── Initial state + legacy migration ──────────────
const legacy = readStorage(LEGACY_KEY)
const storedMode = readStorage(MODE_KEY)
const storedLight = readStorage(LIGHT_KEY)
const storedDark = readStorage(DARK_KEY)

const initialMode = ['system', 'light', 'dark'].includes(storedMode)
  ? storedMode
  : DARK_THEME_IDS.includes(legacy)
    ? 'dark'
    : LIGHT_THEME_IDS.includes(legacy)
      ? 'light'
      : 'system'

const themeMode = ref(initialMode)
const lightTheme = ref(
  LIGHT_THEME_IDS.includes(storedLight)
    ? storedLight
    : LIGHT_THEME_IDS.includes(legacy)
      ? legacy
      : DEFAULT_LIGHT_THEME,
)
const darkTheme = ref(
  DARK_THEME_IDS.includes(storedDark)
    ? storedDark
    : DARK_THEME_IDS.includes(legacy)
      ? legacy
      : DEFAULT_DARK_THEME,
)

// ── System preference ─────────────────────────────
const systemPrefersDark = ref(false)
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  systemPrefersDark.value = mq.matches
  mq.addEventListener?.('change', (event) => {
    systemPrefersDark.value = event.matches
  })
}

const isDark = computed(() =>
  themeMode.value === 'dark' ||
  (themeMode.value === 'system' && systemPrefersDark.value),
)

const currentTheme = computed(() => (isDark.value ? darkTheme.value : lightTheme.value))

// ── Persist + apply ───────────────────────────────
watchEffect(() => {
  if (typeof document === 'undefined') return
  const theme = currentTheme.value
  document.documentElement.setAttribute('data-theme', theme)
  document.documentElement.setAttribute('data-mode', isDark.value ? 'dark' : 'light')
  document.documentElement.style.colorScheme = isDark.value ? 'dark' : 'light'
  writeStorage(LEGACY_KEY, theme)
  writeStorage(MODE_KEY, themeMode.value)
  writeStorage(LIGHT_KEY, lightTheme.value)
  writeStorage(DARK_KEY, darkTheme.value)
})

function markUserSet() {
  writeStorage(THEME_USER_SET_KEY, '1')
}

export function useTheme() {
  function setThemeMode(mode) {
    if (!['system', 'light', 'dark'].includes(mode)) return
    themeMode.value = mode
    markUserSet()
  }

  function setLightTheme(id) {
    if (!LIGHT_THEME_IDS.includes(id)) return
    lightTheme.value = id
    themeMode.value = 'light'
    markUserSet()
  }

  function setDarkTheme(id) {
    if (!DARK_THEME_IDS.includes(id)) return
    darkTheme.value = id
    themeMode.value = 'dark'
    markUserSet()
  }

  /** Backwards-compatible single-theme setter: picks the right family. */
  function setTheme(id) {
    if (LIGHT_THEME_IDS.includes(id)) setLightTheme(id)
    else if (DARK_THEME_IDS.includes(id)) setDarkTheme(id)
  }

  function getTheme() {
    return currentTheme.value
  }

  /**
   * Apply the site defaults (light + dark) when the user hasn't chosen yet.
   * Called after site settings load.
   */
  function applyDefaultTheme() {
    if (readStorage(THEME_USER_SET_KEY)) return
    const { defaultLightTheme, defaultDarkTheme } = useSiteSettings()
    if (LIGHT_THEME_IDS.includes(defaultLightTheme.value)) {
      lightTheme.value = defaultLightTheme.value
    }
    if (DARK_THEME_IDS.includes(defaultDarkTheme.value)) {
      darkTheme.value = defaultDarkTheme.value
    }
  }

  const lightThemes = THEME_META.filter(t => t.mode === 'light')
  const darkThemes = THEME_META.filter(t => t.mode === 'dark')

  return {
    currentTheme,
    themeMode,
    lightTheme,
    darkTheme,
    isDark,
    systemPrefersDark,
    lightThemes,
    darkThemes,
    themes: THEME_META,
    setTheme,
    setThemeMode,
    setLightTheme,
    setDarkTheme,
    getTheme,
    applyDefaultTheme,
  }
}
