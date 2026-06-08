/**
 * NAX 数据库迁移执行器
 * ─────────────────────────────────────────────
 * 按序读取 server/migrations/ 下的 .sql 文件，
 * 通过 schema_migrations 表追踪已执行版本，
 * 仅执行未应用的迁移。
 *
 * 可作为独立脚本运行（npm run db:migrate），
 * 也可被 init-db.js 导入复用已有连接。
 */

import mysql from 'mysql2/promise'
import { readdirSync, readFileSync, existsSync } from 'fs'
import { resolve, dirname, extname } from 'path'
import { fileURLToPath } from 'url'
import { execSync } from 'child_process'
import { config } from './env.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const migrationsDir = resolve(__dirname, 'migrations')

/**
 * WSL2 IP 自动检测（Windows）
 * ─────────────────────────────
 * 当 DB_HOST 为 localhost/127.0.0.1 时，检测 WSL2 虚拟机的实际 IP。
 * 适用场景：MySQL 运行在 WSL2 中，Node.js 运行在 Windows 上。
 */
function getEffectiveHost(host) {
  if (process.platform !== 'win32') return host
  if (host !== 'localhost' && host !== '127.0.0.1') return host
  try {
    const result = execSync('wsl ip addr show eth0', {
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const text = result.toString()
    const match = text.match(/inet\s+(\d+\.\d+\.\d+\.\d+)/)
    if (match) {
      console.log(`  ℹ WSL2 detected at ${match[1]} (replacing ${host})`)
      return match[1]
    }
  } catch {
    // Not WSL or WSL not available — use original host
  }
  return host
}

/**
 * 执行增量迁移。
 * @param {import('mysql2/promise').Connection} [conn] 可复用已有连接；不传则自建
 * @returns {Promise<number>} 本次应用的迁移数量
 */
export async function runMigrations(conn = null) {
  const password = config.db.password
  if (!password) {
    throw new Error('DB_PASSWORD not set. Create a .env file or set environment variable.')
  }

  let ownConn = false
  if (!conn) {
    const host = getEffectiveHost(config.db.host)
    conn = await mysql.createConnection({
      host,
      port: config.db.port,
      user: config.db.user,
      password,
      database: config.db.database,
      multipleStatements: true,
    })
    ownConn = true
    console.log(`✓ Connected to MySQL — database \`${config.db.database}\``)
  }

  try {
    // 确保追踪表存在（兼容从旧版本升级、手动迁移等情况）
    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version     VARCHAR(20)  NOT NULL PRIMARY KEY,
        name        VARCHAR(200) NOT NULL,
        applied_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    // 读取已执行的迁移版本
    const [rows] = await conn.query('SELECT version FROM schema_migrations ORDER BY version')
    const applied = new Set(rows.map((r) => r.version))
    console.log(`  Applied migrations: ${applied.size > 0 ? [...applied].join(', ') : '(none)'}`)

    // 收集待执行的 SQL 文件
    if (!existsSync(migrationsDir)) {
      console.log('ℹ No migrations directory found. Nothing to do.')
      return 0
    }

    const files = readdirSync(migrationsDir)
      .filter((f) => extname(f) === '.sql')
      .sort()

    if (files.length === 0) {
      console.log('✓ No migration files found. All up to date.')
      return 0
    }

    // 筛选未应用的迁移
    const pending = files.filter((f) => {
      const version = f.replace(/^(\d+).*\.sql$/, '$1')
      return !applied.has(version)
    })

    if (pending.length === 0) {
      console.log('✓ All migrations up to date.')
      return 0
    }

    console.log(`\n📦 ${pending.length} pending migration(s):`)
    for (const file of pending) {
      console.log(`  → ${file}`)
    }
    console.log('')

    // 依次执行
    for (const file of pending) {
      const version = file.replace(/^(\d+).*\.sql$/, '$1')
      const filePath = resolve(migrationsDir, file)
      const sql = readFileSync(filePath, 'utf-8')

      try {
        await conn.query(sql)
        console.log(`✓ ${file} — applied`)
      } catch (err) {
        console.error(`✗ ${file} — FAILED:`, err.message)
        throw new Error(`Migration ${file} failed. Fix the error and re-run \`npm run db:migrate\`.`)
      }
    }

    console.log(`\n✅ ${pending.length} migration(s) applied successfully.`)
    return pending.length
  } finally {
    if (ownConn) {
      await conn.end()
    }
  }
}

// ── 独立运行入口 ────────────────────────────────

const isMain = process.argv[1] && process.argv[1].endsWith('migrate.js')

if (isMain) {
  runMigrations().catch((err) => {
    console.error('Migration failed:', err.message)
    process.exit(1)
  })
}
