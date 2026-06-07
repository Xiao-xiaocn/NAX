// Migration v9: Change hide_default_nav to tristate (NULL = follow global, 1 = force allow, 0 = force deny)
// Previously: TINYINT(1) NOT NULL DEFAULT 0 (binary on/off)
// Now:        TINYINT(1) DEFAULT NULL (tristate, matching can_customize semantics)
import pool from './db.js'

async function migrate() {
  console.log('📦 migrate-v9: Making hide_default_nav tristate (NULL = follow global)...')
  const conn = await pool.getConnection()
  try {
    await conn.query(
      "ALTER TABLE users MODIFY COLUMN hide_default_nav TINYINT(1) DEFAULT NULL COMMENT 'Permission to hide default nav (NULL=follow global, 1=on, 0=off)'"
    )
    console.log('✅ migrate-v9: hide_default_nav column modified to tristate (NULL/0/1).')
  } catch (err) {
    console.error('❌ migrate-v9 failed:', err.message)
    process.exit(1)
  } finally {
    conn.release()
    await pool.end()
  }
}

migrate()
