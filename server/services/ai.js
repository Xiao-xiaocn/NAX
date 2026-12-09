import dns from 'dns/promises'
import net from 'net'
import pool from '../db.js'

// users.can_use_ai 三态存储：0=禁止，1=允许，2=跟随全局（user_ai_enabled）
export const AI_PERMISSION_FOLLOW_GLOBAL = 2

/**
 * 读取「普通用户 AI 使用权限」全局开关（默认开启）。
 */
export async function getGlobalUserAiEnabled() {
  const [rows] = await pool.query(
    "SELECT setting_value FROM settings WHERE setting_key = 'user_ai_enabled'"
  )
  return rows.length === 0 ? true : rows[0].setting_value !== 'false'
}

/**
 * 将用户原始 can_use_ai 值解析为实际是否可用 AI。
 * @param {number|string|null} raw 数据库原始值（0/1/2，null 视为跟随全局）
 * @param {boolean} [globalEnabled] 已提前读取的全局开关，避免重复查询
 */
export async function resolveCanUseAi(raw, globalEnabled) {
  const isFollowGlobal =
    raw === null || raw === undefined || raw === '' ||
    Number(raw) === AI_PERMISSION_FOLLOW_GLOBAL
  if (!isFollowGlobal) return !!Number(raw)
  return globalEnabled ?? getGlobalUserAiEnabled()
}

/**
 * Load AI settings from the settings table.
 */
export async function loadAIConfig() {
  const [rows] = await pool.query(
    "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('ai_provider', 'ai_api_key', 'ai_api_base', 'ai_model', 'ai_autocomplete_enabled')"
  )
  const cfg = {}
  for (const r of rows) {
    cfg[r.setting_key] = r.setting_value
  }
  return {
    enabled: cfg.ai_autocomplete_enabled === 'true',
    provider: cfg.ai_provider || 'deepseek',
    apiKey: cfg.ai_api_key || '',
    apiBase: cfg.ai_api_base || 'https://api.deepseek.com',
    model: cfg.ai_model || 'deepseek-flash',
  }
}

// Private / reserved IP ranges that must never be targeted (SSRF defense)
function isBlockedIPv4(ip) {
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true
  const [a, b] = p

  return (
    a === 0 ||                                  // 0.0.0.0/8
    a === 10 ||                                 // 10.0.0.0/8
    a === 127 ||                                // loopback
    (a === 100 && b >= 64 && b <= 127) ||       // 100.64.0.0/10 (CGNAT)
    (a === 169 && b === 254) ||                 // link-local / metadata
    (a === 172 && b >= 16 && b <= 31) ||        // 172.16.0.0/12
    (a === 192 && b === 0) ||                   // 192.0.0.0/16 (reserved)
    (a === 192 && b === 168) ||                 // 192.168.0.0/16
    (a === 203 && b === 0) ||                   // 203.0.113.0/24 (documentation)
    a >= 224                                    // multicast + reserved
  )
}

function isBlockedIP(ip) {
  if (!net.isIP(ip)) return true

  if (net.isIPv4(ip)) return isBlockedIPv4(ip)

  // IPv6
  const addr = ip.toLowerCase()
  if (addr === '::' || addr === '::1') return true

  // IPv4-mapped IPv6 (::ffff:1.2.3.4)
  if (addr.startsWith('::ffff:')) {
    const v4 = addr.slice(7)
    return net.isIPv4(v4) ? isBlockedIPv4(v4) : true
  }

  // fc00::/7 unique local, fe80::/10 link local, ff00::/8 multicast
  if (/^f[cd][0-9a-f]{2}:/.test(addr)) return true
  if (/^fe[89ab][0-9a-f]:/.test(addr)) return true
  if (/^ff[0-9a-f]{2}:/.test(addr)) return true

  return false
}

/**
 * Validate and normalize the AI API base URL.
 * Enforces HTTPS, blocks private/reserved targets (including DNS results),
 * and ensures the /v1 suffix.
 */
export async function normalizeBaseURL(base) {
  let url = String(base || '').trim().replace(/\/+$/, '')

  if (!/^https:\/\//i.test(url)) {
    throw new Error('AI API Base URL 必须使用 HTTPS 协议')
  }

  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('AI API Base URL 格式无效')
  }

  if (parsed.port && parsed.port !== '443') {
    throw new Error('AI API Base URL 仅允许 443 端口')
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()

  if (!hostname) throw new Error('AI API Base URL 缺少主机名')
  if (hostname === 'localhost' || hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('AI API Base URL 不允许指向内网地址')
  }

  if (net.isIP(hostname)) {
    if (isBlockedIP(hostname)) {
      throw new Error('AI API Base URL 不允许指向内网地址')
    }
  } else {
    let addresses
    try {
      addresses = await dns.lookup(hostname, { all: true, verbatim: true })
    } catch {
      throw new Error('无法解析 AI API 域名，请检查 Base URL 是否正确')
    }
    if (addresses.length === 0 || addresses.some(a => isBlockedIP(a.address))) {
      throw new Error('AI API Base URL 不允许指向内网地址')
    }
  }

  if (!url.endsWith('/v1')) {
    url += '/v1'
  }
  return url
}
