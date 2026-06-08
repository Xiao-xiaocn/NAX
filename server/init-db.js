import mysql from 'mysql2/promise'
import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { execSync } from 'child_process'
import { config } from './env.js'
import { runMigrations } from './migrate.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

/**
 * WSL2 IP 自动检测（Windows）
 * ─────────────────────────────
 * 当 DB_HOST 为 localhost/127.0.0.1 时，检测 WSL2 虚拟机的实际 IP。
 * 适用场景：MySQL 运行在 WSL2 中，Node.js 运行在 Windows 上。
 * 仅在原始 host 连接失败时才尝试 WSL2，避免 MySQL 就在 Windows 上时误判。
 */
function getWslHost() {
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
    // Not WSL or WSL not available
  }
  return null
}

/**
 * 提供有针对性的错误诊断（常见连接失败场景）。
 */
function diagnoseError(err) {
  if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') {
    return '无法解析数据库主机地址：请检查 DB_HOST 是否正确，或 MySQL 是否已启动'
  }
  if (err.code === 'ECONNREFUSED') {
    return `无法连接到数据库 ${config.db.host}:${config.db.port}：请确认 MySQL 已启动且端口正确`
  }
  if (err.code === 'ETIMEDOUT') {
    return `连接数据库超时：端口 ${config.db.port} 可能被防火墙拦截，或 MySQL 绑定地址不对`
  }
  if (err.code === 'ER_ACCESS_DENIED_ERROR') {
    return `数据库认证失败：用户名/密码不正确 (user: ${config.db.user})`
  }
  if (err.code === 'ER_DBACCESS_DENIED_ERROR') {
    return `数据库访问被拒绝：用户 ${config.db.user} 没有 CREATE DATABASE 权限`
  }
  return null
}

async function main() {
  const password = config.db.password
  if (!password) {
    console.error('❌ DB_PASSWORD not set. Create a .env file or set environment variable.')
    process.exit(1)
  }

  const originalHost = config.db.host
  const dbName = config.db.database
  const isLocalhost = originalHost === 'localhost' || originalHost === '127.0.0.1'

  let host = originalHost
  let conn

  // ── 连接（先试原始 host，失败则尝试 WSL2 探活）──
  const tryConnect = async (hostToTry) => {
    console.log(`Connecting to MySQL at ${hostToTry}:${config.db.port}...`)
    return await mysql.createConnection({
      host: hostToTry,
      port: config.db.port,
      user: config.db.user,
      password,
      multipleStatements: true,
    })
  }

  try {
    conn = await tryConnect(originalHost)
  } catch (err) {
    if (isLocalhost && err.code === 'ECONNREFUSED') {
      const wslHost = getWslHost()
      if (wslHost) {
        console.log(`  ℹ WSL2 detected at ${wslHost}, trying as fallback...`)
        try {
          conn = await tryConnect(wslHost)
          host = wslHost
        } catch (wslErr) {
          console.error('❌ Database connection failed (both host and WSL2):', wslErr.message)
          const hint = diagnoseError(wslErr)
          if (hint) console.error(`   💡 ${hint}`)
          process.exit(1)
        }
      } else {
        console.error('❌ Database connection failed:', err.message)
        const hint = diagnoseError(err)
        if (hint) console.error(`   💡 ${hint}`)
        process.exit(1)
      }
    } else {
      console.error('❌ Database connection failed:', err.message)
      const hint = diagnoseError(err)
      if (hint) console.error(`   💡 ${hint}`)
      process.exit(1)
    }
  }

  console.log('✓ Connected to MySQL')

  // ── 创建数据库 ──
  console.log(`Creating database \`${dbName}\` (if not exists)...`)
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    )
  } catch (err) {
    console.error(`❌ Failed to create database \`${dbName}\`:`, err.message)
    const hint = diagnoseError(err)
    if (hint) console.error(`   💡 ${hint}`)
    await conn.end()
    process.exit(1)
  }
  console.log(`✓ Database \`${dbName}\` ready`)

  await conn.query(`USE \`${dbName}\``)

  // ── 执行建表脚本 ──
  const schemaPath = resolve(__dirname, 'schema.sql')
  const schema = readFileSync(schemaPath, 'utf-8')

  try {
    await conn.query(schema)
  } catch (err) {
    console.error('❌ Schema creation failed:', err.message)
    await conn.end()
    process.exit(1)
  }
  console.log('✓ Database schema created successfully')

  // ── 验证表 ──
  const [tables] = await conn.query(`SHOW TABLES FROM \`${dbName}\``)
  console.log('Tables created:')
  for (const row of tables) {
    const name = row[`Tables_in_${dbName}`]
    const [count] = await conn.query(`SELECT COUNT(*) AS c FROM \`${dbName}\`.\`${name}\``)
    console.log(`  • ${name} (${count[0].c} rows)`)
  }

  // ── 增量迁移（复用已有连接，不再开子进程）──
  console.log('\n📦 Running incremental migrations...')
  try {
    const applied = await runMigrations(conn)
    if (applied === 0) {
      console.log('  (no pending migrations)')
    }
  } catch (err) {
    console.error(`⚠️  Migration failed: ${err.message}`)
    await conn.end()
    process.exit(1)
  }

  await conn.end()
  console.log('\n✅ Database initialization complete!')
}

main().catch((err) => {
  console.error('Database initialization failed:', err.message)
  const hint = diagnoseError(err)
  if (hint) console.error(`   💡 ${hint}`)
  process.exit(1)
})
