import { ref, watchEffect } from 'vue'
import { useSiteSettings } from './useSiteSettings'

const THEME_KEY = 'nax-theme'
const THEME_USER_SET_KEY = 'nax-theme-user-set'
const FALLBACK_THEME = 'apple'

function getInitialTheme() {
  // 1. User's saved preference (or previously-applied site default)
  const saved = localStorage.getItem(THEME_KEY)
  if (saved) return saved
  // 2. Will be set after site settings load — placeholder with fallback
  return FALLBACK_THEME
}

const currentTheme = ref(getInitialTheme())

export function useTheme() {
  // Apply theme to document (sync attribute + localStorage on every change)
  watchEffect(() => {
    document.documentElement.setAttribute('data-theme', currentTheme.value)
    localStorage.setItem(THEME_KEY, currentTheme.value)
  })

  function setTheme(theme) {
    currentTheme.value = theme
    // Mark that the user explicitly chose this theme (don't auto-override)
    localStorage.setItem(THEME_USER_SET_KEY, '1')
  }

  function getTheme() {
    return currentTheme.value
  }

  /**
   * Apply the site's default theme if the user hasn't explicitly chosen one.
   * Called after site settings are loaded.
   */
  function applyDefaultTheme() {
    const userSet = localStorage.getItem(THEME_USER_SET_KEY)
    if (!userSet) {
      const { defaultTheme } = useSiteSettings()
      if (defaultTheme.value) {
        currentTheme.value = defaultTheme.value
      }
    }
  }

  const themes = [
    { id: 'apple', label: '苹果极简', icon: 'Monitor' },
    { id: 'sakura', label: '樱花物语', icon: 'Heart' },
    { id: 'mint', label: '薄荷清风', icon: 'Leaf' },
    { id: 'obsidian', label: '暗黑钛金', icon: 'Moon' },
    { id: 'glass', label: '奢华玻璃', icon: 'Sparkles' },
    { id: 'glass-light', label: '玻璃光韵', icon: 'Sparkles' },
    { id: 'midnight', label: '午夜蓝调', icon: 'Cloud' },
    { id: 'cyberpunk', label: '赛博朋克', icon: 'Zap' },
    { id: 'forest', label: '翡翠森林', icon: 'TreePine' },
    { id: 'brutal', label: '新残酷主义', icon: 'Zap' },
  ]

  return {
    currentTheme,
    setTheme,
    getTheme,
    applyDefaultTheme,
    themes,
  }
}
