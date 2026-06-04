// ============================================================
// NAX v5 迁移 — 默认导航配置 + 用户自定义 + 权限例外
// 运行: node server/migrate-v5.js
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

    // ── 1. Add hide_default_nav column ──
    try {
      await connection.query(
        "ALTER TABLE users ADD COLUMN hide_default_nav TINYINT(1) NOT NULL DEFAULT 0 AFTER can_delete_links"
      )
      console.log('✅ 添加列: users.hide_default_nav')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭ 列已存在: users.hide_default_nav')
      } else {
        throw err
      }
    }

    // ── 2. Add can_customize column ──
    try {
      await connection.query(
        "ALTER TABLE users ADD COLUMN can_customize TINYINT(1) DEFAULT NULL AFTER hide_default_nav"
      )
      console.log('✅ 添加列: users.can_customize')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭ 列已存在: users.can_customize')
      } else {
        throw err
      }
    }

    // ── 3. Add user_customization_enabled setting ──
    await connection.query(
      `INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('user_customization_enabled', 'true')`
    )
    console.log('✅ 添加设置: user_customization_enabled')

    // ── Verify ──
    console.log('\n📋 验证:')

    const [cols] = await connection.query(
      "SELECT COLUMN_NAME, COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('hide_default_nav', 'can_customize')",
      [DB_NAME]
    )
    for (const c of cols) {
      console.log(`  users.${c.COLUMN_NAME} — ${c.COLUMN_TYPE}`)
    }

    const [settings] = await connection.query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key = 'user_customization_enabled'"
    )
    if (settings.length > 0) {
      console.log(`  settings.user_customization_enabled = ${settings[0].setting_value}`)
    }

    console.log('\n🎉 迁移 v5 完成！')
  } catch (err) {
    console.error('❌ 迁移失败:', err.message)
    process.exit(1)
  } finally {
    if (connection) await connection.end()
  }
}

migrate()
