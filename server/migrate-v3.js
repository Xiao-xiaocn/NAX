// ═══════════════════════════════════════════════════════════════
// NAX Migration v3 — Per-link tracking + leaderboard settings
// ═══════════════════════════════════════════════════════════════
// Adds:
//   1. user_id column to clicks (for logged-in user tracking)
//   2. settings table (for leaderboard visibility toggle)
//
// Usage: node server/migrate-v3.js
// ═══════════════════════════════════════════════════════════════

import mysql from 'mysql2/promise'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// ── Load .env ──────────────────────────────────────────
function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env')
  if (!fs.existsSync(envPath)) {
    console.error('[migrate-v3] 缺少 .env 文件')
    process.exit(1)
  }
  const lines = fs.readFileSync(envPath, 'utf8').split('\n')
  const env = {}
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim()
  }
  return env
}

const env = loadEnv()

// WSL2 auto-detect
let host = env.DB_HOST || '127.0.0.1'
if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
  try {
    const { execSync } = await import('child_process')
    const wslIP = execSync('wsl -e bash -c "ip addr show eth0 2>/dev/null | grep -oP \'inet \\K[\\d.]+\'"', { encoding: 'utf8', timeout: 5000 }).trim()
    if (wslIP && /^\d+\.\d+\.\d+\.\d+$/.test(wslIP)) {
      host = wslIP
      console.log(`[migrate-v3] 检测到 WSL2 IP: ${host}`)
    }
  } catch { /* use default */ }
}

async function migrate() {
  const conn = await mysql.createConnection({
    host,
    port: parseInt(env.DB_PORT || '3306', 10),
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'nax_nav',
    multipleStatements: true,
  })

  console.log('[migrate-v3] 已连接数据库')

  // 1. Add user_id to clicks
  try {
    await conn.query('ALTER TABLE clicks ADD COLUMN user_id INT UNSIGNED DEFAULT NULL AFTER link_id')
    console.log('[migrate-v3] ✓ 已添加 clicks.user_id 列')
  } catch (err) {
    if (err.code === 'ER_DUP_FIELDNAME') {
      console.log('[migrate-v3] ⚠ clicks.user_id 列已存在，跳过')
    } else {
      throw err
    }
  }

  try {
    await conn.query('ALTER TABLE clicks ADD INDEX idx_user_id (user_id)')
    console.log('[migrate-v3] ✓ 已添加 idx_user_id 索引')
  } catch (err) {
    if (err.code === 'ER_DUP_KEYNAME') {
      console.log('[migrate-v3] ⚠ idx_user_id 索引已存在，跳过')
    } else {
      console.warn('[migrate-v3] 添加索引失败:', err.message)
    }
  }

  try {
    await conn.query(
      'ALTER TABLE clicks ADD CONSTRAINT fk_clicks_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL'
    )
    console.log('[migrate-v3] ✓ 已添加 fk_clicks_user 外键')
  } catch (err) {
    if (err.code === 'ER_FK_DUP_NAME' || err.code === 'ER_CANNOT_ADD_FOREIGN') {
      console.log('[migrate-v3] ⚠ fk_clicks_user 外键已存在，跳过')
    } else {
      console.warn('[migrate-v3] 添加外键失败:', err.message)
    }
  }

  // 2. Create settings table
  try {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS settings (
        setting_key   VARCHAR(100) NOT NULL PRIMARY KEY,
        setting_value TEXT         NOT NULL,
        updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    console.log('[migrate-v3] ✓ settings 表已创建')
  } catch (err) {
    throw err
  }

  // Insert defaults
  await conn.query(
    `INSERT IGNORE INTO settings (setting_key, setting_value) VALUES (?, ?)`,
    ['leaderboard_visibility', 'public']
  )
  console.log('[migrate-v3] ✓ 已设置默认 leaderboard_visibility = public')

  await conn.end()
  console.log('[migrate-v3] ✅ 迁移完成')
}

migrate().catch(err => {
  console.error('[migrate-v3] ❌ 迁移失败:', err)
  process.exit(1)
})
