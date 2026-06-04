// ============================================================
// NAX v2 Migration — Add user ownership & permissions
// Run: node server/migrate-v2.js
// Idempotent — safe to run multiple times
// ============================================================

import mysql from 'mysql2/promise'
import { readFileSync, existsSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, resolve } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))

// Load .env manually (same as db.js — no dotenv dependency)
function loadEnv() {
  const envPath = resolve(__dirname, '..', '.env')
  if (!existsSync(envPath)) return
  const content = readFileSync(envPath, 'utf-8')
  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    const key = trimmed.slice(0, eqIdx).trim()
    let value = trimmed.slice(eqIdx + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (!process.env[key]) {
      process.env[key] = value
    }
  }
}
loadEnv()

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'nax_nav',
  waitForConnections: true,
  connectionLimit: 1,
})

async function migrate() {
  console.log('[migrate-v2] Starting migration...\n')

  // ── 1. Check if columns exist ──────────────────
  const [catCols] = await pool.query("SHOW COLUMNS FROM categories LIKE 'user_id'")
  const [linkCols] = await pool.query("SHOW COLUMNS FROM nav_links LIKE 'user_id'")
  const [userCols] = await pool.query("SHOW COLUMNS FROM users LIKE 'max_categories'")

  // ── 2. Add columns to categories ────────────────
  if (catCols.length === 0) {
    console.log('[migrate] Adding user_id + is_public to categories...')
    await pool.query(`
      ALTER TABLE categories
        ADD COLUMN user_id INT UNSIGNED DEFAULT NULL AFTER sort_order,
        ADD COLUMN is_public TINYINT(1) NOT NULL DEFAULT 0 AFTER user_id,
        ADD INDEX idx_cat_user (user_id),
        ADD INDEX idx_cat_public (is_public),
        ADD CONSTRAINT fk_categories_user
          FOREIGN KEY (user_id) REFERENCES users(id)
          ON DELETE CASCADE ON UPDATE CASCADE
    `)
    console.log('[migrate] ✓ categories columns added')
  } else {
    console.log('[migrate] - categories columns already exist')
  }

  // ── 3. Add columns to nav_links ────────────────
  if (linkCols.length === 0) {
    console.log('[migrate] Adding user_id + is_public to nav_links...')
    await pool.query(`
      ALTER TABLE nav_links
        ADD COLUMN user_id INT UNSIGNED DEFAULT NULL AFTER sort_order,
        ADD COLUMN is_public TINYINT(1) NOT NULL DEFAULT 0 AFTER user_id,
        ADD INDEX idx_link_user (user_id),
        ADD INDEX idx_link_public (is_public),
        ADD CONSTRAINT fk_nav_links_user
          FOREIGN KEY (user_id) REFERENCES users(id)
          ON DELETE CASCADE ON UPDATE CASCADE
    `)
    console.log('[migrate] ✓ nav_links columns added')
  } else {
    console.log('[migrate] - nav_links columns already exist')
  }

  // ── 4. Add permission columns to users ──────────
  if (userCols.length === 0) {
    console.log('[migrate] Adding permission columns to users...')
    await pool.query(`
      ALTER TABLE users
        ADD COLUMN max_categories INT UNSIGNED NOT NULL DEFAULT 20 AFTER is_admin,
        ADD COLUMN max_links INT UNSIGNED NOT NULL DEFAULT 50 AFTER max_categories,
        ADD COLUMN can_create_links TINYINT(1) NOT NULL DEFAULT 1 AFTER max_links,
        ADD COLUMN can_edit_links TINYINT(1) NOT NULL DEFAULT 1 AFTER can_create_links,
        ADD COLUMN can_delete_links TINYINT(1) NOT NULL DEFAULT 1 AFTER can_edit_links
    `)
    console.log('[migrate] ✓ users permission columns added')
  } else {
    console.log('[migrate] - users permission columns already exist')
  }

  // ── 5. Backfill: assign existing data to first admin ──
  const [admin] = await pool.query(
    'SELECT id FROM users WHERE is_admin = 1 ORDER BY id ASC LIMIT 1'
  )
  if (admin.length > 0) {
    const adminId = admin[0].id

    // Check if there are unowned categories
    const [orphanCats] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM categories WHERE user_id IS NULL'
    )
    if (orphanCats[0].cnt > 0) {
      await pool.query(
        'UPDATE categories SET user_id = ?, is_public = 1 WHERE user_id IS NULL',
        [adminId]
      )
      console.log(`[migrate] ✓ Backfilled ${orphanCats[0].cnt} categories → admin #${adminId}`)
    } else {
      console.log('[migrate] - No orphan categories to backfill')
    }

    const [orphanLinks] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM nav_links WHERE user_id IS NULL'
    )
    if (orphanLinks[0].cnt > 0) {
      await pool.query(
        'UPDATE nav_links SET user_id = ?, is_public = 1 WHERE user_id IS NULL',
        [adminId]
      )
      console.log(`[migrate] ✓ Backfilled ${orphanLinks[0].cnt} nav_links → admin #${adminId}`)
    } else {
      console.log('[migrate] - No orphan nav_links to backfill')
    }
  } else {
    console.log('[migrate] ⚠ No admin user found — skipping backfill')
  }

  console.log('\n[migrate-v2] Migration complete ✓')
  await pool.end()
}

migrate().catch(err => {
  console.error('[migrate-v2] FAILED:', err.message)
  process.exit(1)
})
