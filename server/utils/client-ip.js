import net from 'net'

/**
 * Get the real client IP from Express.
 *
 * Express resolves the proxy chain according to the `trust proxy` setting,
 * so `req.ip` is already the correct client address. We intentionally do NOT
 * parse X-Forwarded-For / X-Real-IP manually — doing so allows clients to
 * spoof their IP when the app is directly exposed.
 */
export function getClientIP(req) {
  let ip = (req.ip || req.socket?.remoteAddress || '').trim()

  // IPv4-mapped IPv6 (::ffff:1.2.3.4) → 1.2.3.4
  if (ip.startsWith('::ffff:')) ip = ip.slice(7)

  // Strip IPv6 zone identifier (fe80::1%eth0)
  const zoneIdx = ip.indexOf('%')
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx)

  return net.isIP(ip) ? ip : ''
}
