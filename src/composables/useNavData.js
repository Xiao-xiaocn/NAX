import { ref, computed } from 'vue'

// Static fallback data
import { navLinks as fallbackLinks, categories as fallbackCategories } from '../data/navLinks'

const API_BASE = '/api/nav'

// Module-level reactive state (shared across components)
// loading starts as true so the skeleton appears immediately on mount,
// preventing a flash of empty content before fetchNavData() begins.
const navLinks = ref([])
const categories = ref([])
const loading = ref(true)
const loaded = ref(false)
const error = ref('')
const customizationEnabled = ref(true)  // will be set from API response
let _fetching = false  // internal guard to prevent concurrent fetches
let _refetchQueued = false  // re-run once after the in-flight fetch finishes (e.g. right after login)

/**
 * Fetch nav data from API. Falls back to static data on failure.
 */
async function fetchNavData() {
  if (_fetching) {
    // A request is already in flight — queue one more run so the latest
    // auth state (login/logout) is always reflected.
    _refetchQueued = true
    return
  }
  _fetching = true
  loading.value = true
  error.value = ''

  try {
    const res = await fetch(`${API_BASE}/data`, { headers: getAuthHeaders() })
    if (!res.ok) throw new Error(`API 返回错误 (${res.status})，请确认服务已启动`)
    let data = null
    try {
      data = await res.json()
    } catch {
      throw new Error(`API 返回无效数据 (${res.status})，请确认服务已启动`)
    }

    categories.value = data.categories || []
    // Map DB fields → frontend expected shape
    navLinks.value = (data.navLinks || []).map((l) => ({
      ...l,
      category: l.category_id || l.category,
      clicks: l.click_count,
    }))
    customizationEnabled.value = data.customizationEnabled !== false
    loaded.value = true
  } catch (err) {
    console.warn('[useNavData] API unavailable, using fallback data:', err.message)
    // Populate with fallback data on failure
    if (categories.value.length === 0) categories.value = [...fallbackCategories]
    if (navLinks.value.length === 0) {
      navLinks.value = [...fallbackLinks].map(l => ({
        ...l,
        category: l.category_id || l.category,
        clicks: l.click_count,
      }))
    }
    error.value = err.message
  } finally {
    loading.value = false
    _fetching = false
    if (_refetchQueued) {
      _refetchQueued = false
      fetchNavData()
    }
  }
}

/**
 * Get auth headers from localStorage session.
 */
function getAuthHeaders() {
  try {
    const s = JSON.parse(localStorage.getItem('nax-session') || 'null')
    return s?.token ? { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json' } : {}
  } catch {
    return {}
  }
}

/**
 * Admin helpers. All return null on success or error message string on failure.
 */
async function apiFetch(url, options = {}) {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders(), ...options.headers },
    ...options,
  })
  let data = null
  try {
    data = await res.json()
  } catch {
    // Response body is empty or not valid JSON (server down, proxy error, etc.)
  }
  if (!res.ok) throw new Error(data?.error || `服务器错误 (${res.status})，请确认API服务是否启动`)
  if (!data) throw new Error(`服务器返回空响应 (${res.status})，请确认API服务是否启动`)
  return data
}

// ── Category mutations ──

async function createCategory(cat) {
  await apiFetch('/categories', { method: 'POST', body: JSON.stringify(cat) })
  await fetchNavData()
  return null
}

async function updateCategory(id, updates) {
  await apiFetch(`/categories/${encodeURIComponent(id)}`, {
    method: 'PUT', body: JSON.stringify(updates),
  })
  await fetchNavData()
  return null
}

async function deleteCategory(id, { force } = {}) {
  const qs = force ? '?force=true' : ''
  await apiFetch(`/categories/${encodeURIComponent(id)}${qs}`, { method: 'DELETE' })
  await fetchNavData()
  return null
}

async function reorderCategories(orderedIds) {
  await apiFetch('/categories/reorder', {
    method: 'PUT', body: JSON.stringify({ orderedIds }),
  })
  await fetchNavData()
  return null
}

// ── Link mutations ──

async function createLink(link) {
  await apiFetch('/links', { method: 'POST', body: JSON.stringify(link) })
  await fetchNavData()
  return null
}

async function updateLink(id, updates) {
  await apiFetch(`/links/${encodeURIComponent(id)}`, {
    method: 'PUT', body: JSON.stringify(updates),
  })
  await fetchNavData()
  return null
}

async function deleteLink(id) {
  await apiFetch(`/links/${encodeURIComponent(id)}`, { method: 'DELETE' })
  await fetchNavData()
  return null
}

async function reorderLinks(categoryId, orderedIds) {
  await apiFetch('/links/reorder', {
    method: 'PUT', body: JSON.stringify({ category_id: categoryId, orderedIds }),
  })
  await fetchNavData()
  return null
}

// ── User-scoped mutations (for homepage edit mode) ──

async function createMyCategory(cat) {
  await apiFetch('/my/categories', { method: 'POST', body: JSON.stringify(cat) })
  await fetchNavData()
  return null
}

async function updateMyCategory(id, updates) {
  await apiFetch(`/my/categories/${encodeURIComponent(id)}`, {
    method: 'PUT', body: JSON.stringify(updates),
  })
  await fetchNavData()
  return null
}

async function deleteMyCategory(id, { force } = {}) {
  const qs = force ? '?force=true' : ''
  await apiFetch(`/my/categories/${encodeURIComponent(id)}${qs}`, { method: 'DELETE' })
  await fetchNavData()
  return null
}

async function createMyLink(link) {
  await apiFetch('/my/links', { method: 'POST', body: JSON.stringify(link) })
  await fetchNavData()
  return null
}

async function updateMyLink(id, updates) {
  await apiFetch(`/my/links/${encodeURIComponent(id)}`, {
    method: 'PUT', body: JSON.stringify(updates),
  })
  await fetchNavData()
  return null
}

async function deleteMyLink(id) {
  await apiFetch(`/my/links/${encodeURIComponent(id)}`, { method: 'DELETE' })
  await fetchNavData()
  return null
}

// ── Import / Export / Seed ──

async function exportData() {
  return apiFetch('/export', { method: 'POST' })
}

async function importData(data, mode = 'replace') {
  const result = await apiFetch('/import', {
    method: 'POST', body: JSON.stringify({ data, mode }),
  })
  await fetchNavData()
  return result
}

/**
 * The main composable.
 */
export function useNavData() {
  return {
    navLinks,
    categories,
    loading,
    loaded,
    error,
    customizationEnabled,
    fetchNavData,
    // Admin mutations
    createCategory,
    updateCategory,
    deleteCategory,
    reorderCategories,
    createLink,
    updateLink,
    deleteLink,
    reorderLinks,
    exportData,
    importData,
    // User mutations (homepage edit mode)
    createMyCategory,
    updateMyCategory,
    deleteMyCategory,
    createMyLink,
    updateMyLink,
    deleteMyLink,
  }
}
