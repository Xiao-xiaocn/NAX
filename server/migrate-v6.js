// ============================================================
// NAX v6 迁移 — 链接审核系统 + 悬停提示用户偏好
// 运行: node server/migrate-v6.js
// ============================================================

import mysql from 'mysql2/promise'
import fs from 'fs'
import path from 'path'
import { execSync } from 'child_process'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Load .env manually
function loadEnv() {
  const envPath = path.resolve(__dirname, '..', '.env')
  if (!fs.existsSync(envPath)) {
    console.warn('⚠ 未找到 .env 文件，使用默认配置')
    return
  }
  const lines = fs.readFileSync(envPath, 'utf-8').split('\n')
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    const key = trimmed.slice(0, eqIdx).trim()
    const value = trimmed.slice(eqIdx + 1).trim()
    if (!process.env[key]) process.env[key] = value
  }
}
loadEnv()

const DB_HOST = process.env.DB_HOST || '127.0.0.1'
const DB_PORT = parseInt(process.env.DB_PORT || '3306', 10)
const DB_USER = process.env.DB_USER || 'root'
const DB_PASSWORD = process.env.DB_PASSWORD || ''
const DB_NAME = process.env.DB_NAME || 'nax_nav'

// Auto-detect WSL2 IP on Windows
function resolveHost(host) {
  if (process.platform !== 'win32') return host
  if (host !== 'localhost' && host !== '127.0.0.1') return host
  try {
    const out = execSync('wsl hostname -I', { encoding: 'utf-8', timeout: 3000 }).trim()
    if (out && /^\d/.test(out)) return out.split(' ')[0]
  } catch { /* fall through */ }
  return host
}

async function migrate() {
  const host = resolveHost(DB_HOST)
  console.log(`🔗 连接到 MySQL: ${host}:${DB_PORT}/${DB_NAME}`)

  let connection
  try {
    connection = await mysql.createConnection({
      host,
      port: DB_PORT,
      user: DB_USER,
      password: DB_PASSWORD,
      database: DB_NAME,
    })
    console.log('✅ 已连接\n')

    // ── 1. Add review_status column to nav_links ──
    try {
      await connection.query(
        "ALTER TABLE nav_links ADD COLUMN review_status ENUM('pending','approved','rejected','banned') NOT NULL DEFAULT 'pending' AFTER is_public"
      )
      console.log('✅ 添加列: nav_links.review_status')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭ 列已存在: nav_links.review_status')
      } else {
        throw err
      }
    }

    // ── 2. Add review_reason column ──
    try {
      await connection.query(
        "ALTER TABLE nav_links ADD COLUMN review_reason VARCHAR(500) DEFAULT NULL AFTER review_status"
      )
      console.log('✅ 添加列: nav_links.review_reason')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭ 列已存在: nav_links.review_reason')
      } else {
        throw err
      }
    }

    // ── 3. Add reviewed_by column ──
    try {
      await connection.query(
        "ALTER TABLE nav_links ADD COLUMN reviewed_by INT UNSIGNED DEFAULT NULL AFTER review_reason"
      )
      console.log('✅ 添加列: nav_links.reviewed_by')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭ 列已存在: nav_links.reviewed_by')
      } else {
        throw err
      }
    }

    // ── 4. Add reviewed_at column ──
    try {
      await connection.query(
        "ALTER TABLE nav_links ADD COLUMN reviewed_at DATETIME DEFAULT NULL AFTER reviewed_by"
      )
      console.log('✅ 添加列: nav_links.reviewed_at')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭ 列已存在: nav_links.reviewed_at')
      } else {
        throw err
      }
    }

    // ── 5. Add hover_enabled column to users ──
    try {
      await connection.query(
        "ALTER TABLE users ADD COLUMN hover_enabled TINYINT(1) NOT NULL DEFAULT 1 AFTER can_customize"
      )
      console.log('✅ 添加列: users.hover_enabled')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭ 列已存在: users.hover_enabled')
      } else {
        throw err
      }
    }

    // ── 6. Add hover_delay column to users ──
    try {
      await connection.query(
        "ALTER TABLE users ADD COLUMN hover_delay INT UNSIGNED NOT NULL DEFAULT 500 AFTER hover_enabled"
      )
      console.log('✅ 添加列: users.hover_delay')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭ 列已存在: users.hover_delay')
      } else {
        throw err
      }
    }

    // ── 7. Set existing system links (user_id IS NULL) to 'approved' ──
    const [result] = await connection.query(
      "UPDATE nav_links SET review_status = 'approved' WHERE user_id IS NULL AND review_status = 'pending'"
    )
    console.log(`✅ 已批准 ${result.changedRows || result.affectedRows || 0} 个系统默认链接`)

    // ── 8. Add review_status index ──
    try {
      await connection.query(
        "ALTER TABLE nav_links ADD INDEX idx_review_status (review_status)"
      )
      console.log('✅ 添加索引: nav_links.idx_review_status')
    } catch (err) {
      if (err.code === 'ER_DUP_KEYNAME') {
        console.log('⏭ 索引已存在: idx_review_status')
      } else {
        // Ignore other index errors
        console.log('⏭ 索引创建跳过:', err.message)
      }
    }

    // ── Verify ──
    console.log('\n📋 验证:')

    const [navCols] = await connection.query(
      "SELECT COLUMN_NAME, COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'nav_links' AND COLUMN_NAME IN ('review_status', 'review_reason', 'reviewed_by', 'reviewed_at')",
      [DB_NAME]
    )
    for (const c of navCols) {
      console.log(`  nav_links.${c.COLUMN_NAME} — ${c.COLUMN_TYPE}`)
    }

    const [userCols] = await connection.query(
      "SELECT COLUMN_NAME, COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('hover_enabled', 'hover_delay')",
      [DB_NAME]
    )
    for (const c of userCols) {
      console.log(`  users.${c.COLUMN_NAME} — ${c.COLUMN_TYPE}`)
    }

    console.log('\n🎉 迁移 v6 完成！')
  } catch (err) {
    console.error('❌ 迁移失败:', err.message)
    process.exit(1)
  } finally {
    if (connection) await connection.end()
  }
}

migrate()
