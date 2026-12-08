/**
 * WSL2 主机探测（仅 Windows + MySQL 场景）
 * ─────────────────────────────────────────────
 * 当 DB_HOST 为 localhost/127.0.0.1 时，检测 WSL2 虚拟机的实际 IP。
 * 适用场景：MySQL 运行在 WSL2 中，Node.js 运行在 Windows 上。
 */

import { execSync } from 'child_process'

export function getWslHost() {
  if (process.platform !== 'win32') return null
  try {
    const result = execSync('wsl ip addr show eth0', {
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const text = result.toString()
    const match = text.match(/inet\s+(\d+\.\d+\.\d+\.\d+)/)
    if (match) return match[1]
  } catch {
    // 不是 WSL 或 WSL 不可用
  }
  return null
}

export function isLocalHost(host) {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1'
}
