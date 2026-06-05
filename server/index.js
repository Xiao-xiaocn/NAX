import { readFileSync, existsSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// Load .env (before any other imports)
{
  const envPath = resolve(__dirname, '..', '.env')
  if (existsSync(envPath)) {
    const content = readFileSync(envPath, 'utf-8')
    for (const line of content.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx === -1) continue
      const key = trimmed.slice(0, eqIdx).trim()
      let value = trimmed.slice(eqIdx + 1).trim()
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1)
      }
      if (!process.env[key]) process.env[key] = value
    }
  }
}

import express from 'express'
import cors from 'cors'
import authRoutes from './routes/auth.js'
import clickRoutes from './routes/clicks.js'
import adminRoutes from './routes/admin.js'
import navDataRoutes from './routes/nav-data.js'
import faviconRoutes from './routes/favicon.js'
import aiRoutes from './routes/ai.js'

const app = express()
const PORT = parseInt(process.env.API_PORT || '3001', 10)

// Trust reverse proxy (nginx/frp) so req.ip reads X-Forwarded-For
// Set TRUST_PROXY=0 in .env to disable
const trustProxySetting = process.env.TRUST_PROXY
if (trustProxySetting === '0' || trustProxySetting === 'false') {
  app.set('trust proxy', false)
} else {
  const val = trustProxySetting || 'true'
  // Express accepts: true, number string, or IP. Parse number strings.
  app.set('trust proxy', val === 'true' ? true : isNaN(val) ? val : parseInt(val, 10))
}

// ── Middleware ────────────────────────────────────

app.use(cors({
  origin: [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',   // Vite preview
  ],
  credentials: true,
}))

app.use(express.json())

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
app.use('/api/admin', adminRoutes)
app.use('/api/nav', navDataRoutes)
app.use('/api/favicon', faviconRoutes)
app.use('/api/ai', aiRoutes)

// ── Error handler ─────────────────────────────────

app.use((err, _req, res, _next) => {
  console.error('[unhandled]', err)
  res.status(500).json({ error: '服务器内部错误' })
})

// ── Start ─────────────────────────────────────────

app.listen(PORT, '0.0.0.0', () => {
  console.log('')
  console.log('  ╔══════════════════════════════════════════╗')
  console.log('  ║  ⚡ NAX API Server                       ║')
  console.log(`  ║  http://0.0.0.0:${PORT}                      ║`)
  console.log('  ║  MySQL → nax_nav                         ║')
  console.log('  ╚══════════════════════════════════════════╝')
  console.log('')
})
