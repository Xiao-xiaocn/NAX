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
  const isTest = type === 'test'
  const isReset = type === 'reset'

  const kicker = isTest
    ? 'SYSTEM · MAIL TEST'
    : isReset ? 'PASSWORD · RESET' : 'ACCOUNT · VERIFY EMAIL'
  const headline = isTest ? '邮件通道已就绪' : isReset ? '重置你的密码' : '验证你的邮箱'
  const actionText = isTest ? '验证邮件服务配置' : isReset ? '重置账户密码' : '完成账户注册'
  const purpose = isTest ? '服务测试' : isReset ? '密码重置' : '注册验证'
  const accent = isTest ? '#22C55E' : '#0071E3'
  const brandMark = (siteName.trim()[0] || 'N').toUpperCase()

  const desc = isTest
    ? '如果你收到这封邮件，说明站点的邮件服务配置正确，验证码邮件可以正常送达。'
    : `你正在${actionText}。请将下方验证码输入到页面中，验证码 5 分钟内有效。`

  const preheader = isTest
    ? '邮件服务配置测试成功，发送链路工作正常。'
    : `你的${purpose}验证码是 ${code}，5 分钟内有效。`

  const codeBox = isTest
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F2FBF5" style="margin-top:26px;background-color:#F2FBF5;border:1px solid #CDEBD7;border-radius:12px;mso-table-lspace:0pt;mso-table-rspace:0pt;">
              <tr>
                <td align="center" style="padding:24px 18px;">
                  <p style="margin:0 0 8px;font-family:'SF Mono',SFMono-Regular,Consolas,monospace;font-size:9px;letter-spacing:3px;color:#3F8F5B;">STATUS · OK</p>
                  <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;font-size:19px;font-weight:700;color:#1F6B3D;">邮件服务配置成功</p>
                  <p style="margin:10px 0 0;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;font-size:12px;line-height:1.7;color:#5B7F68;">发送链路已就绪，验证码邮件可以正常送达。</p>
                </td>
              </tr>
            </table>`
    : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#111113" style="margin-top:26px;background-color:#111113;border-radius:12px;mso-table-lspace:0pt;mso-table-rspace:0pt;">
              <tr>
                <td align="center" style="padding:20px 16px 22px;">
                  <p style="margin:0 0 12px;font-family:'SF Mono',SFMono-Regular,Consolas,monospace;font-size:9px;letter-spacing:3px;color:#8E8E93;">ONE-TIME CODE · 5 MIN</p>
                  <p class="code" style="margin:0;font-family:'SF Mono',SFMono-Regular,Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:700;line-height:1.1;letter-spacing:12px;padding-left:12px;color:#FFFFFF;">${code}</p>
                </td>
              </tr>
            </table>
            <p style="margin:16px 0 0;text-align:center;font-family:'SF Mono',SFMono-Regular,Consolas,monospace;font-size:10px;letter-spacing:1.5px;color:#A1A1A6;">VALID FOR 05:00 · SINGLE USE</p>`

  const footerNote = isTest
    ? '这是一封由管理员手动触发的测试邮件。'
    : '如非本人操作，请忽略此邮件，你的账户不会被更改。'

  const html = `<!DOCTYPE html>
<html lang="zh-CN" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${siteName}</title>
<style>
  @media only screen and (max-width:600px){
    .wrap{padding:24px 12px !important}
    .card{width:100% !important;max-width:100% !important}
    .pad{padding-left:22px !important;padding-right:22px !important}
    .headline{font-size:23px !important}
    .code{font-size:27px !important;letter-spacing:8px !important;padding-left:8px !important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#F3F3F6;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#F3F3F6;opacity:0;">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F3F3F6" style="background-color:#F3F3F6;mso-table-lspace:0pt;mso-table-rspace:0pt;">
  <tr>
    <td class="wrap" align="center" style="padding:48px 16px;">
      <table role="presentation" class="card" width="520" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:520px;max-width:520px;background-color:#FFFFFF;border:1px solid #E7E7EC;border-radius:16px;mso-table-lspace:0pt;mso-table-rspace:0pt;">
        <tr>
          <td height="4" bgcolor="${accent}" style="height:4px;background-color:${accent};font-size:0;line-height:0;">&nbsp;</td>
        </tr>
        <tr>
          <td class="pad" style="padding:26px 32px 22px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="mso-table-lspace:0pt;mso-table-rspace:0pt;">
              <tr>
                <td align="left" valign="middle">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="mso-table-lspace:0pt;mso-table-rspace:0pt;">
                    <tr>
                      <td width="30" height="30" align="center" valign="middle" bgcolor="#111113" style="width:30px;height:30px;background-color:#111113;border-radius:8px;font-family:'SF Mono',SFMono-Regular,Consolas,monospace;font-size:15px;font-weight:700;color:#FFFFFF;line-height:30px;">${brandMark}</td>
                      <td style="padding-left:10px;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;font-size:14px;font-weight:700;color:#111113;letter-spacing:0.5px;">${siteName}</td>
                    </tr>
                  </table>
                </td>
                <td align="right" valign="middle" style="font-family:'SF Mono',SFMono-Regular,Consolas,monospace;font-size:9px;letter-spacing:2px;color:#A1A1A6;">SECURE MAIL</td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td class="pad" style="padding:0 32px 30px;">
            <p style="margin:0 0 10px;font-family:'SF Mono',SFMono-Regular,Consolas,monospace;font-size:10px;letter-spacing:2.5px;color:${accent};">${kicker}</p>
            <h1 class="headline" style="margin:0 0 12px;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;font-size:26px;line-height:1.35;font-weight:700;color:#111113;letter-spacing:-0.2px;">${headline}</h1>
            <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;font-size:14px;line-height:1.8;color:#515154;">${desc}</p>
            ${codeBox}
            <p style="margin:26px 0 0;padding-top:18px;border-top:1px solid #EFEFF3;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;font-size:12px;line-height:1.8;color:#86868B;">${footerNote}</p>
          </td>
        </tr>
        <tr>
          <td class="pad" bgcolor="#FAFAFC" style="padding:18px 32px;background-color:#FAFAFC;border-top:1px solid #ECECF0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="mso-table-lspace:0pt;mso-table-rspace:0pt;">
              <tr>
                <td align="left" style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;font-size:12px;color:#86868B;">${siteName} · 安全认证</td>
                <td align="right" style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;font-size:11px;color:#A1A1A6;">系统自动发送 · 请勿回复</td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`

  const text = isTest
    ? `【${siteName}】邮件服务配置成功

如果你收到这封邮件，说明站点的邮件服务配置正确，发送链路工作正常。

—— ${siteName} · 安全认证`
    : `【${siteName}】${purpose}验证码：${code}

你正在${actionText}。验证码 5 分钟内有效。
如非本人操作，请忽略此邮件。

—— ${siteName} · 安全认证`

  return sendMail({
    to: email,
    subject: isTest
      ? `【${siteName}】邮件服务配置测试成功`
      : `【${siteName}】${purpose}验证码 ${code}`,
    text,
    html,
  })
}
