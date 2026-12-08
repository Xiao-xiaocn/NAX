/**
 * NAX 环境配置中心
 * ─────────────────────────────────────────────
 * .env 文件只在这里加载一次，所有模块从此处获取配置。
 *
 * 优先级：process.env（系统环境变量） > .env 文件 > 默认值
 * 这保证了 1Panel/PM2/Docker 等平台注入的环境变量优先于文件配置。
 */

import { readFileSync, existsSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// ── 加载 .env 文件（不覆盖已有的 process.env）───

function loadEnvFile() {
  const envPath = resolve(__dirname, '..', '.env')
  if (!existsSync(envPath)) return

  const content = readFileSync(envPath, 'utf-8')
  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue

    const key = trimmed.slice(0, eqIdx).trim()
    let value = trimmed.slice(eqIdx + 1).trim()

    // 去除引号
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }

    // 不覆盖系统环境变量（平台注入优先）
    if (!process.env[key]) {
      process.env[key] = value
    }
  }
}

loadEnvFile()

// ── 数据库类型（支持常见别名）──────────────────

function resolveDbClient() {
  const raw = (process.env.DB_CLIENT || process.env.DB_DIALECT || 'mysql').trim().toLowerCase()
  const aliases = {
    mariadb: 'mysql',
    mysql2: 'mysql',
    postgresql: 'postgres',
    pg: 'postgres',
    sqlite3: 'sqlite',
  }
  return aliases[raw] || raw
}

const DB_CLIENT = resolveDbClient()

// ── 类型化配置 ────────────────────────────────

export const config = {
  /** API 服务器端口 */
  port: parseInt(process.env.API_PORT || '3001', 10),

  /** 运行环境 */
  nodeEnv: process.env.NODE_ENV || 'development',
  get isProduction() { return this.nodeEnv === 'production' },
  get isDev() { return this.nodeEnv !== 'production' },

  /** 反向代理信任（1Panel/nginx/frp 部署应设为 true） */
  trustProxy: (() => {
    const v = process.env.TRUST_PROXY
    if (!v) return undefined // undefined → Express defaults
    if (v === '0' || v === 'false') return false
    return v === 'true' ? true : (isNaN(v) ? v : parseInt(v, 10))
  })(),

  /** CORS 允许的来源（逗号分隔，用于前后端分离部署） */
  corsOrigins: (() => {
    const raw = process.env.CORS_ORIGINS || ''
    if (!raw.trim()) return null  // null → 使用默认 localhost 列表
    return raw.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean)
  })(),

  /** JWT 签名密钥 */
  jwtSecret: process.env.JWT_SECRET || 'nax-jwt-secret-v2-7d2a9f1c',
  get isDefaultJwtSecret() { return !process.env.JWT_SECRET },

  /** 数据库（mysql | postgres | sqlite） */
  db: {
    client: DB_CLIENT,
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || (DB_CLIENT === 'postgres' ? '5432' : '3306'), 10),
    user: process.env.DB_USER || (DB_CLIENT === 'postgres' ? 'postgres' : 'root'),
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'nax_nav',
    /** SQLite 数据库文件路径（相对项目根目录或绝对路径） */
    file: process.env.DB_FILE || 'data/nax.db',
    /** 是否启用 TLS（MySQL / PostgreSQL 远程连接） */
    ssl: (process.env.DB_SSL || 'false') === 'true',
  },

  /** SMTP 邮件 */
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: (process.env.SMTP_SECURE || 'false') === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || '',
  },

  /** 邮件服务提供商（smtp | resend），DB 设置优先于环境变量 */
  mail: {
    provider: process.env.MAIL_PROVIDER || 'smtp',
    resendApiKey: process.env.RESEND_API_KEY || '',
    resendFrom: process.env.RESEND_FROM || '',
  },

  /** 站点品牌默认值（来自 .env，运行时可通过管理后台覆盖） */
  branding: {
    siteName: process.env.VITE_SITE_NAME || '极客全栈导航站',
    siteTagline: process.env.VITE_SITE_TAGLINE || '开发者高效资源索引',
    defaultTheme: process.env.VITE_DEFAULT_THEME || 'apple',
  },
}

// ── 快速访问（兼容旧代码）─────────────────────

/** 是否为生产环境 */
export const isProduction = config.isProduction

/** 数据库配置 */
export const dbConfig = config.db

/** SMTP 配置 */
export const smtpConfig = config.smtp

export default config
