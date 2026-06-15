/**
 * NAX Navigation — Cloudflare Workers + D1 Entry Point
 * ─────────────────────────────────────────────────────
 * Migrated from Express + MySQL to Hono + D1.
 *
 * Routes mounted under /api/*:
 *   /api/health        — Health check
 *   /api/auth/*        — Authentication (register, login, logout, verify, preferences)
 *   /api/clicks/*      — Click tracking & statistics
 *   /api/admin/*       — Admin dashboard (user mgmt, analytics, settings)
 *   /api/nav/*         — Navigation data CRUD
 *   /api/favicon/*     — Favicon proxy
 *   /api/ai/*          — AI autocomplete
 *
 * Non-API routes return a simple SPA fallback (index.html) or 404 for API-only mode.
 *
 * CORS: Supports wildcard domain patterns (e.g., "*.example.com" → RegExp)
 * CSRF: Origin validation for all state-changing requests (defense-in-depth)
 */

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { getClientIP } from './utils/client-ip.js'

// Route imports
import authRoutes from './routes/auth.js'
import clicksRoutes from './routes/clicks.js'
import adminRoutes from './routes/admin.js'
import navDataRoutes from './routes/nav-data.js'
import faviconRoutes from './routes/favicon.js'
import aiRoutes from './routes/ai.js'

// ── Application ─────────────────────────────────────

const app = new Hono()

// ── CORS Configuration ──────────────────────────────

/**
 * Parse CORS origins from env or use defaults.
 * Supports wildcard patterns: "*.example.com" matches any subdomain on any protocol/port.
 * Defaults to localhost:5173, 127.0.0.1:5173, localhost:4173.
 */
function getCorsOrigins(env) {
  const raw = (env && env.CORS_ORIGINS) || ''
  if (!raw.trim()) {
    // Default localhost dev origins
    return [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:4173',
    ]
  }

  return raw
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((o) => {
      if (o.startsWith('*.')) {
        // Wildcard domain → RegExp matching any protocol://<subdomain>.domain<:port>
        const domain = o.slice(2).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        return new RegExp(`^https?://([^/]*\\.)?${domain}(:\\d+)?$`)
      }
      return o
    })
}

// CORS middleware
app.use('*', async (c, next) => {
  const corsOrigins = getCorsOrigins(c.env)

  // Build a cors middleware with the resolved origins
  const corsMiddleware = cors({
    origin: (origin) => {
      // Allow requests with no origin (same-origin, non-browser clients)
      if (!origin) return origin

      // Check against allowed origins
      const allowed = corsOrigins.some((o) => {
        if (typeof o === 'string') return o === origin
        if (o instanceof RegExp) return o.test(origin)
        return false
      })

      if (allowed) return origin

      // For localhost/private IPs, also allow
      try {
        const host = new URL(origin).hostname
        if (
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === '[::1]' ||
          host.startsWith('192.168.')
        ) {
          return origin
        }
      } catch {
        // invalid origin
      }

      return null
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  })

  return corsMiddleware(c, next)
})

// ── CSRF Origin Validation ──────────────────────────
// Defense-in-depth: validates Origin header for state-changing requests.
// Bearer-token architecture is already immune to traditional CSRF,
// this is a low-cost second layer. Matches the original Express behavior.

const MUTATION_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH'])

function isLocalhostOrigin(origin) {
  try {
    const host = new URL(origin).hostname
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '[::1]' ||
      host.startsWith('192.168.')
    )
  } catch {
    return false
  }
}

app.use('*', async (c, next) => {
  if (!MUTATION_METHODS.has(c.req.method)) return next()

  const origin = c.req.header('Origin')
  // No Origin header → same-origin or non-browser client (curl, scripts) → allow
  if (!origin) return next()

  // Localhost/private IPs always allowed (CSRF cannot originate from local machine)
  if (isLocalhostOrigin(origin)) return next()

  // Check against CORS allowlist
  const corsOrigins = getCorsOrigins(c.env)
  const allowed = corsOrigins.some((o) => {
    if (typeof o === 'string') return o === origin
    if (o instanceof RegExp) return o.test(origin)
    return false
  })

  if (!allowed) {
    console.warn(`[csrf] 拦截来自非法来源的 ${c.req.method} 请求: origin=${origin}`)
    return c.json({ error: '请求来源不被允许' }, 403)
  }

  await next()
})

// ── Request Logging ─────────────────────────────────

app.use('*', async (c, next) => {
  const start = Date.now()
  await next()
  const ms = Date.now() - start
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${c.req.method} ${c.req.url} → ${c.res.status} (${ms}ms)`)
})

// ── IP Diagnostic (temporary) ───────────────────────
// Dumps all available IP sources to debug Cloudflare IP detection

app.get('/api/debug/ip', (c) => {
  const raw = c.req.raw
  let cfClientIp = null
  let cfObjectKeys = null
  try {
    cfClientIp = raw?.cf?.clientIp || null
    cfObjectKeys = raw?.cf ? Object.keys(raw.cf).join(', ') : null
  } catch (e) {
    cfClientIp = 'ERROR: ' + e.message
  }

  return c.json({
    'cf.clientIp': cfClientIp,
    'cf.keys': cfObjectKeys,
    'header.cf-connecting-ip': c.req.header('CF-Connecting-IP') || c.req.header('cf-connecting-ip') || null,
    'header.true-client-ip': c.req.header('True-Client-IP') || c.req.header('true-client-ip') || null,
    'header.x-real-ip': c.req.header('X-Real-IP') || c.req.header('x-real-ip') || null,
    'header.x-forwarded-for': c.req.header('X-Forwarded-For') || c.req.header('x-forwarded-for') || null,
    'header.x-forwarded-for-raw-all': c.req.raw?.headers?.get('x-forwarded-for') || c.req.raw?.headers?.get('X-Forwarded-For') || null,
    resolved: getClientIP(c),
  })
})

// ── Health Check ────────────────────────────────────

app.get('/api/health', (c) => {
  return c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    platform: 'cloudflare-workers',
  })
})

// ── Mount Route Groups ──────────────────────────────

app.route('/api/auth', authRoutes)
app.route('/api/clicks', clicksRoutes)
app.route('/api/admin', adminRoutes)
app.route('/api/nav', navDataRoutes)
app.route('/api/favicon', faviconRoutes)
app.route('/api/ai', aiRoutes)

// ── SPA Fallback / 404 ──────────────────────────────
// For API-only deployment, return 404 for non-API routes.
// For full-stack deployment, serve the static frontend.

app.all('*', (c) => {
  const url = new URL(c.req.url)

  // If it's an API route that wasn't matched, return 404 JSON
  if (url.pathname.startsWith('/api/')) {
    return c.json({ error: '接口不存在' }, 404)
  }

  // For non-API routes, either serve static assets or return 404
  // In production with static assets, the Pages deployment handles this.
  // Here we return a simple message.
  return c.json(
    {
      error: 'Not Found',
      message: 'This is an API-only deployment. The frontend is served separately.',
    },
    404
  )
})

// ── Error Handler ───────────────────────────────────

app.onError((err, c) => {
  console.error('[unhandled]', err)
  return c.json({ error: '服务器内部错误' }, 500)
})

export default app
