import express from 'express'
import { config } from './env.js'
import cors from 'cors'
import { existsSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import authRoutes from './routes/auth.js'
import clickRoutes from './routes/clicks.js'
import adminRoutes from './routes/admin.js'
import navDataRoutes from './routes/nav-data.js'
import faviconRoutes from './routes/favicon.js'
import aiRoutes from './routes/ai.js'
import backupRoutes from './routes/backup.js'
import { requireSuperAdmin } from './middleware/auth.js'
import { backfillCountries } from './services/geoip.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const app = express()
const PORT = config.port

// Trust reverse proxy (nginx/1Panel/frp) so req.ip reads X-Forwarded-For
// Default: trust loopback only (same-host nginx). Set TRUST_PROXY=1 for a
// Docker/proxy hop, 2 for two hops, or 0/false when directly exposed.
if (config.trustProxy !== undefined) {
  app.set('trust proxy', config.trustProxy)
} else {
  app.set('trust proxy', 'loopback')
}

app.disable('x-powered-by')

// ── Basic security headers ────────────────────────
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  next()
})

// ── Middleware ────────────────────────────────────

// CORS: use env CORS_ORIGINS if set, otherwise default to localhost dev origins
// Supports wildcard patterns: "*.example.com" matches any subdomain on any protocol/port
const corsOrigins = (config.corsOrigins || [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',   // Vite preview
]).map(o => {
  if (typeof o === 'string' && o.startsWith('*.')) {
    // Wildcard domain → RegExp matching any protocol://<subdomain>.domain<:port>
    const domain = o.slice(2).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`^https?://([^/]*\\.)?${domain}(:\\d+)?$`)
  }
  return o
})
app.use(cors({
  origin: corsOrigins,
  credentials: true,
}))

// 全站恢复需要更大的请求体；先鉴权再解析，其他接口维持默认 100kb 上限
app.use('/api/admin/backup/restore', requireSuperAdmin, express.json({ limit: '25mb' }))
app.use(express.json())

// ── CSRF 纵深防护：校验状态变更请求的 Origin 头 ──
// Bearer token 架构已从根本免疫传统 CSRF，此中间件作为低成本的第二层防线。
// 仅检查浏览器发起的跨域 POST/PUT/DELETE/PATCH 请求。
const MUTATION_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH'])

/** 检查 Origin 是否为本地地址（始终放行，CSRF 无法从本地发起） */
function isLocalhostOrigin(origin) {
  try {
    const host = new URL(origin).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.startsWith('192.168.')
  } catch {
    return false
  }
}

/** 同源请求始终放行（Origin 与当前 Host 一致） */
function isSameOrigin(origin, req) {
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

app.use((req, res, next) => {
  if (!MUTATION_METHODS.has(req.method)) return next()

  const origin = req.headers.origin
  // 没有 Origin 头的请求（同源、非浏览器客户端如 curl）→ 放行
  if (!origin) return next()

  // 本地地址、同源请求始终放行
  if (isLocalhostOrigin(origin) || isSameOrigin(origin, req)) return next()

  // 检查 Origin 是否在白名单中
  const allowed = corsOrigins.some(o => {
    if (typeof o === 'string') return o === origin
    if (o instanceof RegExp) return o.test(origin)
    return false
  })
  if (!allowed) {
    console.warn(`[csrf] 拦截来自非法来源的 ${req.method} 请求: origin=${origin}`)
    return res.status(403).json({ error: '请求来源不被允许' })
  }

  next()
})

// Request logging
app.use((req, _res, next) => {
  const ts = new Date().toISOString().slice(11, 19)
  console.log(`[${ts}] ${req.method} ${req.url}`)
  next()
})

// ── Routes ────────────────────────────────────────

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

app.use('/api/auth', authRoutes)
app.use('/api/clicks', clickRoutes)
app.use('/api/admin/backup', backupRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api/nav', navDataRoutes)
app.use('/api/favicon', faviconRoutes)
app.use('/api/ai', aiRoutes)

// ── Static frontend (production) ──────────────────

const distPath = resolve(__dirname, '..', 'dist')
if (config.isProduction && existsSync(distPath)) {
  app.use(express.static(distPath, {
    maxAge: '7d',
    setHeaders(res, filePath) {
      // Immutable hashed assets
      if (filePath.match(/\.(js|css|woff2?|ttf|svg|png|jpg|webp|ico)(\?|$)/)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      }
    },
  }))

  // SPA fallback — serve index.html for all non-API routes
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next()
    res.sendFile(resolve(distPath, 'index.html'))
  })

  console.log(`  [static] serving dist/ → ${distPath}`)
}

// ── Error handler ─────────────────────────────────

app.use((err, _req, res, _next) => {
  console.error('[unhandled]', err)
  res.status(500).json({ error: '服务器内部错误' })
})

// ── Start ─────────────────────────────────────────

const HOST = process.env.BIND_HOST || '0.0.0.0'
const NODE_ENV_SET = !!process.env.NODE_ENV  // explicitly set vs using default

app.listen(PORT, HOST, () => {
  const dbEngine = { mysql: 'MySQL', postgres: 'PostgreSQL', sqlite: 'SQLite' }[config.db.client] || config.db.client
  const dbTarget = config.db.client === 'sqlite'
    ? config.db.file
    : `${config.db.host}:${config.db.port}/${config.db.database}`
  const dbLine = `  ║  ${dbEngine} → ${dbTarget}`

  const lines = [
    ['', ''],
    ['  ╔══════════════════════════════════════════╗', ''],
    ['  ║  ⚡ NAX API Server                       ║', ''],
    [`  ║  http://${HOST}:${PORT}${' '.repeat(Math.max(0, 38 - String(PORT).length - HOST.length - 7))}║`, ''],
    [`${dbLine.padEnd(44)}║`, ''],
    ['  ╚══════════════════════════════════════════╝', ''],
    ['', ''],
  ]
  lines.forEach(([line]) => console.log(line))

  // ── Mode banner ──
  if (config.isProduction) {
    console.log('  🏭  运行模式: production  (静态文件 ✓   邮件发送 ✓   调试 ✗)')
  } else {
    console.log('  🛠️   运行模式: development (静态文件 ✗   邮件发送 ✗   调试 ✓)')
    if (!NODE_ENV_SET) {
      console.warn('  ╔══════════════════════════════════════════╗')
      console.warn('  ║  ⚠  NODE_ENV 未设置，默认使用 development  ║')
      console.warn('  ║  部署到服务器前请设置 NODE_ENV=production  ║')
      console.warn('  ╚══════════════════════════════════════════╝')
    }
  }
  console.log('')

  // Default JWT secret: warn in dev, refuse to start in production
  if (config.isDefaultJwtSecret) {
    if (config.isProduction) {
      console.error('')
      console.error('  ╔══════════════════════════════════════════╗')
      console.error('  ║  ❌ SECURITY ERROR — 服务器拒绝启动     ║')
      console.error('  ║  JWT_SECRET 使用了默认值。生产环境下    ║')
      console.error('  ║  必须在 .env 中设置 JWT_SECRET 环境变量  ║')
      console.error('  ╚══════════════════════════════════════════╝')
      console.error('')
      process.exit(1)
    }
    console.warn('  ╔══════════════════════════════════════════╗')
    console.warn('  ║  ⚠  SECURITY WARNING                     ║')
    console.warn('  ║  JWT_SECRET is using the default value.  ║')
    console.warn('  ║  Set JWT_SECRET in .env for production.  ║')
    console.warn('  ╚══════════════════════════════════════════╝')
    console.log('')
  }

  // ── Automatic IP geolocation backfill ──
  // Resolves unresolved click IPs; manual admin action is no longer needed.
  let backfillRunning = false
  async function runBackfill() {
    if (backfillRunning) return
    backfillRunning = true
    try {
      const result = await backfillCountries(30)
      if (result.resolved > 0) {
        console.log(`[geoip] 自动补全 ${result.resolved}/${result.total} 个IP归属地`)
      }
    } catch (err) {
      console.error('[geoip] 自动补全失败:', err.message)
    } finally {
      backfillRunning = false
    }
  }

  const initialBackfill = setTimeout(runBackfill, 15_000)
  initialBackfill.unref?.()
  const geoInterval = setInterval(runBackfill, 10 * 60_000)
  geoInterval.unref?.()
})
