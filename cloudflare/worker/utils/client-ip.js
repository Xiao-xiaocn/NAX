/**
 * Client IP resolution utility for Cloudflare Workers.
 * ──────────────────────────────────────────────────
 *
 * PRIORITY (verified against live Cloudflare Workers behavior):
 *   1. request.cf.clientIp — Workers runtime (currently null in production;
 *      included for future compatibility)
 *   2. X-Forwarded-For  first non-private entry — the ONLY correct source
 *      when a custom domain routes through Cloudflare's proxy to a Worker.
 *      Cloudflare sets this to the real client IP before forwarding.
 *   3. CF-Connecting-IP — correct for direct workers.dev access, but returns
 *      Cloudflare's OWN IPv6 edge address (e.g. 2a06:98c0:3600::103) when
 *      traffic enters via a proxied custom domain → Worker route.
 *   4. True-Client-IP — Akamai / CloudFront / enterprise CDNs
 *   5. X-Real-IP — nginx / reverse proxies (filter private IPs)
 *
 * BACKGROUND (from live debugging 2025-06-15):
 *   - cf.clientIp is null (not populated) with compatibility_date "2025-06-13"
 *   - Custom domain (nav.xgoto.tech proxied → Worker route):
 *       CF-Connecting-IP = Cloudflare's own IPv6 (2a06:98c0:3600::103) ← WRONG
 *       X-Forwarded-For   = real client IPv4 (154.12.176.154)         ← CORRECT
 *   - workers.dev direct:
 *       CF-Connecting-IP = real client IP                             ← CORRECT
 *       X-Forwarded-For   = null
 */

/**
 * Get the real client IP from a Hono context.
 * @param {import('hono').Context} c - Hono request context
 * @returns {string} The client IP, or empty string if not determinable
 */
export function getClientIP(c) {
  // 1. request.cf.clientIp (Workers runtime — not currently populated but try anyway)
  try {
    const cf = c.req.raw?.cf
    if (cf?.clientIp) return cf.clientIp
  } catch { /* .cf may not exist outside Cloudflare */ }

  // 2. X-Forwarded-For — first non-private entry
  //    When a custom domain routes through Cloudflare proxy → Worker,
  //    Cloudflare sets X-Forwarded-For to the real client IP.  This is the
  //    ONLY correct source for custom-domain deployments (orange-cloud).
  const forwarded =
    c.req.header('X-Forwarded-For') || c.req.header('x-forwarded-for')
  if (forwarded) {
    const entries = forwarded.split(',').map(s => s.trim()).filter(Boolean)
    for (const ip of entries) {
      if (ip && !isPrivateOrLocalIP(ip)) return ip
    }
    return entries[0] || ''
  }

  // 3. CF-Connecting-IP (correct for workers.dev direct, wrong for custom domains)
  const cfIP =
    c.req.header('CF-Connecting-IP') ||
    c.req.header('cf-connecting-ip') ||
    c.req.header('Cf-Connecting-Ip')
  if (cfIP) return cfIP.trim()

  // 4. True-Client-IP (Akamai, CloudFront, enterprise CDNs)
  const trueClientIP = c.req.header('True-Client-IP') || c.req.header('true-client-ip')
  if (trueClientIP && !isPrivateOrLocalIP(trueClientIP)) return trueClientIP.trim()

  // 5. X-Real-IP (nginx / reverse proxies — skip private/local IPs)
  const realIp = c.req.header('X-Real-IP') || c.req.header('x-real-ip')
  if (realIp && !isPrivateOrLocalIP(realIp)) return realIp.trim()

  return ''
}

/**
 * Check if an IP is private (RFC 1918, loopback, link-local) or localhost.
 */
function isPrivateOrLocalIP(ip) {
  const clean = ip.replace(/^\[?::ffff:(.*?)\]?$/i, '$1')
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
