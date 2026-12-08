/**
 * MySQL 驱动适配（mysql2/promise）
 */

import mysql from 'mysql2/promise'
import { normalizeParams, stripReturning } from './sql.js'

const MIGRATIONS_TABLE_DDL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version     VARCHAR(20)  NOT NULL PRIMARY KEY,
    name        VARCHAR(200) NOT NULL,
    applied_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`

function connectionOptions(config, extra = {}) {
  return {
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    charset: 'utf8mb4',
    ...(config.ssl ? { ssl: { rejectUnauthorized: false } } : {}),
    ...extra,
  }
}

/** 连接池（应用运行时使用） */
export function createClient(config) {
  const pool = mysql.createPool(connectionOptions(config, {
    database: config.database,
    waitForConnections: true,
    connectionLimit: 10,
  }))

  return {
    dialect: 'mysql',
    migrationsTableDDL: MIGRATIONS_TABLE_DDL,
    async query(sql, params = []) {
      const [rows] = await pool.query(stripReturning(sql), normalizeParams(params))
      return [rows, []]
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
  const conn = await mysql.createConnection(connectionOptions(config, {
    database: config.database || undefined,
    multipleStatements: true,
  }))

  return {
    dialect: 'mysql',
    migrationsTableDDL: MIGRATIONS_TABLE_DDL,
    async query(sql, params = []) {
      const [rows] = await conn.query(stripReturning(sql), normalizeParams(params))
      return [rows, []]
    },
    async exec(sql) {
      await conn.query(sql)
    },
    async ensureDatabase(name) {
      if (!/^[A-Za-z0-9_$-]+$/.test(name)) {
        throw new Error(`数据库名称不合法：${name}`)
      }
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      )
    },
    async listTables() {
      const [rows] = await conn.query('SHOW TABLES')
      return rows.map((row) => Object.values(row)[0])
    },
    async countRows(table) {
      const [rows] = await conn.query(`SELECT COUNT(*) AS c FROM \`${table}\``)
      return rows[0].c
    },
    async close() {
      await conn.end()
    },
  }
}
