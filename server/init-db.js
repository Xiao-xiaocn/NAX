import mysql from 'mysql2/promise'
import { readFileSync, existsSync } from 'fs'
import { execSync } from 'child_process'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// Load .env file manually
function loadEnv() {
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
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (!process.env[key]) {
      process.env[key] = value
    }
  }
}

loadEnv()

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
  const password = process.env.DB_PASSWORD
  if (!password) {
    console.error('ERROR: DB_PASSWORD not set. Create a .env file (see .env.example)')
    process.exit(1)
  }

  let host = process.env.DB_HOST || '127.0.0.1'

  // Auto-detect WSL IP on Windows
  if ((host === '127.0.0.1' || host === 'localhost') && process.platform === 'win32') {
    const wslIP = detectWslIP()
    if (wslIP) {
      console.log(`Detected WSL IP: ${wslIP}`)
      host = wslIP
    }
  }

  console.log(`Connecting to MySQL at ${host}:${process.env.DB_PORT || 3306}...`)

  const conn = await mysql.createConnection({
    host,
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password,
    multipleStatements: true,
  })

  console.log('✓ Connected to MySQL')
  console.log('Initializing nax_nav database...')

  const schemaPath = resolve(__dirname, 'schema.sql')
  const schema = readFileSync(schemaPath, 'utf-8')

  await conn.query(schema)
  console.log('✓ Database schema created successfully')

  // Verify tables
  const [tables] = await conn.query('SHOW TABLES FROM nax_nav')
  console.log('Tables created:')
  for (const row of tables) {
    const name = row[`Tables_in_nax_nav`]
    const [count] = await conn.query(`SELECT COUNT(*) AS c FROM nax_nav.\`${name}\``)
    console.log(`  • ${name} (${count[0].c} rows)`)
  }

  await conn.end()
  console.log('\n✅ Database initialization complete!')
}

main().catch((err) => {
  console.error('Database initialization failed:', err.message)
  process.exit(1)
})
