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
 * Email Service for Cloudflare Workers
 * ─────────────────────────────────────────
 * Multi-channel: MailChannels API → Resend API → Generic SMTP relay → Console (dev)
 *
 * All channels are REST-based (Workers can't use SMTP sockets).
 * Configure API keys in the admin panel under 站点设置.
 */

/**
 * ── Channel 1: MailChannels (new API, requires X-Api-Key) ──
 * Free tier: 100 emails/day. Endpoint unchanged, now needs API key.
 */
async function sendViaMailChannels({ from, to, subject, html, text }, apiKey) {
  const response = await fetch('https://api.mailchannels.net/tx/v1/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': apiKey,
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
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
    throw new Error(`MailChannels API: ${response.status} ${body.slice(0, 200)}`)
  }

  return { messageId: `mc-${Date.now()}` }
}

/**
 * ── Channel 2: Resend API ──
 * Free tier: 100 emails/day. Simple Bearer-token REST API.
 */
async function sendViaResend({ from, to, subject, html, text }, apiKey) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ from, to: [to], subject, html, text }),
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`Resend API: ${response.status} ${body.slice(0, 200)}`)
  }

  const data = await response.json().catch(() => ({}))
  return { messageId: data.id || `resend-${Date.now()}` }
}

/**
 * ── Channel 3: Generic SMTP relay (any REST-compatible email API) ──
 */
async function sendViaSmtpRelay({ from, to, subject, html, text }, relayUrl, apiKey) {
  const response = await fetch(relayUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({ from, to: [to], subject, html, text }),
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`SMTP Relay: ${response.status} ${body.slice(0, 200)}`)
  }

  const data = await response.json().catch(() => ({}))
  return { messageId: data.id || `relay-${Date.now()}` }
}

/**
 * ── Dev mode: log to console ──
 */
async function sendViaConsole({ from, to, subject, code, type }) {
  const label = type === 'register' ? '注册' : type === 'reset' ? '密码重置' : 'SMTP 配置测试'
  console.log('')
  console.log('╔══════════════════════════════════════════════╗')
  console.log('║  📧 DEV MAIL (not actually sent)            ║')
  console.log('╠══════════════════════════════════════════════╣')
  console.log(`║  To:      ${to.padEnd(34)}║`)
  console.log(`║  From:    ${from.padEnd(34)}║`)
  console.log('╠══════════════════════════════════════════════╣')
  if (code) console.log(`║  Code:    ${code.padEnd(34)}║`)
  console.log(`║  Type:    ${label.padEnd(34)}║`)
  console.log('╚══════════════════════════════════════════════╝')
  console.log('')
  return { messageId: `dev-${Date.now()}` }
}

/**
 * ── Settings loader ──
 * Load email-related settings from D1 database.
 */
async function loadEmailSettings(db, env) {
  const settings = {}
  if (!db) return settings

  try {
    const result = await db
      .prepare(
        "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('mailchannels_api_key','resend_api_key','smtp_relay_url','smtp_relay_key','smtp_host','smtp_port','smtp_user','smtp_pass','smtp_from','smtp_secure','site_name')"
      )
      .all()

    if (result && result.results) {
      for (const row of result.results) {
        settings[row.setting_key] = row.setting_value
      }
    }
  } catch (err) {
    console.error('[mailer] Failed to load settings from D1:', err.message)
  }

  return settings
}

/**
 * Extract the root domain from CORS_ORIGINS for default sender.
 */
function getDefaultSenderDomain(env) {
  const corsOrigins = (env && env.CORS_ORIGINS) || ''
  const parts = corsOrigins.split(/[,，\s]+/).filter(Boolean)
  let bestDomain = ''

  for (const part of parts) {
    if (part.startsWith('*.')) {
      const domain = part.slice(2)
      if (!bestDomain || domain.length < bestDomain.length) bestDomain = domain
      continue
    }
    try {
      const url = new URL(part.trim())
      const hostname = url.hostname.replace(/^www\./, '')
      if (!bestDomain || hostname.length < bestDomain.length) bestDomain = hostname
    } catch {}
  }

  return bestDomain
}

/**
 * Get effective from address and API keys.
 */
function getEffectiveConfig(dbSettings, env) {
  const defaultDomain = getDefaultSenderDomain(env)
  const from =
    dbSettings.smtp_from ||
    (env && env.SMTP_FROM) ||
    (defaultDomain ? `noreply@${defaultDomain}` : 'noreply@nax-nav.local')

  return {
    from,
    mailchannelsKey: dbSettings.mailchannels_api_key || '',
    resendKey: dbSettings.resend_api_key || '',
    relayUrl: dbSettings.smtp_relay_url || '',
    relayKey: dbSettings.smtp_relay_key || '',
    // Legacy SMTP settings (kept for backward compat)
    smtpHost: dbSettings.smtp_host || '',
    smtpPort: parseInt(dbSettings.smtp_port || '587', 10),
    smtpUser: dbSettings.smtp_user || '',
    smtpPass: dbSettings.smtp_pass || '',
  }
}

/**
 * ── Main entry point: sendVerificationEmail ──
 *
 * Priority in production:
 *   1. MailChannels (if mailchannels_api_key is set)
 *   2. Resend (if resend_api_key is set)
 *   3. Generic SMTP relay (if smtp_relay_url + smtp_relay_key are set)
 *   4. Error — nothing configured
 *
 * In dev mode (NODE_ENV ≠ production): logs to console.
 */
export async function sendVerificationEmail(env, email, code, type = 'register') {
  const isTest = type === 'test'

  const dbSettings = await loadEmailSettings(env && env.DB, env)
  const siteName = dbSettings.site_name || (env && env.SITE_NAME) || '极客全栈导航站'
  const config = getEffectiveConfig(dbSettings, env)

  const label = type === 'register' ? '注册' : type === 'reset' ? '密码重置' : 'SMTP 配置测试'
  const html = buildEmailHTML({ siteName, code, type })
  const text = buildEmailText({ siteName, code, type })
  const subject = `【${siteName}】${label}${isTest ? '' : '验证码'} — ${code}`

  const mailOptions = { from: config.from, to: email, subject, html, text, siteName, code, type }
  const isProduction = env && (env.NODE_ENV === 'production' || env.ENVIRONMENT === 'production')

  if (!isProduction) {
    const result = await sendViaConsole(mailOptions)
    return { ...result, method: 'console' }
  }

  // ── Production: try channels in order ──

  const errors = []

  // Channel 1: MailChannels
  if (config.mailchannelsKey) {
    try {
      console.log(`[mailer] MailChannels → ${email}`)
      const result = await sendViaMailChannels(mailOptions, config.mailchannelsKey)
      return { ...result, method: 'mailchannels' }
    } catch (err) {
      console.warn(`[mailer] MailChannels failed: ${err.message}`)
      errors.push(`MailChannels: ${err.message}`)
    }
  }

  // Channel 2: Resend
  if (config.resendKey) {
    try {
      console.log(`[mailer] Resend → ${email}`)
      const result = await sendViaResend(mailOptions, config.resendKey)
      return { ...result, method: 'resend' }
    } catch (err) {
      console.warn(`[mailer] Resend failed: ${err.message}`)
      errors.push(`Resend: ${err.message}`)
    }
  }

  // Channel 3: Generic SMTP relay
  if (config.relayUrl && config.relayKey) {
    try {
      console.log(`[mailer] SMTP Relay → ${email}`)
      const result = await sendViaSmtpRelay(mailOptions, config.relayUrl, config.relayKey)
      return { ...result, method: 'smtp-relay' }
    } catch (err) {
      console.warn(`[mailer] SMTP Relay failed: ${err.message}`)
      errors.push(`SMTP Relay: ${err.message}`)
    }
  }

  // Nothing worked
  const errorDetail = errors.length > 0
    ? `错误详情: ${errors.join('; ')}`
    : '未配置任何邮件通道。请在站点设置中配置 MailChannels API Key 或 Resend API Key。'

  throw Object.assign(new Error(errorDetail), {
    code: 'EMAIL_SEND_FAILED',
    status: 500,
  })
}

/**
 * ── SMTP diagnosis ──
 */
export async function diagnoseSmtp(env) {
  const dbSettings = await loadEmailSettings(env && env.DB, env)
  const config = getEffectiveConfig(dbSettings, env)
  const isProduction = env && (env.NODE_ENV === 'production' || env.ENVIRONMENT === 'production')

  const available = []
  if (config.mailchannelsKey) available.push('MailChannels')
  if (config.resendKey) available.push('Resend')
  if (config.relayUrl && config.relayKey) available.push('SMTP Relay')

  return {
    ok: available.length > 0,
    message: isProduction
      ? (available.length > 0
          ? `邮件已配置：${available.join(' + ')}。发件地址：${config.from}`
          : '邮件未配置：请在站点设置中配置 MailChannels 或 Resend API Key')
      : `开发模式：邮件记录到控制台（发件地址: ${config.from}）`,
    details: {
      from: config.from,
      channels: available,
      isProduction,
    },
  }
}
