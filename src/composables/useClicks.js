import { ref, computed } from 'vue'

const API_BASE = '/api/clicks'

// Module-level state — shared across all components
const linkStats = ref({})   // { link_id: count }
const totalClicks = ref(0)
const recent24h = ref(0)
const loading = ref(false)
const loaded = ref(false)

/**
 * Format a click count for display (e.g. 1234 → "1.2k").
 */
function formatClicks(n) {
  if (n == null || n === 0) return '0'
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M'
  if (n >= 10_000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k'
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k'
  return String(n)
}

export function useClicks() {
  /**
   * Fetch click statistics from the server.
   */
  async function fetchStats() {
    if (loading.value) return
    loading.value = true
    try {
      const headers = {}
      try {
        const s = JSON.parse(localStorage.getItem('nax-session') || 'null')
        if (s?.token) headers.Authorization = `Bearer ${s.token}`
      } catch {}
      const res = await fetch(`${API_BASE}/stats`, { headers })
      if (!res.ok) throw new Error(`获取统计数据失败 (${res.status})`)
      let data = null
      try {
        data = await res.json()
      } catch {
        throw new Error(`统计数据响应无效 (${res.status})`)
      }
      linkStats.value = data.linkStats || {}
      totalClicks.value = data.totalClicks || 0
      recent24h.value = data.recent24h || 0
      loaded.value = true
    } catch (err) {
      console.warn('[useClicks] Failed to fetch stats:', err.message)
      // Keep previous data if any
    } finally {
      loading.value = false
    }
  }

  /**
   * Record a click on a link (fire-and-forget).
   */
  function recordClick(linkId) {
    // Optimistic local update
    linkStats.value = {
      ...linkStats.value,
      [linkId]: (linkStats.value[linkId] || 0) + 1,
    }

    // Get auth headers for user tracking
    const headers = { 'Content-Type': 'application/json' }
    try {
      const s = JSON.parse(localStorage.getItem('nax-session') || 'null')
      if (s?.token) headers.Authorization = `Bearer ${s.token}`
    } catch {}

    // Send to server asynchronously
    fetch(`${API_BASE}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ link_id: linkId }),
    }).catch((err) => {
      console.warn('[useClicks] Failed to record click:', err.message)
      // Revert optimistic update on failure
      linkStats.value = {
        ...linkStats.value,
        [linkId]: Math.max(0, (linkStats.value[linkId] || 1) - 1),
      }
    })
  }

  /**
   * Get click count for a specific link.
   */
  function getClickCount(linkId) {
    return linkStats.value[linkId] || 0
  }

  /**
   * Get formatted click count for display.
   */
  function getFormattedClicks(linkId) {
    return formatClicks(getClickCount(linkId))
  }

  return {
    linkStats,
    totalClicks,
    recent24h,
    loading,
    loaded,
    fetchStats,
    recordClick,
    getClickCount,
    getFormattedClicks,
    formatClicks,
  }
}
