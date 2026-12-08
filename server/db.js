/**
 * NAX 数据库抽象层入口
 * ─────────────────────────────────────────────
 * 通过 DB_CLIENT 环境变量选择驱动：
 *   mysql    → mysql2/promise
 *   postgres → pg
 *   sqlite   → Node.js 内置 node:sqlite
 *
 * 业务层统一使用：
 *   const [rows] = await db.query('SELECT ... WHERE id = ?', [id])
 *   const [result] = await db.query('UPDATE ...')
 *   result.affectedRows / result.insertId
 *
 * 占位符统一写 `?`，参数支持 Date / boolean / undefined，
 * 各驱动会完成方言转换（如 PostgreSQL 的 $1）。
 *
 * 驱动按需动态加载：使用 MySQL 时不会加载 pg / node:sqlite。
 */

import { config } from './env.js'
import { isDuplicateError } from './db/sql.js'

const DRIVERS = {
  mysql: () => import('./db/mysql.js'),
  postgres: () => import('./db/postgres.js'),
  sqlite: () => import('./db/sqlite.js'),
}

function assertSupported(client) {
  if (!DRIVERS[client]) {
    throw new Error(`不支持的数据库类型 "${client}"，可选值：mysql、postgres、sqlite`)
  }
}

/** 创建独立连接池（一般无需手动调用，内部单例即可） */
export async function createClient(overrides = {}) {
  const client = overrides.client || config.db.client
  assertSupported(client)
  const driver = await DRIVERS[client]()
  return driver.createClient({ ...config.db, ...overrides, client })
}

/** 创建独立连接，供初始化 / 迁移脚本使用（支持多语句、跨库操作） */
export async function createSession(overrides = {}) {
  const client = overrides.client || config.db.client
  assertSupported(client)
  const driver = await DRIVERS[client]()
  return driver.createSession({ ...config.db, ...overrides, client })
}

let sharedClientPromise = null

function resolveClient() {
  if (!sharedClientPromise) {
    sharedClientPromise = createClient().catch((err) => {
      sharedClientPromise = null // 允许修复配置后重试
      throw err
    })
  }
  return sharedClientPromise
}

const db = {
  /** 当前数据库类型：mysql | postgres | sqlite */
  get client() {
    return config.db.client
  },

  /** 当前数据库方言 */
  get dialect() {
    return config.db.client
  },

  async query(sql, params = []) {
    const client = await resolveClient()
    return client.query(sql, params)
  },

  async exec(sql) {
    const client = await resolveClient()
    return client.exec(sql)
  },

  async close() {
    if (!sharedClientPromise) return
    const client = await sharedClientPromise.catch(() => null)
    sharedClientPromise = null
    if (client) await client.close()
  },
}

export default db

// ── 方言无关的写入辅助 ────────────────────────────

function buildInsert(table, row, ignore) {
  const columns = Object.keys(row)
  const placeholders = columns.map(() => '?').join(', ')
  const prefix = ignore && db.client === 'mysql' ? 'INSERT IGNORE' : 'INSERT'
  let sql = `${prefix} INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`
  if (ignore && db.client !== 'mysql') {
    sql += ' ON CONFLICT DO NOTHING'
  }
  return { sql, values: columns.map((column) => row[column]) }
}

/**
 * 插入一行，返回受影响行数。
 * 注意：table / 列名仅限代码内固定值，不要拼接用户输入。
 */
export async function insert(table, row) {
  const { sql, values } = buildInsert(table, row, false)
  const [result] = await db.query(sql, values)
  return result.affectedRows
}

/** 插入一行并在冲突时忽略，返回是否真正插入（1 / 0） */
export async function insertIgnore(table, row) {
  const { sql, values } = buildInsert(table, row, true)
  const [result] = await db.query(sql, values)
  return result.affectedRows
}

/**
 * 插入或更新一行（UPSERT）。
 * @param {string} table
 * @param {Record<string, any>} row
 * @param {string[]} conflictKeys 冲突判定列（MySQL 忽略此参数，使用主键/唯一索引）
 * @param {string[]} [updateKeys] 冲突时需要更新的列，默认除冲突列外的全部列
 * @returns {Promise<number>} 受影响行数
 */
export async function upsert(table, row, conflictKeys = ['id'], updateKeys) {
  const columns = Object.keys(row)
  const placeholders = columns.map(() => '?').join(', ')
  const updates = (updateKeys || columns.filter((column) => !conflictKeys.includes(column)))
  const values = columns.map((column) => row[column])

  let sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`

  if (db.client === 'mysql') {
    const assignments = updates.length > 0
      ? updates.map((column) => `${column} = VALUES(${column})`).join(', ')
      : `${conflictKeys[0]} = VALUES(${conflictKeys[0]})`
    sql += ` ON DUPLICATE KEY UPDATE ${assignments}`
  } else if (updates.length > 0) {
    const assignments = updates.map((column) => `${column} = excluded.${column}`).join(', ')
    sql += ` ON CONFLICT (${conflictKeys.join(', ')}) DO UPDATE SET ${assignments}`
  } else {
    sql += ' ON CONFLICT DO NOTHING'
  }

  const [result] = await db.query(sql, values)
  return result.affectedRows
}

export { isDuplicateError }
