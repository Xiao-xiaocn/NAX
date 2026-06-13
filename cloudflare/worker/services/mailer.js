/**
 * Email Service for Cloudflare Workers
 * ─────────────────────────────────────────
 * Uses MailChannels via fetch (free with Cloudflare Workers on certain plans).
 * Falls back to Resend API-compatible endpoint, then console.log in dev mode.
 *
 * Since Workers can't use Nodemailer, we construct HTTP requests to send email.
 * D1 is NOT directly available here — we read SMTP settings from D1 via the caller
 * passing them as an object, or fall back to env vars.
 */

/**
 * Build HTML email template matching the original Express mailer's output.
 * Same dark-theme design used in the existing app.
 *
 * @param {object} opts
 * @param {string} opts.siteName
 * @param {string} opts.code - 6-digit verification code
 * @param {string} opts.type - 'register' | 'reset' | 'test'
 * @returns {string} HTML string
 */
function buildEmailHTML({ siteName, code, type }) {
  const isTest = type === 'test'
  const label = type === 'register' ? '注册' : type === 'reset' ? '密码重置' : 'SMTP 配置测试'
  const action = type === 'register' ? '完成账户注册' : type === 'reset' ? '重置您的密码' : '验证 SMTP 邮件服务配置'

  const codeBox = isTest
    ? `<table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td align="center" style="padding:24px 20px;background-color:rgba(34,197,94,0.08);border-radius:10px;border:1px solid rgba(34,197,94,0.2);">
                <span style="font-size:40px;line-height:1;">&#10004;</span>
                <p style="margin:12px 0 0;font-size:16px;font-weight:700;color:#22C55E;">&#x90AE;&#x4EF6;&#x670D;&#x52A1;&#x914D;&#x7F6E;&#x6210;&#x529F;&#xFF01;</p>
                <p style="margin:8px 0 0;font-size:12px;color:#71717A;">&#x5982;&#x679C;&#x60A8;&#x6536;&#x5230;&#x6B64;&#x90AE;&#x4EF6;&#xFF0C;&#x8BF4;&#x660E; SMTP &#x914D;&#x7F6E;&#x6B63;&#x786E;&#xFF0C;&#x90AE;&#x4EF6;&#x53D1;&#x9001;&#x529F;&#x80FD;&#x6B63;&#x5E38;&#x5DE5;&#x4F5C;&#x3002;</p>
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

  return `<!DOCTYPE html>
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
}

/**
 * Build plain-text email body.
 */
function buildEmailText({ siteName, code, type }) {
  const isTest = type === 'test'
  const label = type === 'register' ? '注册' : type === 'reset' ? '密码重置' : 'SMTP 配置测试'
  const action = type === 'register' ? '完成账户注册' : type === 'reset' ? '重置您的密码' : '验证 SMTP 邮件服务配置'

  return `【${siteName}】${label}${isTest ? '' : '验证码'}：${code}

您正在${action}。${isTest ? '' : '验证码5分钟内有效。'}
如非本人操作，请忽略此邮件。

—— ${siteName} · 安全认证系统`
}

/**
 * Load SMTP settings from D1 database.
 * Returns an object with smtp_* keys, or defaults.
 *
 * @param {D1Database} db - D1 database binding
 * @param {object} env - Environment variables
 * @returns {Promise<object>} SMTP settings
 */
async function loadSmtpSettings(db, env) {
  const settings = {}

  if (db) {
    try {
      const result = await db
        .prepare(
          "SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'smtp_%' OR setting_key = 'site_name'"
        )
        .all()

      if (result && result.results) {
        for (const row of result.results) {
          settings[row.setting_key] = row.setting_value
        }
      }
    } catch (err) {
      console.error('[mailer] Failed to load SMTP settings from D1:', err.message)
    }
  }

  return settings
}

/**
 * Auto-detect secure (SSL/TLS) setting based on port.
 * Matches the original Express mailer's resolveSecure() logic.
 *
 * Port 465 → secure: true (SMTPS)
 * Port 587 → secure: false (STARTTLS)
 * Port 25  → secure: false (STARTTLS / plain)
 *
 * @param {number} port
 * @param {string|boolean|undefined} dbSecureRaw
 * @param {object} env
 * @returns {boolean}
 */
function resolveSecure(port, dbSecureRaw, env) {
  // DB explicit setting takes highest priority
  if (dbSecureRaw !== undefined && dbSecureRaw !== null && dbSecureRaw !== '') {
    return dbSecureRaw === 'true' || dbSecureRaw === true
  }
  // Env SMTP_SECURE explicitly set?
  if (env && env.SMTP_SECURE !== undefined && env.SMTP_SECURE !== '') {
    return env.SMTP_SECURE === 'true'
  }
  // Auto-detect from port
  if (port === 465) return true
  if (port === 587 || port === 25) return false
  return false
}

/**
 * Send email via MailChannels (free with Cloudflare Workers).
 * MailChannels works by sending a fetch request to a specific endpoint.
 *
 * @param {object} params
 * @param {string} params.from - From address
 * @param {string} params.to - Recipient email
 * @param {string} params.subject - Email subject
 * @param {string} params.html - HTML body
 * @param {string} params.text - Plain text body
 * @returns {Promise<object>} { messageId }
 */
async function sendViaMailChannels({ from, to, subject, html, text }) {
  // MailChannels Send API via Cloudflare Workers
  // See: https://blog.cloudflare.com/sending-email-from-workers-with-mailchannels/
  const response = await fetch('https://api.mailchannels.net/tx/v1/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [
        {
          to: [{ email: to }],
        },
      ],
      from: { email: from },
      subject,
      content: [
        { type: 'text/plain', value: text },
        { type: 'text/html', value: html },
      ],
    }),
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`MailChannels API error: ${response.status} ${body}`)
  }

  return { messageId: `mc-${Date.now()}` }
}

/**
 * Send email via custom SMTP relay API (generic fetch-based).
 * This is for users who have their own SMTP server and can't use MailChannels.
 *
 * @param {object} params
 * @param {object} smtp - SMTP config
 * @param {string} params.from
 * @param {string} params.to
 * @param {string} params.subject
 * @param {string} params.html
 * @param {string} params.text
 * @returns {Promise<object>}
 */
async function sendViaSmtpRelay({ from, to, subject, html, text }, smtp) {
  // Use a simple HTTP POST to a generic SMTP relay endpoint
  // Many providers offer HTTP APIs for sending email (SendGrid, Resend, etc.)
  // This is a generic implementation that works with Resend-compatible APIs.

  // If the user has configured a specific SMTP relay URL
  const relayUrl = smtp.smtp_relay_url || 'https://api.resend.com/emails'
  const apiKey = smtp.smtp_relay_key || smtp.smtp_pass || ''

  const response = await fetch(relayUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      html,
      text,
    }),
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`SMTP relay API error: ${response.status} ${body}`)
  }

  const data = await response.json().catch(() => ({}))
  return { messageId: data.id || `relay-${Date.now()}` }
}

/**
 * Log email to console (dev mode stub).
 * Matches the original Express mailer's dev stub behavior.
 */
async function sendViaConsole({ from, to, subject, html, siteName, code, type }) {
  const label = type === 'register' ? '注册' : type === 'reset' ? '密码重置' : 'SMTP 配置测试'

  console.log('')
  console.log('╔══════════════════════════════════════════════╗')
  console.log('║  📧 DEV MAIL (not actually sent)            ║')
  console.log('╠══════════════════════════════════════════════╣')
  console.log(`║  To:      ${to.padEnd(34)}║`)
  console.log(`║  Subject: ${subject.padEnd(34)}║`)
  console.log('╠══════════════════════════════════════════════╣')
  if (code) {
    console.log(`║  Code:    ${code.padEnd(34)}║`)
  }
  console.log(`║  Type:    ${label.padEnd(34)}║`)
  console.log('╚══════════════════════════════════════════════╝')
  console.log('')

  return { messageId: `dev-${Date.now()}` }
}

/**
 * Get effective SMTP configuration.
 * Priority: DB settings > env vars > defaults
 *
 * @param {object} dbSettings - Settings loaded from D1
 * @param {object} env - Environment variables
 * @returns {object} { host, port, user, pass, from, secure, relayUrl }
 */
/**
 * Extract the root domain from CORS_ORIGINS for use as default sender domain.
 * Prefers wildcard patterns (*.domain.com → domain.com) over full URLs.
 */
function getDefaultSenderDomain(env) {
  const corsOrigins = (env && env.CORS_ORIGINS) || ''
  const parts = corsOrigins.split(/[,，\s]+/).filter(Boolean)
  let bestDomain = ''

  for (const part of parts) {
    // Wildcard like "*.xgoto.tech" → prefer this (it's the root domain)
    if (part.startsWith('*.')) {
      const domain = part.slice(2)
      if (!bestDomain || domain.length < bestDomain.length) {
        bestDomain = domain
      }
      continue
    }
    // Full URL like "https://nav.xgoto.tech"
    try {
      const url = new URL(part.trim())
      const hostname = url.hostname.replace(/^www\./, '')
      // Prefer shorter domain (root > subdomain)
      if (!bestDomain || hostname.length < bestDomain.length) {
        bestDomain = hostname
      }
    } catch {}
  }

  return bestDomain
}

function getEffectiveConfig(dbSettings, env) {
  const host = dbSettings.smtp_host || (env && env.SMTP_HOST) || ''
  const port = parseInt(dbSettings.smtp_port || (env && env.SMTP_PORT) || '587', 10)
  const user = dbSettings.smtp_user || (env && env.SMTP_USER) || ''
  const pass = dbSettings.smtp_pass || (env && env.SMTP_PASS) || ''
  const defaultDomain = getDefaultSenderDomain(env)
  const from = dbSettings.smtp_from || (env && env.SMTP_FROM) || user || (defaultDomain ? `noreply@${defaultDomain}` : 'noreply@nax-nav.local')
  const secure = resolveSecure(port, dbSettings.smtp_secure, env)
  const relayUrl = dbSettings.smtp_relay_url || (env && env.SMTP_RELAY_URL) || ''
  const relayKey = dbSettings.smtp_relay_key || (env && env.SMTP_RELAY_KEY) || ''

  return { host, port, user, pass, from, secure, relayUrl, relayKey }
}

/**
 * Send a verification code email.
 * Main entry point — mirrors the original Express mailer's sendVerificationEmail().
 *
 * @param {object} env - Worker environment bindings (env.DB, env.SMTP_*, etc.)
 * @param {string} email - Recipient email address
 * @param {string} code - 6-digit verification code
 * @param {string} type - 'register' | 'reset' | 'test'
 * @returns {Promise<object>} { messageId, method }
 */
export async function sendVerificationEmail(env, email, code, type = 'register') {
  const isTest = type === 'test'

  // Load DB settings (if DB is available)
  let dbSettings = {}
  if (env && env.DB) {
    dbSettings = await loadSmtpSettings(env.DB, env)
  }

  const siteName =
    dbSettings.site_name || (env && env.SITE_NAME) || '极客全栈导航站'
  const config = getEffectiveConfig(dbSettings, env)

  const label = type === 'register' ? '注册' : type === 'reset' ? '密码重置' : 'SMTP 配置测试'

  const html = buildEmailHTML({ siteName, code, type })
  const text = buildEmailText({ siteName, code, type })
  const subject = `【${siteName}】${label}${isTest ? '' : '验证码'} — ${code}`

  const mailOptions = {
    from: config.from,
    to: email,
    subject,
    html,
    text,
    siteName,
    code,
    type,
  }

  // Determine sending method
  // Priority: MailChannels (free with CF Workers) > Custom SMTP relay > Dev console
  const isProduction = env && (env.NODE_ENV === 'production' || env.ENVIRONMENT === 'production')

  if (isProduction) {
    // In production, try MailChannels first (it's free on Cloudflare Workers)
    // MailChannels requires DKIM setup on the sending domain
    try {
      console.log(`[mailer] Sending via MailChannels → ${email}`)
      const result = await sendViaMailChannels(mailOptions)
      return { ...result, method: 'mailchannels' }
    } catch (err) {
      console.warn(`[mailer] MailChannels failed: ${err.message}. Trying SMTP relay...`)

      // Fall back to custom SMTP relay if configured
      if (config.relayUrl && config.relayKey) {
        try {
          console.log(`[mailer] Sending via SMTP relay → ${email}`)
          const result = await sendViaSmtpRelay(mailOptions, config)
          return { ...result, method: 'smtp-relay' }
        } catch (relayErr) {
          console.error(`[mailer] SMTP relay also failed: ${relayErr.message}`)
          throw Object.assign(
            new Error(
              `邮件发送失败：MailChannels 和 SMTP relay 均不可用。请检查邮件配置。原始错误: ${relayErr.message}`
            ),
            { code: 'EMAIL_SEND_FAILED', status: 500 }
          )
        }
      }

      // MailChannels failed — throw with specific code so caller can distinguish
      throw Object.assign(
        new Error(
          `MailChannels 发送失败（域名 ${mailOptions.from.replace(/.*@/, '@')}）：${err.message}。MailChannels 需要发件域名配置 DKIM 记录 + SPF 记录。详见 https://support.mailchannels.com/`
        ),
        { code: 'EMAIL_SEND_FAILED', status: 500, originalError: err.message }
      )
    }
  } else {
    // Dev mode — log to console (matches original behavior)
    const result = await sendViaConsole(mailOptions)
    return { ...result, method: 'console' }
  }
}

/**
 * Diagnose SMTP connectivity.
 * Returns a human-readable status message.
 *
 * @param {object} env - Worker environment
 * @returns {Promise<object>} { ok, message, details }
 */
export async function diagnoseSmtp(env) {
  let dbSettings = {}
  if (env && env.DB) {
    dbSettings = await loadSmtpSettings(env.DB, env)
  }
  const config = getEffectiveConfig(dbSettings, env)

  if (!config.host) {
    return {
      ok: false,
      message: 'SMTP 未配置：未设置 SMTP 服务器地址。请在站点设置或环境变量中配置 SMTP_HOST。',
      details: { config },
    }
  }

  const isProduction = env && (env.NODE_ENV === 'production' || env.ENVIRONMENT === 'production')

  return {
    ok: true,
    message: isProduction
      ? `SMTP 已配置：${config.host}:${config.port}（${config.secure ? 'SSL/TLS' : 'STARTTLS'}），使用 MailChannels 发送。`
      : `开发模式：邮件将记录到控制台而非实际发送。配置：${config.host}:${config.port}`,
    details: {
      host: config.host,
      port: config.port,
      secure: config.secure,
      from: config.from,
      isProduction,
    },
  }
}
