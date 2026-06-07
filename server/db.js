import mysql from 'mysql2/promise'
import { execSync } from 'child_process'
import { config } from './env.js'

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
  const host = config.db.host

  // If host is localhost/127.0.0.1 and we're on Windows, try WSL IP
  if ((host === '127.0.0.1' || host === 'localhost') && process.platform === 'win32') {
    const wslIP = detectWslIP()
    if (wslIP) {
      console.log(`[db] Detected WSL IP: ${wslIP}`)
      return {
        host: wslIP,
        port: config.db.port,
        user: config.db.user,
        password: config.db.password,
        database: config.db.database,
        waitForConnections: true,
        connectionLimit: 10,
        charset: 'utf8mb4',
      }
    }
  }

  return {
    host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
  }
}

const pool = mysql.createPool(getDbConfig())

export default pool
