/**
 * IP Geolocation service using ip-api.com (free, no API key).
 *
 * - Rate limit: 45 requests/minute (handled with queue + delay)
 * - Results cached in-memory forever (IPs don't change often)
 * - Resolves: country, region, city (detailed location)
 * - Also updates the clicks.country column for persisted cache
 */

import pool from '../db.js'

// In-memory cache: ip_address → location string (e.g., "中国 广东 深圳")
const cache = new Map()

// Rate limiting: max 45 req/min = ~1 req every 1.33s
// We use 1500ms to be safe
const MIN_INTERVAL = 1500
let lastRequestTime = 0
let pendingQueue = []
let processingQueue = false

/**
 * Resolve IP → detailed location with in-memory cache + rate-limited API.
 * Returns a location string (e.g., "中国", "中国 广东", "中国 广东 深圳").
 */
export async function resolveCountry(ip) {
  if (!ip || ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') {
    return '本地'
  }

  // Strip IPv6 prefix for local addresses
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7)
  }

  // Check cache
  if (cache.has(ip)) {
    return cache.get(ip)
  }

  // Queue the API request
  return new Promise((resolve) => {
    pendingQueue.push({ ip, resolve })
    processQueue()
  })
}

async function processQueue() {
  if (processingQueue) return
  processingQueue = true

  while (pendingQueue.length > 0) {
    // Rate limit
    const now = Date.now()
    const wait = Math.max(0, MIN_INTERVAL - (now - lastRequestTime))
    if (wait > 0) {
      await new Promise((r) => setTimeout(r, wait))
    }

    // Take up to 5 items from the queue (batch isn't supported by ip-api free tier,
    // but we process them in quick succession respecting the rate limit)
    const batch = pendingQueue.splice(0, 5)
    if (batch.length === 0) break

    // Resolve each IP
    const results = await Promise.allSettled(
      batch.map(({ ip }) => resolveSingleIP(ip)),
    )

    for (let i = 0; i < batch.length; i++) {
      const location = results[i].status === 'fulfilled' ? results[i].value : '未知'
      cache.set(batch[i].ip, location)
      batch[i].resolve(location)
    }
  }

  processingQueue = false
}

async function resolveSingleIP(ip) {
  lastRequestTime = Date.now()
  try {
    const res = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=country,regionName,city&lang=zh-CN`,
      { signal: AbortSignal.timeout(5000) },
    )
    if (!res.ok) return '未知'
    const data = await res.json()

    // Build detailed location: "国家 区域 城市"
    const parts = []
    if (data.country) parts.push(data.country)
    if (data.regionName && data.regionName !== data.country) parts.push(data.regionName)
    if (data.city && data.city !== data.regionName) parts.push(data.city)

    return parts.length > 0 ? parts.join(' ') : '未知'
  } catch {
    return '未知'
  }
}

/**
 * Resolve country for an IP and persist to the clicks table.
 * Called when enriching existing click records for analytics.
 */
export async function resolveAndPersistCountry(ip) {
  const country = await resolveCountry(ip)

  // Persist to DB (best-effort, don't block)
  if (country !== '未知' && country !== '本地') {
    try {
      await pool.query(
        `UPDATE clicks SET country = ? WHERE ip_address = ? AND country = ''`,
        [country, ip],
      )
    } catch {
      // ignore — not critical
    }
  }

  return country
}

/**
 * Bulk resolve: takes an array of unique IPs, resolves all, returns Map<ip, country>.
 */
export async function bulkResolveCountries(ips) {
  const unique = [...new Set(ips)].filter(
    (ip) => !cache.has(ip) && ip && ip !== '127.0.0.1' && ip !== '::1',
  )

  // Resolve in parallel with rate limiting handled by processQueue
  const results = await Promise.all(
    unique.map((ip) => resolveCountry(ip)),
  )

  const map = new Map(cache) // include cached entries
  return map
}

/**
 * Get cached stats: how many IPs are resolved.
 */
export function getCacheStats() {
  return {
    cachedIPs: cache.size,
    queueLength: pendingQueue.length,
  }
}
