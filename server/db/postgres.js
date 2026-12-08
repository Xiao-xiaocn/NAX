/**
 * PostgreSQL 驱动适配（pg）
 */

import pg from 'pg'
import { normalizeParams, toPgPlaceholders } from './sql.js'

// COUNT(*) 等 BIGINT 聚合默认返回字符串，统一转为数字
pg.types.setTypeParser(20, (value) => Number(value))

const MIGRATIONS_TABLE_DDL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version     VARCHAR(20)  NOT NULL PRIMARY KEY,
    name        VARCHAR(200) NOT NULL,
    applied_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`

function connectionOptions(config, extra = {}) {
  return {
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    ...(config.ssl ? { ssl: { rejectUnauthorized: false } } : {}),
    ...extra,
  }
}

/** 执行结果归一化为 mysql2 风格：SELECT → 行数组；写操作 → { affectedRows, insertId } */
function normalizeResult(result) {
  if (result.command === 'SELECT' || result.command === 'SHOW' || result.command === 'WITH') {
    return [result.rows, []]
  }
  return [{
    affectedRows: result.rowCount,
    insertId: result.rows?.[0]?.id,
  }, []]
}

/** 连接池（应用运行时使用） */
export function createClient(config) {
  const pool = new pg.Pool(connectionOptions(config, {
    database: config.database,
    max: 10,
  }))

  return {
    dialect: 'postgres',
    migrationsTableDDL: MIGRATIONS_TABLE_DDL,
    async query(sql, params = []) {
      const result = await pool.query(toPgPlaceholders(sql), normalizeParams(params))
      return normalizeResult(result)
    },
    async exec(sql) {
      await pool.query(sql)
    },
    async close() {
      await pool.end()
    },
  }
}

/** 独立连接（初始化、迁移脚本使用，支持多语句与跨库操作） */
export async function createSession(config) {
  const client = new pg.Client(connectionOptions(config, {
    database: config.database,
  }))
  await client.connect()

  return {
    dialect: 'postgres',
    migrationsTableDDL: MIGRATIONS_TABLE_DDL,
    async query(sql, params = []) {
      const result = await client.query(toPgPlaceholders(sql), normalizeParams(params))
      return normalizeResult(result)
    },
    async exec(sql) {
      // 无参数时走简单查询协议，可执行多条语句
      await client.query(sql)
    },
    async ensureDatabase(name) {
      if (!/^[A-Za-z0-9_$-]+$/.test(name)) {
        throw new Error(`数据库名称不合法：${name}`)
      }
      const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])
      if (exists.rowCount === 0) {
        await client.query(`CREATE DATABASE "${name}"`)
      }
    },
    async listTables() {
      const result = await client.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         ORDER BY table_name`,
      )
      return result.rows.map((row) => row.table_name)
    },
    async countRows(table) {
      const result = await client.query(`SELECT COUNT(*)::int AS c FROM "${table}"`)
      return result.rows[0].c
    },
    async close() {
      await client.end()
    },
  }
}
