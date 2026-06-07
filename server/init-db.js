import mysql from 'mysql2/promise'
import { readFileSync } from 'fs'
import { execSync } from 'child_process'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { config } from './env.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

/**
 * Try to detect WSL IP for Windows → WSL2 connections.
 */
function detectWslIP() {
  try {
    const out = execSync('wsl -e bash -c "hostname -I 2>/dev/null"', {
      timeout: 5000,
      encoding: 'utf-8',
      windowsHide: true,
    })
    const ip = out.trim().split(/\s+/)[0]
    if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip
  } catch { /* ignore */ }
  return null
}

async function main() {
  const password = config.db.password
  if (!password) {
    console.error('ERROR: DB_PASSWORD not set. Create a .env file or set environment variable.')
    process.exit(1)
  }

  let host = config.db.host

  // Auto-detect WSL IP on Windows
  if ((host === '127.0.0.1' || host === 'localhost') && process.platform === 'win32') {
    const wslIP = detectWslIP()
    if (wslIP) {
      console.log(`Detected WSL IP: ${wslIP}`)
      host = wslIP
    }
  }

  console.log(`Connecting to MySQL at ${host}:${config.db.port}...`)

  const conn = await mysql.createConnection({
    host,
    port: config.db.port,
    user: config.db.user,
    password,
    multipleStatements: true,
  })

  console.log('✓ Connected to MySQL')

  const dbName = config.db.database
  console.log(`Creating database \`${dbName}\` (if not exists)...`)

  // 动态创建数据库（名称来自 .env 或环境变量）
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  )
  console.log(`✓ Database \`${dbName}\` ready`)

  // 选择数据库并建表
  await conn.query(`USE \`${dbName}\``)

  const schemaPath = resolve(__dirname, 'schema.sql')
  const schema = readFileSync(schemaPath, 'utf-8')

  await conn.query(schema)
  console.log('✓ Database schema created successfully')

  // Verify tables
  const [tables] = await conn.query(`SHOW TABLES FROM \`${dbName}\``)
  console.log('Tables created:')
  for (const row of tables) {
    const name = row[`Tables_in_${dbName}`]
    const [count] = await conn.query(`SELECT COUNT(*) AS c FROM \`${dbName}\`.\`${name}\``)
    console.log(`  • ${name} (${count[0].c} rows)`)
  }

  await conn.end()
  console.log('\n✅ Database initialization complete!')
}

main().catch((err) => {
  console.error('Database initialization failed:', err.message)
  process.exit(1)
})
