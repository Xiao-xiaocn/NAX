/**
 * IP Geolocation service (automatic, no manual admin action).
 *
 * Providers:
 *   1. https://ipwho.is (HTTPS, free, no key)
 *   2. http://ip-api.com (HTTP fallback, free, 45 req/min)
 *
 * - Rate limited queue (1 request / 1.5s)
 * - Positive cache 24h, negative cache 10min (so failures are retried later)
 * - In-memory cache capped at 5000 entries
 * - Local/private IPs resolve to "本地"
 */

import net from 'net'
import pool from '../db.js'

const cache = new Map() // ip → { value, expiresAt }
const CACHE_MAX = 5000
const POSITIVE_TTL = 24 * 60 * 60 * 1000
const NEGATIVE_TTL = 10 * 60 * 1000
const QUEUE_MAX = 300
const MIN_INTERVAL = 1500
const REQUEST_TIMEOUT = 4000

let lastRequestTime = 0
let pendingQueue = []
let processingQueue = false

function normalizeIP(ip) {
  if (!ip || typeof ip !== 'string') return ''
  let clean = ip.trim()
  if (clean.startsWith('::ffff:')) clean = clean.slice(7)
  const zoneIdx = clean.indexOf('%')
  if (zoneIdx !== -1) clean = clean.slice(0, zoneIdx)
  return net.isIP(clean) ? clean : ''
}

function isPrivateIP(ip) {
  if (!ip) return true
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return a === 10 || a === 127 || a === 0 ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254)
  }
  const addr = ip.toLowerCase()
  return addr === '::1' || addr === '::' ||
    addr.startsWith('fe80:') || addr.startsWith('fc') || addr.startsWith('fd')
}

function readCache(ip) {
  const entry = cache.get(ip)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    cache.delete(ip)
    return null
  }
  return entry.value
}

function writeCache(ip, value) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(ip, {
    value,
    expiresAt: Date.now() + (value === '未知' ? NEGATIVE_TTL : POSITIVE_TTL),
  })
}

/**
 * Resolve IP → location string (e.g. "中国 广东 深圳").
 */
export async function resolveCountry(ip) {
  const clean = normalizeIP(ip)
  if (!clean || isPrivateIP(clean)) return '本地'

  const cached = readCache(clean)
  if (cached !== null) return cached

  if (pendingQueue.length >= QUEUE_MAX) return '未知'

  return new Promise((resolve) => {
    pendingQueue.push({ ip: clean, resolve })
    processQueue()
  })
}

async function processQueue() {
  if (processingQueue) return
  processingQueue = true

  try {
    while (pendingQueue.length > 0) {
      const wait = Math.max(0, MIN_INTERVAL - (Date.now() - lastRequestTime))
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))

      const batch = pendingQueue.splice(0, 5)
      if (batch.length === 0) break

      const results = await Promise.allSettled(
        batch.map(({ ip }) => resolveSingleIP(ip)),
      )

      for (let i = 0; i < batch.length; i++) {
        const location = results[i].status === 'fulfilled' ? results[i].value : '未知'
        writeCache(batch[i].ip, location)
        batch[i].resolve(location)
      }
    }
  } finally {
    processingQueue = false
  }
}

function buildLocation(country, region, city) {
  const parts = []
  if (country) parts.push(country)
  if (region && region !== country) parts.push(region)
  if (city && city !== region) parts.push(city)
  return parts.length > 0 ? parts.join(' ') : '未知'
}

async function resolveSingleIP(ip) {
  lastRequestTime = Date.now()

  // Primary: ipwho.is (HTTPS)
  try {
    const res = await fetch(
      `https://ipwho.is/${encodeURIComponent(ip)}?lang=zh-CN`,
      { signal: AbortSignal.timeout(REQUEST_TIMEOUT) },
    )
    if (res.ok) {
      const data = await res.json()
      if (data.success !== false) {
        const location = buildLocation(data.country, data.region, data.city)
        if (location !== '未知') return location
      }
    }
  } catch { /* fall through to backup provider */ }

  // Fallback: ip-api.com (HTTP)
  try {
    const res = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,regionName,city&lang=zh-CN`,
      { signal: AbortSignal.timeout(REQUEST_TIMEOUT) },
    )
    if (res.ok) {
      const data = await res.json()
      if (data.status === 'success') {
        return buildLocation(data.country, data.regionName, data.city)
      }
    }
  } catch { /* ignore */ }

  return '未知'
}

/**
 * Resolve and persist a location.
 * @param {string} ip
 * @param {number|null} clickId - when provided, update only that row
 */
export async function resolveAndPersistCountry(ip, clickId = null) {
  const country = await resolveCountry(ip)

  if (country !== '未知') {
    try {
      if (clickId) {
        await pool.query(
          "UPDATE clicks SET country = ? WHERE id = ? AND country = ''",
          [country, clickId],
        )
      } else {
        await pool.query(
          "UPDATE clicks SET country = ? WHERE ip_address = ? AND country = ''",
          [country, ip],
        )
      }
    } catch {
      // ignore — best effort
    }
  }

  return country
}

/**
 * Bulk resolve: takes an array of unique IPs, returns Map<ip, country>.
 */
export async function bulkResolveCountries(ips) {
  const unique = [...new Set(ips.map(normalizeIP))].filter(
    (ip) => ip && !isPrivateIP(ip) && readCache(ip) === null,
  )

  await Promise.all(unique.map((ip) => resolveCountry(ip)))

  return new Map([...cache.entries()].map(([ip, entry]) => [ip, entry.value]))
}

/**
 * Resolve unresolved click IPs in the background.
 * Local/private IPs are persisted as "本地" so they leave the pending set.
 */
export async function backfillCountries(limit = 30) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30))

  const [rows] = await pool.query(
    `SELECT ip_address, MAX(created_at) AS latest
     FROM clicks
     WHERE country = '' AND ip_address != ''
     GROUP BY ip_address
     ORDER BY latest DESC
     LIMIT ${safeLimit}`,
  )

  let resolved = 0
  for (const row of rows) {
    const country = await resolveAndPersistCountry(row.ip_address)
    if (country !== '未知') resolved++
  }

  return { total: rows.length, resolved }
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
