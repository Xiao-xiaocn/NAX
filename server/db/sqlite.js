/**
 * SQLite 驱动适配（Node.js 内置 node:sqlite，需要 Node.js >= 22.13）
 */

import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync } from 'fs'
import { dirname, isAbsolute, resolve } from 'path'
import { fileURLToPath } from 'url'
import { normalizeParams, normalizeSqliteRow, stripReturning } from './sql.js'

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const MIGRATIONS_TABLE_DDL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version     TEXT NOT NULL PRIMARY KEY,
    name        TEXT NOT NULL,
    applied_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  )
`

function resolveFile(file) {
  if (!file) return resolve(PROJECT_ROOT, 'data', 'nax.db')
  if (file === ':memory:' || isAbsolute(file)) return file
  return resolve(PROJECT_ROOT, file)
}

function openDatabase(config, { create }) {
  const file = resolveFile(config.file)

  if (file !== ':memory:') {
    if (!create && !existsSync(file)) {
      throw new Error(`SQLite 数据库文件不存在：${file}\n请先运行 npm run db:init 初始化数据库`)
    }
    if (create) {
      mkdirSync(dirname(file), { recursive: true })
    }
  }

  const database = new DatabaseSync(file)
  database.exec('PRAGMA foreign_keys = ON')
  return database
}

/** 判断语句是否返回结果集 */
function isReadStatement(sql) {
  return /^\s*(SELECT|WITH|PRAGMA|EXPLAIN)\b/i.test(sql)
}

function createCommon(database) {
  return {
    dialect: 'sqlite',
    migrationsTableDDL: MIGRATIONS_TABLE_DDL,
    async query(sql, params = []) {
      const statement = database.prepare(stripReturning(sql))
      const values = normalizeParams(params)

      if (isReadStatement(sql)) {
        return [statement.all(...values).map(normalizeSqliteRow), []]
      }

      const info = statement.run(...values)
      return [{
        affectedRows: Number(info.changes),
        insertId: Number(info.lastInsertRowid),
      }, []]
    },
    async exec(sql) {
      database.exec(sql)
    },
    async close() {
      database.close()
    },
  }
}

/** 应用运行时连接（文件不存在时给出明确提示） */
export function createClient(config) {
  return createCommon(openDatabase(config, { create: false }))
}

/** 独立连接（初始化、迁移脚本使用；初始化时传 create: true 自动创建文件） */
export async function createSession(config) {
  const database = openDatabase(config, { create: Boolean(config.create) })
  return {
    ...createCommon(database),
    async listTables() {
      const rows = database
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all()
      return rows.map((row) => row.name)
    },
    async countRows(table) {
      const row = database.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get()
      return row.c
    },
  }
}
