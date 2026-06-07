import { Router } from 'express'
import pool from '../db.js'

const router = Router()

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
router.get('/:domain', async (req, res) => {
  const domain = req.params.domain?.trim()
  if (!domain) {
    return res.status(400).json({ error: 'Domain is required' })
  }
  if (!validateDomain(domain)) {
    return res.status(400).json({ error: 'Invalid domain' })
  }

  const priority = await getFaviconPriority()
  const source = priority[0]
  const url = SOURCES[source]?.url(domain)

  if (!url) {
    return res.status(500).json({ error: 'Unknown favicon source' })
  }

  res.set('Cache-Control', 'public, max-age=86400')
  res.redirect(302, url)
})

export default router
