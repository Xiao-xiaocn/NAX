import { ref, watchEffect } from 'vue'

const THEME_KEY = 'nax-theme'
const DEFAULT_THEME = 'apple'

const currentTheme = ref(localStorage.getItem(THEME_KEY) || DEFAULT_THEME)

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
    themes,
  }
}
