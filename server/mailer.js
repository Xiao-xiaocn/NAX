import nodemailer from 'nodemailer'
import { config } from './env.js'

/**
 * Create a mail transporter.
 * Configuration priority: DB settings > env vars > dev stub.
 * In development (NODE_ENV !== 'production'), codes are logged to console
 * and the transporter is a stub unless SMTP is explicitly configured.
 */

const isProduction = config.isProduction

let smtpTransporter = null
let cachedSettings = null

/**
 * Load mail settings from the database.
 * Returns an object with smtp / resend keys, or empty object if none found.
 */
async function loadDBSettings() {
  try {
    // Dynamic import to avoid circular dependency
    const { default: pool } = await import('./db.js')
    const [rows] = await pool.query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'smtp_%' OR setting_key LIKE 'resend_%' OR setting_key IN ('site_name', 'mail_provider')"
    )
    const settings = {}
    for (const r of rows) {
      settings[r.setting_key] = r.setting_value
    }
    return settings
  } catch {
    return {}
  }
}

/**
 * Auto-detect secure (SSL/TLS) setting based on port.
 *
 * Port 465 → SMTPS (secure: true)
 * Port 587 → STARTTLS (secure: false)
 * Port 25  → STARTTLS / plain (secure: false)
 *
 * Explicit user setting (DB or env) takes priority over auto-detection.
 *
 * @param {number} port
 * @param {string|boolean|undefined} dbSecureRaw - raw value from DB settings table
 * @returns {boolean}
 */
function resolveSecure(port, dbSecureRaw) {
  // DB explicit setting takes highest priority
  if (dbSecureRaw !== undefined && dbSecureRaw !== null && dbSecureRaw !== '') {
    return dbSecureRaw === 'true' || dbSecureRaw === true
  }
  // Env SMTP_SECURE explicitly set by user?
  if (process.env.SMTP_SECURE !== undefined && process.env.SMTP_SECURE !== '') {
    return config.smtp.secure  // already parsed as boolean in env.js
  }
  // Auto-detect from port
  if (port === 465) return true   // SMTPS — 推荐，云服务器不被封
  if (port === 587 || port === 25) return false  // STARTTLS
  // Unknown port: default to false (safer — STARTTLS upgrade)
  return false
}

/**
 * Reset the cached transporter so it's re-created on next send.
 */
export function resetTransporter() {
  smtpTransporter = null
  cachedSettings = null
}

/**
 * Resolve the effective mail configuration (DB > env).
 * provider: "smtp" | "resend"
 */
export async function getMailConfig() {
  // Load DB settings (cached until reset)
  if (cachedSettings === null) {
    cachedSettings = await loadDBSettings()
  }

  const dbConfig = cachedSettings || {}
  const siteName = dbConfig.site_name || config.branding.siteName
  const provider = String(dbConfig.mail_provider || config.mail.provider || 'smtp').toLowerCase() === 'resend'
    ? 'resend'
    : 'smtp'

  if (provider === 'resend') {
    return {
      provider,
      siteName,
      apiKey: dbConfig.resend_api_key || config.mail.resendApiKey,
      from: dbConfig.resend_from || config.mail.resendFrom ||
        dbConfig.smtp_from || config.smtp.from || 'onboarding@resend.dev',
    }
  }

  // SMTP: DB > env > null
  const host = dbConfig.smtp_host || config.smtp.host
  const port = parseInt(dbConfig.smtp_port || config.smtp.port, 10)
  const user = dbConfig.smtp_user || config.smtp.user
  const pass = dbConfig.smtp_pass || config.smtp.pass
  const from = dbConfig.smtp_from || config.smtp.from || user || 'noreply@nax-nav.local'
  // Port-aware secure auto-detection; explicit user setting (DB or env) wins
  const secure = resolveSecure(port, dbConfig.smtp_secure)

  return { provider, siteName, host, port, secure, user, pass, from }
}

/**
 * Dev stub — logs the mail instead of sending it.
 */
function devStubSend(options) {
  const to = String(options.to || '')
  const subject = String(options.subject || '')
  const html = String(options.html || '')
  console.log('')
  console.log('╔══════════════════════════════════════════════╗')
  console.log('║  📧 DEV MAIL (not actually sent)            ║')
  console.log('╠══════════════════════════════════════════════╣')
  console.log(`║  To:      ${to.padEnd(34)}║`)
  console.log(`║  Subject: ${subject.padEnd(34)}║`)
  console.log('╠══════════════════════════════════════════════╣')
  const codeMatch = html.match(/<(?:span|strong|b)[^>]*>(\d{6})<\/(?:span|strong|b)>/)
  if (codeMatch) {
    console.log(`║  Code:    ${codeMatch[1].padEnd(34)}║`)
  }
  console.log('╚══════════════════════════════════════════════╝')
  console.log('')
  return { messageId: `dev-${Date.now()}` }
}

/**
 * Get (or create) the SMTP transporter.
 */
async function getSmtpTransporter(cfg) {
  if (smtpTransporter) return smtpTransporter

  if (cfg.host) {
    // 诊断日志：记录实际使用的连接参数
    console.log(`[mailer] 创建 Transporter → ${cfg.host}:${cfg.port}  secure=${cfg.secure}`)

    smtpTransporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      // 仅当 user 有值时传入 auth，避免空凭据认证报错
      ...(cfg.user ? { auth: { user: cfg.user, pass: cfg.pass } } : {}),
      // TLS 兼容：容忍自签/内部 CA 证书，兼容国内云服务器
      tls: {
        rejectUnauthorized: false,
        minVersion: 'TLSv1.2',
      },
      // 超时加长：国内云服务器跨国连接需要更充裕的时间
      connectionTimeout: 15000,   // 15s for TCP connection
      greetingTimeout: 12000,     // 12s for server greeting
      socketTimeout: 30000,       // 30s for socket inactivity
      // 开发模式开启 Nodemailer 调试输出，方便排查
      debug: !isProduction,
    })
    return smtpTransporter
  }

  if (isProduction) {
    // Production MUST have SMTP configured — throw clear error instead of silently logging
    throw Object.assign(
      new Error('邮件服务未配置：生产环境必须配置 SMTP（站点设置 → 邮件服务 或 .env 中设置 SMTP_HOST）。当前邮件未发送。'),
      { code: 'ESMTP_NOT_CONFIGURED', status: 500 }
    )
  }

  // Dev stub — just logs to console
  smtpTransporter = { sendMail: devStubSend }
  return smtpTransporter
}

/**
 * Send one email through the Resend HTTP API.
 */
async function sendViaResend(cfg, { to, subject, html, text }) {
  let res
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        from: cfg.from,
        to: Array.isArray(to) ? to : [to],
        subject,
        html,
        text,
      }),
      signal: AbortSignal.timeout(10000),
    })
  } catch (err) {
    throw Object.assign(
      new Error(`无法连接 Resend：${err.name === 'TimeoutError' ? '请求超时' : err.message}`),
      { code: 'ERESEND_NETWORK', status: 502 },
    )
  }

  if (!res.ok) {
    const raw = await res.text().catch(() => '')
    let detail = ''
    try {
      const data = JSON.parse(raw)
      detail = data.message || data.error?.message || ''
    } catch {
      detail = raw.slice(0, 200)
    }

    const known = {
      401: 'Resend API Key 无效或已被撤销',
      403: 'Resend 发件域名未验证，请先在 Resend 控制台验证发件域名',
      422: 'Resend 请求参数不合法，请检查发件人地址',
      429: 'Resend 请求频率超限，请稍后再试',
    }
    const message = `${known[res.status] || `Resend 发送失败 (${res.status})`}${detail ? `：${detail}` : ''}`
    throw Object.assign(new Error(message), { code: `ERESEND_${res.status}`, status: 502 })
  }

  return res.json()
}

/**
 * Unified mail sender — dispatches to SMTP or Resend.
 */
export async function sendMail(options) {
  const cfg = await getMailConfig()

  if (cfg.provider === 'resend') {
    if (!cfg.apiKey) {
      if (isProduction) {
        throw Object.assign(
          new Error('邮件服务未配置：请在站点设置中填写 Resend API Key，或在 .env 中设置 RESEND_API_KEY。当前邮件未发送。'),
          { code: 'ERESEND_NOT_CONFIGURED', status: 500 },
        )
      }
      return devStubSend({ ...options, from: cfg.from })
    }
    return sendViaResend(cfg, options)
  }

  const transporter = await getSmtpTransporter(cfg)
  return transporter.sendMail({ from: cfg.from, ...options })
}

/**
 * Send a verification code email.
 */
export async function sendVerificationEmail(email, code, type = 'register') {
  const { siteName } = await getMailConfig()
  const label = type === 'register' ? '注册' : type === 'reset' ? '密码重置' : '邮件服务配置测试'
  const action = type === 'register' ? '完成账户注册' : type === 'reset' ? '重置您的密码' : '验证邮件服务配置'
  const isTest = type === 'test'

  const codeBox = isTest
    ? `<table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td align="center" style="padding:24px 20px;background-color:rgba(34,197,94,0.08);border-radius:10px;border:1px solid rgba(34,197,94,0.2);">
                <span style="font-size:40px;line-height:1;">✅</span>
                <p style="margin:12px 0 0;font-size:16px;font-weight:700;color:#22C55E;">邮件服务配置成功！</p>
                <p style="margin:8px 0 0;font-size:12px;color:#71717A;">如果您收到此邮件，说明邮件服务配置正确，发送功能正常工作。</p>
              </td>
            </tr>
          </table>`
    : `<table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td align="center" style="padding:20px;background-color:#0F0F12;border-radius:10px;border:1px solid #27272A;">
                  <span style="font-size:32px;font-weight:800;color:#22C55E;letter-spacing:0.2em;font-family:'SF Mono',Consolas,monospace;">
                    ${code}
                  </span>
                </td>
              </tr>
            </table>`

  const footerNote = isTest
    ? '这是一封由管理员手动发送的邮件服务配置测试邮件。'
    : '验证码5分钟内有效。如非本人操作，请忽略此邮件。'

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background-color:#0F0F12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0F0F12;padding:40px 0;">
  <tr>
    <td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="background-color:#1A1A1F;border-radius:16px;border:1px solid #27272A;overflow:hidden;">
        <!-- Header -->
        <tr>
          <td style="padding:32px 40px 24px;text-align:center;">
            <h1 style="margin:0;font-size:24px;font-weight:800;color:#F5F5F5;letter-spacing:0.05em;">⚡ ${siteName}</h1>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:0 40px 32px;">
            <p style="margin:0 0 16px;font-size:16px;font-weight:600;color:#E5E5E5;">${label}${isTest ? '' : '验证码'}</p>
            <p style="margin:0 0 24px;font-size:14px;color:#A1A1AA;line-height:1.6;">
              您正在${action}。${isTest ? '' : '请输入以下6位验证码完成验证：'}
            </p>
            ${codeBox}
            <p style="margin:24px 0 0;font-size:12px;color:#71717A;line-height:1.5;">
              ${footerNote}
            </p>
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="padding:20px 40px;background-color:#0F0F12;border-top:1px solid #27272A;">
            <p style="margin:0;font-size:11px;color:#52525B;text-align:center;">
              ${siteName} · 安全认证系统
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`

  const text = `【${siteName}】${label}验证码：${code}

您正在${action}。验证码5分钟内有效。
如非本人操作，请忽略此邮件。

—— ${siteName} · 安全认证系统`

  return sendMail({
    to: email,
    subject: `【${siteName}】${label}验证码 — ${code}`,
    text,
    html,
  })
}
