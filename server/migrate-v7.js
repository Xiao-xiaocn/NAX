import pool from './db.js'

async function migrate() {
  console.log('📦 migrate-v7: Adding can_use_ai column to users table...')
  const conn = await pool.getConnection()
  try {
    await conn.query("ALTER TABLE users ADD COLUMN can_use_ai TINYINT(1) NOT NULL DEFAULT 1")
    console.log('✅ migrate-v7: can_use_ai column added.')
  } catch (err) {
    if (err.code === 'ER_DUP_FIELDNAME') {
      console.log('⏭️  migrate-v7: can_use_ai already exists, skipping.')
    } else {
      console.error('❌ migrate-v7 failed:', err.message)
      process.exit(1)
    }
  } finally {
    conn.release()
    await pool.end()
  }
}

migrate()
