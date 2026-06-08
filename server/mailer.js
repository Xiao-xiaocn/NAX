import nodemailer from 'nodemailer'
import { config } from './env.js'

/**
 * Create a mail transporter.
 * Configuration priority: DB settings > env vars > dev stub.
 * In development (NODE_ENV !== 'production'), codes are logged to console
 * and the transporter is a stub unless SMTP is explicitly configured.
 */

const isProduction = config.isProduction

let transporter = null
let cachedSettings = null

/**
 * Load SMTP settings from the database.
 * Returns an object with smtp_* keys, or empty object if none found.
 */
async function loadDBSettings() {
  try {
    // Dynamic import to avoid circular dependency
    const { default: pool } = await import('./db.js')
    const [rows] = await pool.query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'smtp_%' OR setting_key IN ('site_name')"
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
 * Reset the cached transporter so it's re-created on next send.
 */
export function resetTransporter() {
  transporter = null
  cachedSettings = null
}

/**
 * Get (or create) the mail transporter.
 * Reads SMTP config from DB first, then env vars as fallback.
 */
export async function getTransporter() {
  // Load DB settings (cached until reset)
  if (cachedSettings === null) {
    cachedSettings = await loadDBSettings()
  }

  const dbConfig = cachedSettings || {}

  // Determine effective SMTP config: DB > env > null
  const host = dbConfig.smtp_host || config.smtp.host
  const port = parseInt(dbConfig.smtp_port || config.smtp.port, 10)
  const secure = (dbConfig.smtp_secure || config.smtp.secure) === 'true' || (dbConfig.smtp_secure || config.smtp.secure) === true
  const user = dbConfig.smtp_user || config.smtp.user
  const pass = dbConfig.smtp_pass || config.smtp.pass
  const from = dbConfig.smtp_from || config.smtp.from || user || 'noreply@nax-nav.local'

  const siteName = dbConfig.site_name || config.branding.siteName

  // Return cached transporter if config hasn't changed
  if (transporter) return { transporter, from, siteName }

  if (host) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      // Timeouts to avoid hanging on blocked ports (Tencent Cloud etc.)
      connectionTimeout: 10000,   // 10s to establish TCP connection
      greetingTimeout: 8000,      // 8s for server greeting
      socketTimeout: 12000,       // 12s for socket inactivity
    })
  } else if (isProduction) {
    // Production MUST have SMTP configured — throw clear error instead of silently logging
    throw Object.assign(
      new Error('邮件服务未配置：生产环境必须配置 SMTP（站点设置 → SMTP 或 .env 中设置 SMTP_HOST）。当前邮件未发送。'),
      { code: 'ESMTP_NOT_CONFIGURED', status: 500 }
    )
  } else {
    // Dev stub — just logs to console
    transporter = {
      sendMail: async (options) => {
        console.log('')
        console.log('╔══════════════════════════════════════════════╗')
        console.log('║  📧 DEV MAIL (not actually sent)            ║')
        console.log('╠══════════════════════════════════════════════╣')
        console.log(`║  To:      ${options.to.padEnd(34)}║`)
        console.log(`║  Subject: ${options.subject.padEnd(34)}║`)
        console.log('╠══════════════════════════════════════════════╣')
        // Extract code from HTML
        const codeMatch = options.html.match(/<strong[^>]*>(\d{6})<\/strong>/)
        if (codeMatch) {
          console.log(`║  Code:    ${codeMatch[1].padEnd(34)}║`)
        }
        console.log('╚══════════════════════════════════════════════╝')
        console.log('')
        return { messageId: `dev-${Date.now()}` }
      },
    }
  }
  return { transporter, from, siteName }
}

/**
 * Send a verification code email.
 */
export async function sendVerificationEmail(email, code, type = 'register') {
  const { transporter: t, from, siteName } = await getTransporter()
  const label = type === 'register' ? '注册' : type === 'reset' ? '密码重置' : 'SMTP 配置测试'
  const action = type === 'register' ? '完成账户注册' : type === 'reset' ? '重置您的密码' : '验证 SMTP 邮件服务配置'
  const isTest = type === 'test'

  const codeBox = isTest
    ? `<table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td align="center" style="padding:24px 20px;background-color:rgba(34,197,94,0.08);border-radius:10px;border:1px solid rgba(34,197,94,0.2);">
                <span style="font-size:40px;line-height:1;">✅</span>
                <p style="margin:12px 0 0;font-size:16px;font-weight:700;color:#22C55E;">邮件服务配置成功！</p>
                <p style="margin:8px 0 0;font-size:12px;color:#71717A;">如果您收到此邮件，说明 SMTP 配置正确，邮件发送功能正常工作。</p>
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
    ? '这是一封由管理员手动发送的 SMTP 配置测试邮件。'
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

  return t.sendMail({
    from,
    to: email,
    subject: `【${siteName}】${label}验证码 — ${code}`,
    text,
    html,
  })
}
