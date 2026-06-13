/**
 * IP Geolocation service using ip-api.com (free, no API key).
 * Cloudflare Workers Edition — uses Web APIs only.
 *
 * - Leverages Cloudflare's built-in geo data (request.cf) for incoming requests
 * - Falls back to ip-api.com for IPs not from the current request (e.g., from DB)
 * - Rate limit: 45 requests/minute (handled with queue + delay)
 * - Results cached in-memory forever (IPs don't change often)
 * - Resolves: country, region, city (detailed location)
 */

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

    // Take up to 5 items from the queue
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
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5000)

    const res = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=country,regionName,city&lang=zh-CN`,
      { signal: controller.signal },
    )
    clearTimeout(timeout)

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
 * Resolve country/location from Cloudflare's built-in geo data (request.cf).
 * This is the primary method for IPs from incoming requests — free with Cloudflare.
 * Returns a full location string like "中国 广东 深圳" or "中国" or "未知".
 *
 * @param {object} cf - request.cf object from Cloudflare Workers
 * @returns {string} Location string
 */
export function resolveCountryFromCF(cf) {
  if (!cf || !cf.country) return '未知'

  const parts = []

  // Map common country codes to Chinese names
  const countryMap = {
    'CN': '中国',
    'US': '美国',
    'JP': '日本',
    'KR': '韩国',
    'GB': '英国',
    'DE': '德国',
    'FR': '法国',
    'CA': '加拿大',
    'AU': '澳大利亚',
    'SG': '新加坡',
    'HK': '中国香港',
    'TW': '中国台湾',
    'IN': '印度',
    'BR': '巴西',
    'RU': '俄罗斯',
    'NL': '荷兰',
    'SE': '瑞典',
    'CH': '瑞士',
    'IT': '意大利',
    'ES': '西班牙',
    'TH': '泰国',
    'VN': '越南',
    'MY': '马来西亚',
    'ID': '印度尼西亚',
    'PH': '菲律宾',
  }

  // Country
  if (cf.country) {
    if (cf.country === 'XX' || cf.country === 'T1') {
      parts.push('未知')
    } else {
      parts.push(countryMap[cf.country] || cf.country)
    }
  }

  // Region (province/state)
  if (cf.region) {
    parts.push(cf.region)
  }

  // City (if different from region)
  if (cf.city && cf.city !== cf.region) {
    parts.push(cf.city)
  }

  return parts.length > 0 ? parts.join(' ') : '未知'
}

/**
 * Resolve country for an IP and persist to the clicks table.
 * Called when enriching existing click records for analytics.
 *
 * @param {D1Database} db - D1 database binding
 * @param {string} ip - IP address
 * @returns {Promise<string>} Country/location string
 */
export async function resolveAndPersistCountry(db, ip) {
  const country = await resolveCountry(ip)

  // Persist to DB (best-effort, don't block)
  if (country !== '未知' && country !== '本地') {
    try {
      await db
        .prepare("UPDATE clicks SET country = ? WHERE ip_address = ? AND country = ''")
        .bind(country, ip)
        .run()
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
  await Promise.all(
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

/**
 * Clear the in-memory cache (useful for testing).
 */
export function clearCache() {
  cache.clear()
}
