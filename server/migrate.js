/**
 * NAX 数据库迁移执行器
 * ─────────────────────────────────────────────
 * 按序读取 server/migrations/ 下的 .sql 文件，
 * 通过 schema_migrations 表追踪已执行版本，
 * 仅执行未应用的迁移。
 *
 * 迁移文件是纯 SQL —— 此文件只是读取器和转发器。
 */

import mysql from 'mysql2/promise'
import { readdirSync, readFileSync, existsSync } from 'fs'
import { resolve, dirname, extname } from 'path'
import { fileURLToPath } from 'url'
import { config } from './env.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const migrationsDir = resolve(__dirname, 'migrations')

async function main() {
  const password = config.db.password
  if (!password) {
    console.error('ERROR: DB_PASSWORD not set.')
    process.exit(1)
  }

  const conn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password,
    database: config.db.database,
    multipleStatements: true,
  })

  console.log(`✓ Connected to MySQL — database \`${config.db.database}\``)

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
    await conn.end()
    return
  }

  const files = readdirSync(migrationsDir)
    .filter((f) => extname(f) === '.sql')
    .sort() // 001_xxx.sql < 002_xxx.sql ...

  if (files.length === 0) {
    console.log('✓ No migration files found. All up to date.')
    await conn.end()
    return
  }

  // 筛选未应用的迁移
  const pending = files.filter((f) => {
    const version = f.replace(/^(\d+).*\.sql$/, '$1')
    return !applied.has(version)
  })

  if (pending.length === 0) {
    console.log('✓ All migrations up to date.')
    await conn.end()
    return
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
      console.error('  Migration stopped. Fix the error and re-run `npm run db:migrate`.')
      await conn.end()
      process.exit(1)
    }
  }

  console.log(`\n✅ ${pending.length} migration(s) applied successfully.`)
  await conn.end()
}

main().catch((err) => {
  console.error('Migration failed:', err.message)
  process.exit(1)
})
