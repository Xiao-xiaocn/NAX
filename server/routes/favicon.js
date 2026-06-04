import { Router } from 'express'

const router = Router()

// In-memory cache: domain → { buffer, contentType, timestamp }
const cache = new Map()
const CACHE_TTL = 24 * 60 * 60 * 1000 // 24 hours

/**
 * GET /api/favicon/:domain
 *
 * Fetches a favicon for the given domain, trying multiple sources.
 * Returns the image directly with appropriate Content-Type.
 * Results are cached in memory for 24 hours.
 */
// Validate domain: must be a real domain name, not an IP or localhost
function validateDomain(domain) {
  // Block IP addresses (IPv4 and IPv6, with or without brackets)
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(domain)) return false
  if (/^\[?[0-9a-f:]+\]?$/i.test(domain)) return false
  // Block localhost variants
  if (/^localhost\.?/i.test(domain)) return false
  // Block port suffixes (e.g. example.com:8080)
  if (domain.includes(':')) return false
  // Block internal/special-use TLDs
  if (/\.(local|internal|test|example|invalid|localhost)$/i.test(domain)) return false
  // Block URLs and paths
  if (domain.includes('/') || domain.includes('\\')) return false
  // Must look like a valid domain (at least one dot, valid chars)
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(domain)) return false
  return true
}

router.get('/:domain', async (req, res) => {
  const domain = req.params.domain?.trim()
  if (!domain) {
    return res.status(400).json({ error: 'Domain is required' })
  }
  if (!validateDomain(domain)) {
    return res.status(400).json({ error: 'Invalid domain' })
  }

  // Check cache
  const cached = cache.get(domain)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    res.set('Content-Type', cached.contentType)
    res.set('X-Cache', 'HIT')
    return res.send(cached.buffer)
  }

  const sources = [
    // Source 1: Direct favicon.ico from origin
    {
      url: `https://${domain}/favicon.ico`,
      label: 'direct',
    },
    // Source 2: Google's favicon service
    {
      url: `https://www.google.com/s2/favicons?domain=${domain}&sz=64`,
      label: 'google',
    },
    // Source 3: favicon.im (often works in China)
    {
      url: `https://favicon.im/${domain}`,
      label: 'favicon-im',
    },
  ]

  for (const source of sources) {
    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 5000)

      const resp = await fetch(source.url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NAX-Favicon/1.0)',
        },
      })
      clearTimeout(timeout)

      if (!resp.ok) continue

      const contentType = resp.headers.get('content-type') || 'image/x-icon'
      // Only accept image responses
      if (!contentType.startsWith('image/') && !contentType.includes('icon')) {
        continue
      }

      const buffer = Buffer.from(await resp.arrayBuffer())

      // Verify it's actually an image (not an HTML error page)
      if (buffer.length < 100) continue

      // Store in cache
      cache.set(domain, { buffer, contentType, timestamp: Date.now() })

      res.set('Content-Type', contentType)
      res.set('X-Cache', 'MISS')
      res.set('X-Source', source.label)
      return res.send(buffer)
    } catch {
      // Try next source
      continue
    }
  }

  // All sources failed
  res.status(404).json({ error: 'Favicon not found' })
})

// Periodically clean expired cache entries
setInterval(() => {
  const now = Date.now()
  for (const [key, val] of cache) {
    if (now - val.timestamp >= CACHE_TTL) {
      cache.delete(key)
    }
  }
}, 60 * 60 * 1000) // Every hour

export default router
