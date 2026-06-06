import { ref, computed } from 'vue'

const SEARCH_ENGINE_KEY = 'nax-search-engine'

export const searchEngines = [
  { id: 'google', label: 'Google', url: 'https://www.google.com/search?q={query}' },
  { id: 'baidu', label: '百度', url: 'https://www.baidu.com/s?wd={query}' },
  { id: 'bing', label: 'Bing', url: 'https://www.bing.com/search?q={query}' },
  { id: 'duckduckgo', label: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' },
  { id: 'github', label: 'GitHub', url: 'https://github.com/search?q={query}' },
  { id: 'npm', label: 'npm', url: 'https://www.npmjs.com/search?q={query}' },
  { id: 'mdn', label: 'MDN', url: 'https://developer.mozilla.org/search?q={query}' },
]

function loadSearchEngine() {
  try {
    const stored = localStorage.getItem(SEARCH_ENGINE_KEY)
    if (stored && searchEngines.some((e) => e.id === stored)) return stored
  } catch { /* noop */ }
  return 'google'
}

// Module-level reactive state
const searchEngine = ref(loadSearchEngine())
const query = ref('')
const isFocused = ref(false)

export function useSearch(navLinks, categories, currentUserIdRef) {
  // Debounced search filter
  const filteredLinks = computed(() => {
    const q = query.value.trim().toLowerCase()
    const links = navLinks?.value || navLinks || []
    if (!q) return links

    return links.filter((link) => {
      const searchText = [
        link.title,
        link.description,
        ...(link.tags || []),
      ]
        .join(' ')
        .toLowerCase()
      return searchText.includes(q)
    })
  })

  // Filtered links grouped by category (always, even during search)
  const groupedFilteredLinks = computed(() => {
    const cats = categories?.value || categories || []
    const filtered = filteredLinks.value
    const uid = currentUserIdRef?.value || null

    // Sort: user-owned categories first, then system/default categories
    const sorted = [...cats].sort((a, b) => {
      // User-owned categories come first
      const aMine = uid && a.user_id == uid ? 0 : 1
      const bMine = uid && b.user_id == uid ? 0 : 1
      if (aMine !== bMine) return aMine - bMine
      // System defaults (user_id IS NULL) come next
      const aSys = a.user_id === null ? 0 : 1
      const bSys = b.user_id === null ? 0 : 1
      if (aSys !== bSys) return aSys - bSys
      // Maintain original sort_order within each group
      return (a.sort_order ?? 0) - (b.sort_order ?? 0)
    })

    const groups = sorted
      .map((cat) => ({
        ...cat,
        links: filtered.filter((l) => l.category === cat.id),
      }))

    // When searching: hide empty categories. When browsing: show all (including empty).
    if (query.value.trim()) {
      return groups.filter((g) => g.links.length > 0)
    }
    return groups
  })

  const hasResults = computed(() => filteredLinks.value.length > 0)
  const isEmpty = computed(() => query.value.trim().length > 0 && filteredLinks.value.length === 0)
  const isSearching = computed(() => query.value.trim().length > 0)

  function clearSearch() {
    query.value = ''
  }

  function setQuery(value) {
    query.value = value
  }

  // ── Search engine ──────────────────────────
  function setSearchEngine(engineId) {
    const engine = searchEngines.find((e) => e.id === engineId)
    if (!engine) return
    searchEngine.value = engineId
    localStorage.setItem(SEARCH_ENGINE_KEY, engineId)
  }

  function getSearchEngine() {
    return searchEngines.find((e) => e.id === searchEngine.value) || searchEngines[0]
  }

  /**
   * Open external search in a new tab.
   */
  function searchExternally(q) {
    const term = (q || query.value).trim()
    if (!term) return
    const engine = getSearchEngine()
    const url = engine.url.replace('{query}', encodeURIComponent(term))
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  return {
    query,
    isFocused,
    filteredLinks,
    groupedFilteredLinks,
    hasResults,
    isEmpty,
    isSearching,
    clearSearch,
    setQuery,
    // Search engine
    searchEngine,
    searchEngines,
    setSearchEngine,
    getSearchEngine,
    searchExternally,
  }
}
