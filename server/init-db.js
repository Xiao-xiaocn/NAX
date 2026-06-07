import mysql from 'mysql2/promise'
import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { config } from './env.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

async function main() {
  const password = config.db.password
  if (!password) {
    console.error('ERROR: DB_PASSWORD not set. Create a .env file or set environment variable.')
    process.exit(1)
  }

  const host = config.db.host

  console.log(`Connecting to MySQL at ${host}:${config.db.port}...`)

  const conn = await mysql.createConnection({
    host,
    port: config.db.port,
    user: config.db.user,
    password,
    multipleStatements: true,
  })

  console.log('✓ Connected to MySQL')

  const dbName = config.db.database
  console.log(`Creating database \`${dbName}\` (if not exists)...`)

  // 动态创建数据库（名称来自 .env 或环境变量）
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  )
  console.log(`✓ Database \`${dbName}\` ready`)

  // 选择数据库并建表
  await conn.query(`USE \`${dbName}\``)

  const schemaPath = resolve(__dirname, 'schema.sql')
  const schema = readFileSync(schemaPath, 'utf-8')

  await conn.query(schema)
  console.log('✓ Database schema created successfully')

  // Verify tables
  const [tables] = await conn.query(`SHOW TABLES FROM \`${dbName}\``)
  console.log('Tables created:')
  for (const row of tables) {
    const name = row[`Tables_in_${dbName}`]
    const [count] = await conn.query(`SELECT COUNT(*) AS c FROM \`${dbName}\`.\`${name}\``)
    console.log(`  • ${name} (${count[0].c} rows)`)
  }

  await conn.end()
  console.log('\n✅ Database initialization complete!')
}

main().catch((err) => {
  console.error('Database initialization failed:', err.message)
  process.exit(1)
})
