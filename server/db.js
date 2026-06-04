import mysql from 'mysql2/promise'
import { readFileSync, existsSync } from 'fs'
import { execSync } from 'child_process'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// Load .env file manually (no dependency needed)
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
 * Try to detect the WSL IP address (for Windows → WSL2 MySQL connections).
 * Returns the WSL VM IP, or null if WSL is not available.
 */
function detectWslIP() {
  try {
    const out = execSync('wsl -e bash -c "hostname -I 2>/dev/null"', {
      timeout: 5000,
      encoding: 'utf-8',
      windowsHide: true,
    })
    const ip = out.trim().split(/\s+/)[0]
    // Validate IPv4 format
    if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
      return ip
    }
  } catch {
    // WSL not available or timed out
  }
  return null
}

function getDbConfig() {
  const host = process.env.DB_HOST || '127.0.0.1'

  // If host is localhost/127.0.0.1 and we're on Windows, try WSL IP
  if ((host === '127.0.0.1' || host === 'localhost') && process.platform === 'win32') {
    const wslIP = detectWslIP()
    if (wslIP) {
      console.log(`[db] Detected WSL IP: ${wslIP}`)
      return {
        host: wslIP,
        port: parseInt(process.env.DB_PORT || '3306', 10),
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'nax_nav',
        waitForConnections: true,
        connectionLimit: 10,
        charset: 'utf8mb4',
      }
    }
  }

  return {
    host,
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'nax_nav',
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
  }
}

const pool = mysql.createPool(getDbConfig())

export default pool
