/**
 * 跨数据库 SQL 工具
 * ─────────────────────────────────────────────
 * 业务层统一使用 `?` 占位符与 JS 原生参数（Date / boolean / undefined），
 * 由各驱动适配器在这里做方言无关的归一化处理。
 */

/**
 * 将 JS Date 格式化为本地时间字符串（YYYY-MM-DD HH:mm:ss）。
 * MySQL DATETIME、PostgreSQL TIMESTAMP、SQLite TEXT 均可直接使用，
 * 保证三种数据库的写入与比较口径一致。
 */
export function formatDateTime(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * 归一化查询参数：
 *  - undefined → null（否则 mysql2 / node:sqlite 会报错）
 *  - boolean → 0 / 1（PG SMALLINT、SQLite INTEGER 语义一致）
 *  - Date → 本地时间字符串
 */
export function normalizeParams(params = []) {
  return params.map((value) => {
    if (value === undefined) return null
    if (typeof value === 'boolean') return value ? 1 : 0
    if (value instanceof Date) return formatDateTime(value)
    return value
  })
}

/**
 * 将 `?` 占位符转换为 PostgreSQL 的 `$1, $2 ...`。
 * 跳过单引号字符串与双引号标识符内部的问号。
 */
export function toPgPlaceholders(sql) {
  let out = ''
  let index = 0
  let i = 0
  let inSingle = false
  let inDouble = false

  while (i < sql.length) {
    const ch = sql[i]

    if (inSingle) {
      out += ch
      if (ch === "'") {
        if (sql[i + 1] === "'") { // SQL 转义的单引号 ''
          out += sql[i + 1]
          i += 2
          continue
        }
        inSingle = false
      }
      i++
      continue
    }

    if (inDouble) {
      out += ch
      if (ch === '"') inDouble = false
      i++
      continue
    }

    if (ch === "'") { inSingle = true; out += ch; i++; continue }
    if (ch === '"') { inDouble = true; out += ch; i++; continue }

    if (ch === '?') {
      index++
      out += `$${index}`
      i++
      continue
    }

    out += ch
    i++
  }

  return out
}

/**
 * 移除语句末尾的 `RETURNING ...` 子句。
 * MySQL / SQLite 不支持 RETURNING，自增 ID 由驱动自身返回。
 */
export function stripReturning(sql) {
  return sql.replace(/\s+RETURNING\s+[^;]+;?\s*$/i, '')
}

/** 是否为唯一约束冲突错误（三种数据库统一判断） */
export function isDuplicateError(err) {
  if (!err) return false
  if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') return true
  return err.code === 'ERR_SQLITE_ERROR' && /UNIQUE constraint failed/i.test(err.message || '')
}

/** SQLite 中需要转换为 Date 的时间列 */
const DATETIME_COLUMNS = new Set([
  'created_at',
  'updated_at',
  'reviewed_at',
  'expires_at',
  'applied_at',
])

/**
 * SQLite 以 TEXT 存储时间，读取时转换为 Date，
 * 与 MySQL / PostgreSQL 驱动返回 Date 的行为保持一致。
 */
export function normalizeSqliteRow(row) {
  for (const key of Object.keys(row)) {
    const value = row[key]
    if (typeof value === 'string' && DATETIME_COLUMNS.has(key)) {
      const date = new Date(value.includes('T') ? value : value.replace(' ', 'T'))
      if (!Number.isNaN(date.getTime())) row[key] = date
    }
  }
  return row
}
