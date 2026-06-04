import { ref, computed } from 'vue'

export function useSearch(navLinks) {
  const query = ref('')
  const isFocused = ref(false)

  // Debounced search filter
  const filteredLinks = computed(() => {
    const q = query.value.trim().toLowerCase()
    if (!q) return navLinks.value || navLinks

    const links = navLinks.value || navLinks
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

  const hasResults = computed(() => filteredLinks.value.length > 0)
  const isEmpty = computed(() => query.value.trim().length > 0 && filteredLinks.value.length === 0)

  function clearSearch() {
    query.value = ''
  }

  function setQuery(value) {
    query.value = value
  }

  return {
    query,
    isFocused,
    filteredLinks,
    hasResults,
    isEmpty,
    clearSearch,
    setQuery,
  }
}
