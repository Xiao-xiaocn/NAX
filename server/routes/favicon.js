import { Router } from 'express'
import pool from '../db.js'

const router = Router()

// In-memory cache: domain → the last known working URL (for quick redirect)
const cache = new Map()
const CACHE_TTL = 24 * 60 * 60 * 1000 // 24 hours

// Favicon sources registry
const SOURCES = {
  direct: {
    url: (domain) => `https://${domain}/favicon.ico`,
    label: 'direct',
  },
  google: {
    url: (domain) => `https://www.google.com/s2/favicons?domain=${domain}&sz=64`,
    label: 'google',
  },
  'favicon-im': {
    url: (domain) => `https://favicon.im/${domain}`,
    label: 'favicon-im',
  },
}

// Cached priority from DB
let cachedPriority = null
let priorityCacheTs = 0

/**
 * Load favicon source priority from DB settings.
 */
async function getFaviconPriority() {
  if (cachedPriority && Date.now() - priorityCacheTs < 60_000) return cachedPriority
  try {
    const [rows] = await pool.query(
      "SELECT setting_value FROM settings WHERE setting_key = 'favicon_priority'"
    )
    if (rows.length > 0 && rows[0].setting_value) {
      cachedPriority = JSON.parse(rows[0].setting_value)
      priorityCacheTs = Date.now()
      return cachedPriority
    }
  } catch { /* fall through */ }
  return ['google', 'direct', 'favicon-im']
}

/**
 * Quickly check if a URL is reachable via HEAD request (3s timeout).
 * Returns true if the server responds 2xx with an image content-type.
 */
async function checkReachable(url) {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 3000)

    const resp = await fetch(url, {
      method: 'HEAD',
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NAX-Favicon/1.0)' },
      redirect: 'follow',
    })
    clearTimeout(timeout)

    if (!resp.ok) return false
    const ct = resp.headers.get('content-type') || ''
    return ct.startsWith('image/') || ct.includes('icon')
  } catch {
    return false
  }
}

// Validate domain
function validateDomain(domain) {
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(domain)) return false
  if (/^\[?[0-9a-f:]+\]?$/i.test(domain)) return false
  if (/^localhost\.?/i.test(domain)) return false
  if (domain.includes(':')) return false
  if (/\.(local|internal|test|example|invalid|localhost)$/i.test(domain)) return false
  if (domain.includes('/') || domain.includes('\\')) return false
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(domain)) return false
  return true
}

/**
 * GET /api/favicon/:domain
 *
 * Returns a 302 redirect to the best favicon URL for the given domain.
 * The browser fetches the image directly — no bandwidth consumed by our server.
 * URLs are cached per-domain for 24h after a successful HEAD validation.
 */
router.get('/:domain', async (req, res) => {
  const domain = req.params.domain?.trim()
  if (!domain) {
    return res.status(400).json({ error: 'Domain is required' })
  }
  if (!validateDomain(domain)) {
    return res.status(400).json({ error: 'Invalid domain' })
  }

  // Check cache for a known-working URL
  const cached = cache.get(domain)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    res.set('X-Cache', 'HIT')
    res.set('X-Source', cached.label)
    return res.redirect(302, cached.url)
  }

  // Build source list in configured priority order
  const priority = await getFaviconPriority()
  const sources = priority
    .map((id) => SOURCES[id])
    .filter(Boolean)
    .map((src) => ({ ...src, url: src.url(domain) }))

  // First priority URL — return immediately, validate in background
  const first = sources[0]

  // Fire-and-forget: try to find the best working URL for future cache
  findAndCache(domain, sources)

  // Redirect to highest-priority URL immediately (no wait)
  res.set('X-Cache', 'MISS')
  res.set('X-Source', first.label)
  return res.redirect(302, first.url)
})

/**
 * Try sources in order, cache the first one that responds.
 */
async function findAndCache(domain, sources) {
  for (const src of sources) {
    const ok = await checkReachable(src.url)
    if (ok) {
      cache.set(domain, { url: src.url, label: src.label, timestamp: Date.now() })
      return
    }
  }
  // All failed — cache the first URL anyway so we don't re-check for 1h
  cache.set(domain, { url: sources[0].url, label: sources[0].label, timestamp: Date.now() - CACHE_TTL + 3600_000 })
}

// Periodically clean expired cache entries
setInterval(() => {
  const now = Date.now()
  for (const [key, val] of cache) {
    if (now - val.timestamp >= CACHE_TTL) {
      cache.delete(key)
    }
  }
}, 60 * 60 * 1000)

export default router
