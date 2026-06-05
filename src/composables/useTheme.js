import { ref, watchEffect } from 'vue'
import { useSiteSettings } from './useSiteSettings'

const THEME_KEY = 'nax-theme'
const FALLBACK_THEME = 'apple'

function getInitialTheme() {
  // 1. User's saved preference
  const saved = localStorage.getItem(THEME_KEY)
  if (saved) return saved
  // 2. Will be set after site settings load — placeholder with fallback
  return FALLBACK_THEME
}

const currentTheme = ref(getInitialTheme())

export function useTheme() {
  // Apply theme to document
  watchEffect(() => {
    document.documentElement.setAttribute('data-theme', currentTheme.value)
    localStorage.setItem(THEME_KEY, currentTheme.value)
  })

  function setTheme(theme) {
    currentTheme.value = theme
  }

  function getTheme() {
    return currentTheme.value
  }

  /**
   * Apply the site's default theme if the user hasn't set a preference.
   * Called after site settings are loaded.
   */
  function applyDefaultTheme() {
    const saved = localStorage.getItem(THEME_KEY)
    if (!saved) {
      const { defaultTheme } = useSiteSettings()
      if (defaultTheme.value) {
        currentTheme.value = defaultTheme.value
      }
    }
  }

  const themes = [
    { id: 'apple', label: '苹果极简', icon: 'Monitor' },
    { id: 'obsidian', label: '暗黑钛金', icon: 'Moon' },
    { id: 'glass', label: '奢华玻璃', icon: 'Sparkles' },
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
