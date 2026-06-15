/**
 * Client IP resolution utility for Cloudflare Workers.
 * ──────────────────────────────────────────────────
 * Uses the Workers runtime's request.cf.clientIp (most reliable),
 * with header-based fallbacks for non-Cloudflare environments.
 *
 * Priority:
 *   1. request.cf.clientIp — Cloudflare Workers runtime (trusted, never spoofed)
 *   2. CF-Connecting-IP header — set by Cloudflare to origin (also trusted)
 *   3. True-Client-IP header — set by some CDNs/load balancers
 *   4. X-Real-IP header — set by nginx/reverse proxies (skip private IPs)
 *   5. X-Forwarded-For header — first non-private entry
 *   6. Empty string — unknown
 */

/**
 * Get the real client IP from a Hono context.
 *
 * In Cloudflare Workers, the ONLY way to get the true client IP
 * behind the Cloudflare proxy is `c.req.raw.cf.clientIp`. The
 * `cf-connecting-ip` header is also available but less direct.
 *
 * @param {import('hono').Context} c - Hono request context
 * @returns {string} The client IP, or empty string if not determinable
 */
export function getClientIP(c) {
  // 1. Cloudflare Workers runtime — the most reliable source
  try {
    const cf = c.req.raw?.cf
    if (cf?.clientIp) return cf.clientIp
  } catch {
    // .cf may not exist in non-Cloudflare runtimes (e.g., local dev with wrangler)
  }

  // 2. CF-Connecting-IP header (Cloudflare sets this for origin servers & Workers)
  const cfIP =
    c.req.header('CF-Connecting-IP') ||
    c.req.header('cf-connecting-ip') ||
    c.req.header('Cf-Connecting-Ip')
  if (cfIP) return cfIP.trim()

  // 3. True-Client-IP (Akamai, CloudFront, some CDNs)
  const trueClientIP = c.req.header('True-Client-IP') || c.req.header('true-client-ip')
  if (trueClientIP && !isPrivateOrLocalIP(trueClientIP)) return trueClientIP.trim()

  // 4. X-Real-IP (nginx, reverse proxies — skip private/local IPs)
  const realIp = c.req.header('X-Real-IP') || c.req.header('x-real-ip')
  if (realIp && !isPrivateOrLocalIP(realIp)) return realIp.trim()

  // 5. X-Forwarded-For — first non-private entry (leftmost = original client)
  const forwarded =
    c.req.header('X-Forwarded-For') || c.req.header('x-forwarded-for')
  if (forwarded) {
    const entries = forwarded.split(',').map((s) => s.trim()).filter(Boolean)
    for (const ip of entries) {
      if (ip && !isPrivateOrLocalIP(ip)) return ip
    }
    // All entries are private/local — return the first anyway
    return entries[0] || ''
  }

  return ''
}

/**
 * Check if an IP is private (RFC 1918, loopback, link-local) or localhost.
 * Does NOT filter out Cloudflare IPs or proxy IPs — those are handled by priority.
 */
function isPrivateOrLocalIP(ip) {
  const clean = ip.replace(/^\[?::ffff:(.*?)\]?$/i, '$1') // Normalize ::ffff: prefix
  if (!clean) return true

  // Localhost
  if (clean === '127.0.0.1' || clean === '::1' || clean === 'localhost') return true

  // Link-local
  if (clean.startsWith('169.254.')) return true

  // RFC 1918 private ranges
  if (clean.startsWith('10.')) return true
  if (clean.startsWith('172.')) {
    const second = parseInt(clean.split('.')[1], 10)
    if (second >= 16 && second <= 31) return true
  }
  if (clean.startsWith('192.168.')) return true

  // IPv6 unique local (fc00::/7) and link-local (fe80::/10)
  if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true

  return false
}
