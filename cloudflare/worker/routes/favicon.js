/**
 * Favicon Proxy API Routes — Cloudflare Workers + D1 Edition
 * ──────────────────────────────────────────────────────────
 * Returns 302 redirects to favicon sources.
 * Reads favicon_priority from D1 settings (cached 1 min).
 * Three sources: direct, google, favicon-im.
 */

import { Hono } from 'hono'

const router = new Hono()

// Favicon sources registry — ordered list of URL builders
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

// Cached priority from DB (1 min TTL)
let cachedPriority = null
let priorityCacheTs = 0

/**
 * Load favicon source priority from D1 settings.
 */
async function getFaviconPriority(db) {
  if (cachedPriority && Date.now() - priorityCacheTs < 60_000) return cachedPriority
  try {
    const row = await db
      .prepare("SELECT setting_value FROM settings WHERE setting_key = 'favicon_priority'")
      .first()
    if (row && row.setting_value) {
      cachedPriority = JSON.parse(row.setting_value)
      priorityCacheTs = Date.now()
      return cachedPriority
    }
  } catch {
    // fall through
  }
  return ['google', 'direct', 'favicon-im']
}

// Validate domain — reject IPs, localhost, internal TLDs, port injection, slashes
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
 * Returns a 302 redirect to the highest-priority favicon source URL.
 * The browser fetches the image directly — no bandwidth consumed by our server.
 * Uses Cache-Control to let the browser cache the redirect for 24 hours.
 */
router.get('/:domain', async (c) => {
  const domain = c.req.param('domain')?.trim()
  if (!domain) {
    return c.json({ error: 'Domain is required' }, 400)
  }
  if (!validateDomain(domain)) {
    return c.json({ error: 'Invalid domain' }, 400)
  }

  const db = c.env.DB
  const priority = await getFaviconPriority(db)
  const source = priority[0]
  const url = SOURCES[source]?.url(domain)

  if (!url) {
    return c.json({ error: 'Unknown favicon source' }, 500)
  }

  // Set 24h cache header and redirect
  return new Response(null, {
    status: 302,
    headers: {
      'Location': url,
      'Cache-Control': 'public, max-age=86400',
    },
  })
})

export default router
