// Migration v8: Add hide_nav_pref column to separate preference from permission.
// hide_default_nav = PERMISSION (admin-granted, never user-modified)
// hide_nav_pref    = PREFERENCE (user toggle, NULL = use permission as default)
import pool from './db.js'

async function migrate() {
  console.log('📦 migrate-v8: Adding hide_nav_pref column to users table...')
  const conn = await pool.getConnection()
  try {
    await conn.query(
      "ALTER TABLE users ADD COLUMN hide_nav_pref TINYINT(1) DEFAULT NULL COMMENT 'User toggle preference for hiding default nav (NULL=use permission)'"
    )
    console.log('✅ migrate-v8: hide_nav_pref column added.')
  } catch (err) {
    if (err.code === 'ER_DUP_FIELDNAME') {
      console.log('⏭️  migrate-v8: hide_nav_pref already exists, skipping.')
    } else {
      console.error('❌ migrate-v8 failed:', err.message)
      process.exit(1)
    }
  } finally {
    conn.release()
    await pool.end()
  }
}

migrate()
