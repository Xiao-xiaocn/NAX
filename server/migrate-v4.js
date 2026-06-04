// migrate-v4.js — 添加超级管理员 (is_super_admin) 角色字段
import pool from './db.js'

async function migrate() {
  console.log('[migrate-v4] 开始 v4 迁移：添加超级管理员字段...\n')

  try {
    // 1. 添加 is_super_admin 列
    console.log('[1/3] 添加 is_super_admin 列...')
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN is_super_admin TINYINT(1) NOT NULL DEFAULT 0
      AFTER is_admin
    `)
    console.log('  ✓ is_super_admin 列已添加')

    // 2. 将现有最早的管理员设为超级管理员
    console.log('[2/3] 设置超级管理员（最早注册的管理员）...')
    const [result] = await pool.query(`
      UPDATE users SET is_super_admin = 1
      WHERE is_admin = 1
      ORDER BY id ASC
      LIMIT 1
    `)
    if (result.affectedRows > 0) {
      const [superAdmin] = await pool.query(
        'SELECT id, username, email FROM users WHERE is_super_admin = 1'
      )
      console.log(`  ✓ 超级管理员: ${superAdmin[0].username} (id=${superAdmin[0].id}, ${superAdmin[0].email})`)
    } else {
      console.log('  ⚠ 未找到管理员用户，跳过')
    }

    // 3. 验证
    console.log('[3/3] 验证...')
    const [users] = await pool.query(
      'SELECT id, username, is_admin, is_super_admin FROM users ORDER BY id'
    )
    for (const u of users) {
      const badges = []
      if (u.is_admin) badges.push('admin')
      if (u.is_super_admin) badges.push('super')
      console.log(`  ${u.id}. ${u.username} → ${badges.join('+') || 'user'}`)
    }

    console.log('\n[migrate-v4] ✅ v4 迁移完成')
    process.exit(0)
  } catch (err) {
    if (err.code === 'ER_DUP_FIELDNAME') {
      console.log('  ⚠ is_super_admin 列已存在，跳过添加')
      // 仍然尝试设置超管
      const [result] = await pool.query(`
        UPDATE users SET is_super_admin = 1
        WHERE is_admin = 1 AND is_super_admin = 0
        ORDER BY id ASC
        LIMIT 1
      `)
      if (result.affectedRows > 0) {
        const [sa] = await pool.query(
          'SELECT username FROM users WHERE is_super_admin = 1'
        )
        console.log(`  ✓ 超级管理员: ${sa[0].username}`)
      }
      console.log('\n[migrate-v4] ✅ v4 迁移完成（列已存在）')
      process.exit(0)
    }
    console.error('[migrate-v4] ❌ 迁移失败:', err.message)
    process.exit(1)
  }
}

migrate()
