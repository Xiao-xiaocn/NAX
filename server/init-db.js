import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { config } from './env.js'
import { createSession } from './db.js'
import { runMigrations } from './migrate.js'
import { getWslHost, isLocalHost } from './db/wsl.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

const CLIENT_LABELS = {
  mysql: 'MySQL',
  postgres: 'PostgreSQL',
  sqlite: 'SQLite',
}

const SCHEMA_FILES = {
  mysql: 'mysql.sql',
  postgres: 'postgres.sql',
  sqlite: 'sqlite.sql',
}

/**
 * 提供有针对性的错误诊断（常见连接失败场景）。
 */
function diagnoseError(err) {
  const { client } = config.db
  const label = CLIENT_LABELS[client] || client

  if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') {
    return `无法解析数据库主机地址：请检查 DB_HOST 是否正确，或 ${label} 是否已启动`
  }
  if (err.code === 'ECONNREFUSED') {
    return `无法连接到数据库 ${config.db.host}:${config.db.port}：请确认 ${label} 已启动且端口正确`
  }
  if (err.code === 'ETIMEDOUT') {
    return `连接数据库超时：端口 ${config.db.port} 可能被防火墙拦截，或 ${label} 绑定地址不对`
  }

  if (client === 'mysql') {
    if (err.code === 'ER_ACCESS_DENIED_ERROR') {
      return `数据库认证失败：用户名/密码不正确 (user: ${config.db.user})`
    }
    if (err.code === 'ER_DBACCESS_DENIED_ERROR') {
      return `数据库访问被拒绝：用户 ${config.db.user} 没有 CREATE DATABASE 权限`
    }
  }

  if (client === 'postgres') {
    if (err.code === '28P01') {
      return `数据库认证失败：用户名/密码不正确 (user: ${config.db.user})`
    }
    if (err.code === '3D000') {
      return `数据库不存在：请确认 DB_NAME 或先使用有权限的账号连接`
    }
    if (err.code === '42501') {
      return `数据库权限不足：用户 ${config.db.user} 没有 CREATE DATABASE 权限`
    }
  }

  return null
}

/**
 * 连接维护库（MySQL 不指定数据库 / PostgreSQL 使用 postgres 库），
 * 本地地址连接失败时自动尝试 WSL2 主机。
 */
async function connectAdmin(client) {
  const maintenanceDb = client === 'postgres' ? 'postgres' : null

  try {
    const session = await createSession({ host: config.db.host, database: maintenanceDb })
    return { session, host: config.db.host }
  } catch (err) {
    if (!isLocalHost(config.db.host) || err.code !== 'ECONNREFUSED') throw err

    const wslHost = getWslHost()
    if (!wslHost) throw err

    console.log(`  ℹ WSL2 detected at ${wslHost}, trying as fallback...`)
    const session = await createSession({ host: wslHost, database: maintenanceDb })
    return { session, host: wslHost }
  }
}

async function main() {
  const client = config.db.client
  const label = CLIENT_LABELS[client]

  if (!label) {
    console.error(`❌ 不支持的数据库类型：${client}（可选值：mysql、postgres、sqlite）`)
    process.exit(1)
  }

  const schemaPath = resolve(__dirname, 'schema', SCHEMA_FILES[client])
  const schema = readFileSync(schemaPath, 'utf-8')

  if (client === 'sqlite') {
    console.log(`Opening SQLite database at ${config.db.file}...`)
  } else if (!config.db.password) {
    console.warn('⚠  DB_PASSWORD 为空，将尝试无密码连接')
  }

  let session
  let host = config.db.host

  try {
    if (client === 'sqlite') {
      session = await createSession({ create: true })
    } else {
      console.log(`Connecting to ${label} at ${config.db.host}:${config.db.port}...`)
      const admin = await connectAdmin(client)
      host = admin.host

      await admin.session.ensureDatabase(config.db.database)
      await admin.session.close()

      session = await createSession({ host })
    }
  } catch (err) {
    console.error(`❌ Database connection failed: ${err.message}`)
    const hint = diagnoseError(err)
    if (hint) console.error(`   💡 ${hint}`)
    process.exit(1)
  }

  console.log(`✓ Connected to ${label}`)

  if (client !== 'sqlite') {
    console.log(`Creating database \`${config.db.database}\` (if not exists)...`)
    console.log(`✓ Database \`${config.db.database}\` ready`)
  }

  // ── 执行建表脚本 ──
  try {
    await session.exec(schema)
  } catch (err) {
    console.error('❌ Schema creation failed:', err.message)
    const hint = diagnoseError(err)
    if (hint) console.error(`   💡 ${hint}`)
    await session.close()
    process.exit(1)
  }
  console.log('✓ Database schema created successfully')

  // ── 验证表 ──
  const tables = await session.listTables()
  console.log('Tables ready:')
  for (const name of tables) {
    console.log(`  • ${name} (${await session.countRows(name)} rows)`)
  }

  // ── 增量迁移（复用已有连接）──
  console.log('\n📦 Running incremental migrations...')
  try {
    const applied = await runMigrations(session)
    if (applied === 0) {
      console.log('  (no pending migrations)')
    }
  } catch (err) {
    console.error(`⚠️  Migration failed: ${err.message}`)
    await session.close()
    process.exit(1)
  }

  await session.close()
  console.log('\n✅ Database initialization complete!')
}

main().catch((err) => {
  console.error('Database initialization failed:', err.message)
  const hint = diagnoseError(err)
  if (hint) console.error(`   💡 ${hint}`)
  process.exit(1)
})
