// Migration v9: Add review columns to categories table.
// Mirrors the nav_links review system (v6).
// review_status: 'pending'/'approved'/'rejected'/'banned'
// User-owned categories going public enter 'pending' review.
import pool from './db.js'

async function migrate() {
  console.log('📦 migrate-v9: Adding review columns to categories table...')
  const conn = await pool.getConnection()
  try {
    // ── 1. review_status ──
    try {
      await conn.query(
        "ALTER TABLE categories ADD COLUMN review_status ENUM('pending','approved','rejected','banned') NOT NULL DEFAULT 'approved' AFTER is_public"
      )
      console.log('✅ Added: categories.review_status')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭  Already exists: categories.review_status')
      } else throw err
    }

    // ── 2. review_reason ──
    try {
      await conn.query(
        'ALTER TABLE categories ADD COLUMN review_reason VARCHAR(500) DEFAULT NULL AFTER review_status'
      )
      console.log('✅ Added: categories.review_reason')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭  Already exists: categories.review_reason')
      } else throw err
    }

    // ── 3. reviewed_by ──
    try {
      await conn.query(
        'ALTER TABLE categories ADD COLUMN reviewed_by INT UNSIGNED DEFAULT NULL AFTER review_reason'
      )
      console.log('✅ Added: categories.reviewed_by')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭  Already exists: categories.reviewed_by')
      } else throw err
    }

    // ── 4. reviewed_at ──
    try {
      await conn.query(
        'ALTER TABLE categories ADD COLUMN reviewed_at DATETIME DEFAULT NULL AFTER reviewed_by'
      )
      console.log('✅ Added: categories.reviewed_at')
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('⏭  Already exists: categories.reviewed_at')
      } else throw err
    }

    // ── 5. Backfill: system categories (user_id IS NULL) → approved ──
    const [sysResult] = await conn.query(
      "UPDATE categories SET review_status = 'approved' WHERE user_id IS NULL AND review_status != 'approved'"
    )
    console.log(`✅ Backfilled ${sysResult.changedRows || 0} system categories → approved`)

    // ── 6. Index ──
    try {
      await conn.query('ALTER TABLE categories ADD INDEX idx_cat_review_status (review_status)')
      console.log('✅ Added index: idx_cat_review_status')
    } catch (err) {
      if (err.code === 'ER_DUP_KEYNAME') {
        console.log('⏭  Index already exists: idx_cat_review_status')
      } else {
        console.log('⏭  Index skipped:', err.message)
      }
    }

    // ── Verify ──
    console.log('\n📋 Verification:')
    const [cols] = await conn.query(
      "SELECT COLUMN_NAME, COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'categories' AND COLUMN_NAME IN ('review_status','review_reason','reviewed_by','reviewed_at')"
    )
    for (const c of cols) {
      console.log(`  categories.${c.COLUMN_NAME} — ${c.COLUMN_TYPE}`)
    }
    console.log('\n🎉 migrate-v9 complete!')
  } catch (err) {
    console.error('❌ migrate-v9 failed:', err.message)
    process.exit(1)
  } finally {
    conn.release()
    await pool.end()
  }
}

migrate()
