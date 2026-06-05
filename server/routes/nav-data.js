import { Router } from 'express'
import pool from '../db.js'
import { requireAdmin, requireAuth, optionalAuth } from '../middleware/auth.js'

const router = Router()

// ── Helper: check if user can customize ─────────────
async function checkCustomization(req, res, next) {
  try {
    // Check global setting
    const [rows] = await pool.query(
      "SELECT setting_value FROM settings WHERE setting_key = 'user_customization_enabled'"
    )
    const globalEnabled = rows.length === 0 || rows[0].setting_value !== 'false'

    // Check per-user override
    const [user] = await pool.query(
      'SELECT can_customize FROM users WHERE id = ?',
      [req.user.id],
    )

    const canCustomize = (user[0]?.can_customize === 1)
      || (user[0]?.can_customize !== 0 && globalEnabled)

    if (!canCustomize) {
      return res.status(403).json({ error: '用户自定义功能已被管理员关闭' })
    }
    next()
  } catch (err) {
    console.error('[nav/checkCustomization]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
}

// ═══════════════════════════════════════════════════════
//  PUBLIC: Navigation data (auth-aware visibility)
// ═══════════════════════════════════════════════════════

router.get('/data', optionalAuth, async (req, res) => {
  try {
    // Fetch user preferences (hide_default_nav, can_customize) for authenticated users
    if (req.user && !req.user.is_admin) {
      try {
        const [prefs] = await pool.query(
          'SELECT hide_default_nav, can_customize FROM users WHERE id = ?',
          [req.user.id],
        )
        if (prefs.length > 0) {
          req.user.hide_default_nav = !!prefs[0].hide_default_nav
          req.user.can_customize = prefs[0].can_customize // null | 0 | 1
        }
      } catch { /* ignore — non-critical */ }
    }

    // Query global customization setting + super admin ID
    let customizationEnabled = true
    let superAdminId = null
    try {
      const [settingRows] = await pool.query(
        "SELECT setting_value FROM settings WHERE setting_key = 'user_customization_enabled'"
      )
      if (settingRows.length > 0) {
        customizationEnabled = settingRows[0].setting_value !== 'false'
      }

      const [saRows] = await pool.query(
        'SELECT id FROM users WHERE is_super_admin = 1 LIMIT 1'
      )
      if (saRows.length > 0) superAdminId = saRows[0].id
    } catch { /* ignore — keep defaults */ }

    let catWhere, linkWhere, catParams, linkParams

    if (req.user && req.user.is_admin) {
      // Admin: see everything (including rejected/banned for review purposes)
      catWhere = '1=1'
      linkWhere = '1=1'
      catParams = []
      linkParams = []
    } else if (req.user) {
      // Determine if user can customize
      const canCustomize = req.user.can_customize === 1
        || (req.user.can_customize !== 0 && customizationEnabled)

      // Determine if user hides default nav
      const hideDefault = req.user.hide_default_nav && canCustomize

      if (hideDefault) {
        // Only own items
        catWhere = '(user_id = ?)'
        linkWhere = '(l.user_id = ?)'
        catParams = [req.user.id]
        linkParams = [req.user.id]
      } else {
        // Default items (user_id IS NULL or super admin's) + own items
        if (superAdminId && superAdminId !== req.user.id) {
          catWhere = '(user_id IS NULL OR user_id = ? OR user_id = ?)'
          linkWhere = '(l.user_id IS NULL OR l.user_id = ? OR l.user_id = ?)'
          catParams = [req.user.id, superAdminId]
          linkParams = [req.user.id, superAdminId]
        } else {
          catWhere = '(user_id IS NULL OR user_id = ?)'
          linkWhere = '(l.user_id IS NULL OR l.user_id = ?)'
          catParams = [req.user.id]
          linkParams = [req.user.id]
        }
      }
    } else {
      // Anonymous: only public items
      catWhere = 'is_public = 1'
      linkWhere = 'l.is_public = 1'
      catParams = []
      linkParams = []
    }

    const [categories] = await pool.query(
      `SELECT * FROM categories WHERE ${catWhere} ORDER BY sort_order ASC, id ASC`,
      catParams,
    )

    // Build review status filter for non-admin users
    let reviewFilter = ''
    if (!req.user || !req.user.is_admin) {
      if (req.user) {
        // Authenticated non-admin: show approved + own pending, hide rejected/banned
        reviewFilter = " AND (l.review_status = 'approved' OR (l.review_status = 'pending' AND l.user_id = ?))"
        linkParams.push(req.user.id)
      } else {
        // Anonymous: only show approved public links
        reviewFilter = " AND l.review_status = 'approved'"
      }
    }
    // Admin: no review filter — sees everything

    const [links] = await pool.query(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count, u.username AS owner_username
       FROM nav_links l
       LEFT JOIN (
         SELECT link_id, COUNT(*) AS click_count
         FROM clicks
         GROUP BY link_id
       ) c ON l.id = c.link_id
       LEFT JOIN users u ON l.user_id = u.id
       WHERE ${linkWhere}${reviewFilter}
       ORDER BY l.category_id ASC, l.sort_order ASC, l.id ASC`,
      linkParams,
    )

    for (const link of links) {
      if (typeof link.tags === 'string') {
        try { link.tags = JSON.parse(link.tags) } catch { link.tags = [] }
      }
    }

    res.json({ categories, navLinks: links, customizationEnabled })
  } catch (err) {
    console.error('[nav/data]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── POST /api/nav/seed (admin) ────────────────────
// Idempotent: seeds from src/data/navLinks.js

router.post('/seed', requireAdmin, async (_req, res) => {
  try {
    const { categories, navLinks } = await import('../../src/data/navLinks.js')

    let catCount = 0
    for (let i = 0; i < categories.length; i++) {
      const c = categories[i]
      const [r] = await pool.query(
        `INSERT IGNORE INTO categories (id, label, icon, sort_order, is_public) VALUES (?, ?, ?, ?, 1)`,
        [c.id, c.label, c.icon, i],
      )
      if (r.affectedRows > 0) catCount++
    }

    let linkCount = 0
    for (const cat of categories) {
      const links = navLinks.filter((l) => l.category === cat.id)
      for (let li = 0; li < links.length; li++) {
        const l = links[li]
        const [r] = await pool.query(
          `INSERT IGNORE INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, is_public, review_status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'approved')`,
          [l.id, l.title, l.description, l.url, l.icon, JSON.stringify(l.tags || []), cat.id, li],
        )
        if (r.affectedRows > 0) linkCount++
      }
    }

    res.json({
      message: `种子数据已初始化：${catCount} 个分类，${linkCount} 个链接`,
      categories: catCount,
      links: linkCount,
    })
  } catch (err) {
    console.error('[nav/seed]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── Category CRUD (admin) ─────────────────────────

router.post('/categories', requireAdmin, async (req, res) => {
  try {
    const { id, label, icon = 'Hash', is_public = 0 } = req.body
    if (!id || !label) {
      return res.status(400).json({ error: 'id 和 label 为必填字段' })
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return res.status(400).json({ error: 'id 只能包含小写字母、数字和连字符' })
    }

    // Get max sort_order
    const [maxRow] = await pool.query('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM categories')
    const sortOrder = maxRow[0]?.next || 0

    await pool.query(
      'INSERT INTO categories (id, label, icon, sort_order, is_public) VALUES (?, ?, ?, ?, ?)',
      [id, label, icon, sortOrder, is_public ? 1 : 0],
    )

    const [rows] = await pool.query('SELECT * FROM categories WHERE id = ?', [id])
    res.status(201).json({ category: rows[0] })
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: '分类 id 已存在' })
    }
    console.error('[nav/categories]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.put('/categories/reorder', requireAdmin, async (req, res) => {
  try {
    const { orderedIds } = req.body
    if (!Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'orderedIds 必须是数组' })
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await pool.query('UPDATE categories SET sort_order = ? WHERE id = ?', [i, orderedIds[i]])
    }

    res.json({ message: '排序已更新' })
  } catch (err) {
    console.error('[nav/categories/reorder]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.put('/categories/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params
    const { label, icon, is_public } = req.body

    const updates = []
    const params = []
    if (label !== undefined) { updates.push('label = ?'); params.push(label) }
    if (icon !== undefined) { updates.push('icon = ?'); params.push(icon) }
    if (is_public !== undefined) { updates.push('is_public = ?'); params.push(is_public ? 1 : 0) }
    if (updates.length === 0) {
      return res.status(400).json({ error: '无更新字段' })
    }
    params.push(id)

    const [result] = await pool.query(
      `UPDATE categories SET ${updates.join(', ')} WHERE id = ?`,
      params,
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '分类不存在' })
    }

    const [rows] = await pool.query('SELECT * FROM categories WHERE id = ?', [id])
    res.json({ category: rows[0] })
  } catch (err) {
    console.error('[nav/categories]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.delete('/categories/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params

    // Check for existing links
    const [links] = await pool.query(
      'SELECT COUNT(*) AS count FROM nav_links WHERE category_id = ?',
      [id],
    )
    if (links[0]?.count > 0) {
      return res.status(400).json({
        error: `该分类下有 ${links[0].count} 个链接，请先删除或移动链接`,
        linkCount: links[0].count,
      })
    }

    const [result] = await pool.query('DELETE FROM categories WHERE id = ?', [id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '分类不存在' })
    }

    res.json({ message: '分类已删除' })
  } catch (err) {
    console.error('[nav/categories]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── Link CRUD (admin) ─────────────────────────────

router.post('/links', requireAdmin, async (req, res) => {
  try {
    const { id, title, description = '', url, icon = 'Circle', tags = [], category_id, is_public = 0 } = req.body

    if (!id || !title || !url || !category_id) {
      return res.status(400).json({ error: 'id, title, url, category_id 为必填字段' })
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return res.status(400).json({ error: 'id 只能包含小写字母、数字和连字符' })
    }

    // Verify category exists
    const [cat] = await pool.query('SELECT id FROM categories WHERE id = ?', [category_id])
    if (cat.length === 0) {
      return res.status(400).json({ error: '所属分类不存在' })
    }

    // Get max sort_order in this category
    const [maxRow] = await pool.query(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM nav_links WHERE category_id = ?',
      [category_id],
    )
    const sortOrder = maxRow[0]?.next || 0

    await pool.query(
      `INSERT INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, is_public, review_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved')`,
      [id, title, description, url, icon, JSON.stringify(tags), category_id, sortOrder, is_public ? 1 : 0],
    )
    const [rows] = await pool.query(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       WHERE l.id = ?`,
      [id],
    )
    if (typeof rows[0]?.tags === 'string') {
      try { rows[0].tags = JSON.parse(rows[0].tags) } catch { rows[0].tags = [] }
    }

    res.status(201).json({ link: rows[0] })
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: '链接 id 已存在' })
    }
    console.error('[nav/links]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.put('/links/reorder', requireAdmin, async (req, res) => {
  try {
    const { category_id, orderedIds } = req.body
    if (!category_id || !Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'category_id 和 orderedIds 为必填' })
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await pool.query(
        'UPDATE nav_links SET sort_order = ?, category_id = ? WHERE id = ?',
        [i, category_id, orderedIds[i]],
      )
    }

    res.json({ message: '排序已更新' })
  } catch (err) {
    console.error('[nav/links/reorder]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.put('/links/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params
    const { title, description, url, icon, tags, category_id, is_public } = req.body

    const updates = []
    const params = []
    if (title !== undefined) { updates.push('title = ?'); params.push(title) }
    if (description !== undefined) { updates.push('description = ?'); params.push(description) }
    if (url !== undefined) { updates.push('url = ?'); params.push(url) }
    if (icon !== undefined) { updates.push('icon = ?'); params.push(icon) }
    if (tags !== undefined) { updates.push('tags = ?'); params.push(JSON.stringify(tags)) }
    if (is_public !== undefined) { updates.push('is_public = ?'); params.push(is_public ? 1 : 0) }
    if (category_id !== undefined) {
      // Verify new category
      const [cat] = await pool.query('SELECT id FROM categories WHERE id = ?', [category_id])
      if (cat.length === 0) {
        return res.status(400).json({ error: '所属分类不存在' })
      }
      updates.push('category_id = ?')
      params.push(category_id)
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: '无更新字段' })
    }
    params.push(id)

    const [result] = await pool.query(
      `UPDATE nav_links SET ${updates.join(', ')} WHERE id = ?`,
      params,
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }

    const [rows] = await pool.query(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       WHERE l.id = ?`,
      [id],
    )
    if (typeof rows[0]?.tags === 'string') {
      try { rows[0].tags = JSON.parse(rows[0].tags) } catch { rows[0].tags = [] }
    }

    res.json({ link: rows[0] })
  } catch (err) {
    console.error('[nav/links]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.delete('/links/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params

    const [result] = await pool.query('DELETE FROM nav_links WHERE id = ?', [id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }

    res.json({ message: '链接已删除' })
  } catch (err) {
    console.error('[nav/links]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ═══════════════════════════════════════════════════════
//  USER-SCOPED: My Categories (requireAuth, own data only)
// ═══════════════════════════════════════════════════════

router.post('/my/categories', requireAuth, checkCustomization, async (req, res) => {
  try {
    const { id, label, icon = 'Hash', is_public = 0 } = req.body
    if (!id || !label) {
      return res.status(400).json({ error: 'id 和 label 为必填字段' })
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return res.status(400).json({ error: 'id 只能包含小写字母、数字和连字符' })
    }

    // Check user permission
    const [user] = await pool.query('SELECT max_categories FROM users WHERE id = ?', [req.user.id])
    const [count] = await pool.query('SELECT COUNT(*) AS cnt FROM categories WHERE user_id = ?', [req.user.id])
    if (user[0] && count[0].cnt >= user[0].max_categories) {
      return res.status(403).json({ error: `最多创建 ${user[0].max_categories} 个分类` })
    }

    const [maxRow] = await pool.query('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM categories')
    const sortOrder = maxRow[0]?.next || 0

    await pool.query(
      'INSERT INTO categories (id, label, icon, sort_order, user_id, is_public) VALUES (?, ?, ?, ?, ?, ?)',
      [id, label, icon, sortOrder, req.user.id, is_public ? 1 : 0],
    )

    const [rows] = await pool.query('SELECT * FROM categories WHERE id = ?', [id])
    res.status(201).json({ category: rows[0] })
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: '分类 id 已存在' })
    }
    console.error('[nav/my/categories]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.put('/my/categories/reorder', requireAuth, checkCustomization, async (req, res) => {
  try {
    const { orderedIds } = req.body
    if (!Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'orderedIds 必须是数组' })
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await pool.query(
        'UPDATE categories SET sort_order = ? WHERE id = ? AND user_id = ?',
        [i, orderedIds[i], req.user.id],
      )
    }

    res.json({ message: '排序已更新' })
  } catch (err) {
    console.error('[nav/my/categories/reorder]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.put('/my/categories/:id', requireAuth, checkCustomization, async (req, res) => {
  try {
    const { id } = req.params
    const { label, icon, is_public } = req.body

    const updates = []
    const params = []
    if (label !== undefined) { updates.push('label = ?'); params.push(label) }
    if (icon !== undefined) { updates.push('icon = ?'); params.push(icon) }
    if (is_public !== undefined) { updates.push('is_public = ?'); params.push(is_public ? 1 : 0) }
    if (updates.length === 0) {
      return res.status(400).json({ error: '无更新字段' })
    }
    params.push(id, req.user.id)

    const [result] = await pool.query(
      `UPDATE categories SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`,
      params,
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '分类不存在或无权操作' })
    }

    const [rows] = await pool.query('SELECT * FROM categories WHERE id = ?', [id])
    res.json({ category: rows[0] })
  } catch (err) {
    console.error('[nav/my/categories]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.delete('/my/categories/:id', requireAuth, checkCustomization, async (req, res) => {
  try {
    const { id } = req.params

    const [links] = await pool.query(
      'SELECT COUNT(*) AS count FROM nav_links WHERE category_id = ? AND user_id = ?',
      [id, req.user.id],
    )
    if (links[0]?.count > 0) {
      return res.status(400).json({ error: '该分类下有链接，请先删除或移动' })
    }

    const [result] = await pool.query(
      'DELETE FROM categories WHERE id = ? AND user_id = ?',
      [id, req.user.id],
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '分类不存在或无权操作' })
    }

    res.json({ message: '分类已删除' })
  } catch (err) {
    console.error('[nav/my/categories]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ═══════════════════════════════════════════════════════
//  USER-SCOPED: My Links (requireAuth, own data only)
// ═══════════════════════════════════════════════════════

router.post('/my/links', requireAuth, checkCustomization, async (req, res) => {
  try {
    const { id, title, description = '', url, icon = 'Circle', tags = [], category_id, is_public = 0 } = req.body
    if (!id || !title || !url || !category_id) {
      return res.status(400).json({ error: 'id, title, url, category_id 为必填字段' })
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return res.status(400).json({ error: 'id 只能包含小写字母、数字和连字符' })
    }

    // Check user permissions
    const [user] = await pool.query(
      'SELECT max_links, can_create_links FROM users WHERE id = ?',
      [req.user.id],
    )
    if (user[0] && !user[0].can_create_links) {
      return res.status(403).json({ error: '无创建链接权限' })
    }
    const [count] = await pool.query('SELECT COUNT(*) AS cnt FROM nav_links WHERE user_id = ?', [req.user.id])
    if (user[0] && count[0].cnt >= user[0].max_links) {
      return res.status(403).json({ error: `最多创建 ${user[0].max_links} 个链接` })
    }

    // Verify category belongs to this user (not a system/admin category)
    const [cat] = await pool.query(
      'SELECT id, user_id FROM categories WHERE id = ?',
      [category_id],
    )
    if (cat.length === 0) {
      return res.status(400).json({ error: '所属分类不存在' })
    }
    if (cat[0].user_id !== null && cat[0].user_id !== req.user.id) {
      return res.status(403).json({ error: '不能在其他用户的分类下创建链接' })
    }

    const [maxRow] = await pool.query(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM nav_links WHERE category_id = ?',
      [category_id],
    )
    const sortOrder = maxRow[0]?.next || 0

    await pool.query(
      `INSERT INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, user_id, is_public, review_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [id, title, description, url, icon, JSON.stringify(tags), category_id, sortOrder, req.user.id, is_public ? 1 : 0],
    )

    const [rows] = await pool.query(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       WHERE l.id = ?`,
      [id],
    )
    if (typeof rows[0]?.tags === 'string') {
      try { rows[0].tags = JSON.parse(rows[0].tags) } catch { rows[0].tags = [] }
    }

    res.status(201).json({ link: rows[0] })
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: '链接 id 已存在' })
    }
    console.error('[nav/my/links]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.put('/my/links/reorder', requireAuth, checkCustomization, async (req, res) => {
  try {
    const { category_id, orderedIds } = req.body
    if (!category_id || !Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'category_id 和 orderedIds 为必填' })
    }

    // Verify target category belongs to user or is a system category
    const [cat] = await pool.query(
      'SELECT id, user_id FROM categories WHERE id = ?',
      [category_id],
    )
    if (cat.length === 0) {
      return res.status(400).json({ error: '目标分类不存在' })
    }
    if (cat[0].user_id !== null && cat[0].user_id !== req.user.id) {
      return res.status(403).json({ error: '不能将链接移动到其他用户的分类' })
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await pool.query(
        'UPDATE nav_links SET sort_order = ?, category_id = ? WHERE id = ? AND user_id = ?',
        [i, category_id, orderedIds[i], req.user.id],
      )
    }

    res.json({ message: '排序已更新' })
  } catch (err) {
    console.error('[nav/my/links/reorder]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.put('/my/links/:id', requireAuth, checkCustomization, async (req, res) => {
  try {
    const { id } = req.params
    const { title, description, url, icon, tags, category_id, is_public } = req.body

    // Check ownership
    const [own] = await pool.query('SELECT user_id FROM nav_links WHERE id = ?', [id])
    if (own.length === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }
    if (own[0].user_id !== req.user.id) {
      // Also check edit permission
      const [user] = await pool.query('SELECT can_edit_links FROM users WHERE id = ?', [req.user.id])
      if (!user[0]?.can_edit_links) {
        return res.status(403).json({ error: '无权编辑此链接' })
      }
    }

    const updates = []
    const params = []
    if (title !== undefined) { updates.push('title = ?'); params.push(title) }
    if (description !== undefined) { updates.push('description = ?'); params.push(description) }
    if (url !== undefined) { updates.push('url = ?'); params.push(url) }
    if (icon !== undefined) { updates.push('icon = ?'); params.push(icon) }
    if (tags !== undefined) { updates.push('tags = ?'); params.push(JSON.stringify(tags)) }
    if (is_public !== undefined) { updates.push('is_public = ?'); params.push(is_public ? 1 : 0) }
    if (category_id !== undefined) {
      // Verify target category belongs to user or is a system category
      const [cat] = await pool.query(
        'SELECT id, user_id FROM categories WHERE id = ?',
        [category_id],
      )
      if (cat.length === 0) {
        return res.status(400).json({ error: '目标分类不存在' })
      }
      if (cat[0].user_id !== null && cat[0].user_id !== req.user.id) {
        return res.status(403).json({ error: '不能将链接移动到其他用户的分类' })
      }
      updates.push('category_id = ?')
      params.push(category_id)
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: '无更新字段' })
    }
    params.push(id, req.user.id)

    const [result] = await pool.query(
      `UPDATE nav_links SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`,
      params,
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '链接不存在或无权操作' })
    }

    const [rows] = await pool.query(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       WHERE l.id = ?`,
      [id],
    )
    if (typeof rows[0]?.tags === 'string') {
      try { rows[0].tags = JSON.parse(rows[0].tags) } catch { rows[0].tags = [] }
    }

    res.json({ link: rows[0] })
  } catch (err) {
    console.error('[nav/my/links]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.delete('/my/links/:id', requireAuth, checkCustomization, async (req, res) => {
  try {
    const { id } = req.params

    // Check ownership
    const [own] = await pool.query('SELECT user_id FROM nav_links WHERE id = ?', [id])
    if (own.length === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }

    // Check delete permission
    const [user] = await pool.query('SELECT can_delete_links FROM users WHERE id = ?', [req.user.id])
    if (!user[0]?.can_delete_links && own[0].user_id !== req.user.id) {
      return res.status(403).json({ error: '无权删除此链接' })
    }

    const [result] = await pool.query(
      'DELETE FROM nav_links WHERE id = ? AND user_id = ?',
      [id, req.user.id],
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '链接不存在或无权操作' })
    }

    res.json({ message: '链接已删除' })
  } catch (err) {
    console.error('[nav/my/links]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

// ── Export / Import ────────────────────────────────

router.post('/export', requireAdmin, async (_req, res) => {
  try {
    const [categories] = await pool.query('SELECT * FROM categories ORDER BY sort_order')
    const [links] = await pool.query(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       ORDER BY l.category_id, l.sort_order`,
    )
    for (const link of links) {
      if (typeof link.tags === 'string') {
        try { link.tags = JSON.parse(link.tags) } catch { link.tags = [] }
      }
    }

    res.json({
      exportedAt: new Date().toISOString(),
      version: '1.0',
      data: { categories, navLinks: links },
    })
  } catch (err) {
    console.error('[nav/export]', err)
    res.status(500).json({ error: '服务器内部错误' })
  }
})

router.post('/import', requireAdmin, async (req, res) => {
  try {
    const { data, mode = 'replace' } = req.body
    if (!data || !Array.isArray(data.categories) || !Array.isArray(data.navLinks)) {
      return res.status(400).json({ error: '数据格式错误：需要 { categories: [...], navLinks: [...] }' })
    }

    if (mode === 'replace') {
      // Delete in correct order (FK constraints)
      await pool.query('DELETE FROM nav_links')
      await pool.query('DELETE FROM categories')
    }

    // Insert categories first
    let catCount = 0
    for (let i = 0; i < data.categories.length; i++) {
      const c = data.categories[i]
      const [r] = await pool.query(
        mode === 'replace'
          ? 'INSERT INTO categories (id, label, icon, sort_order) VALUES (?, ?, ?, ?)'
          : `INSERT INTO categories (id, label, icon, sort_order) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE label = VALUES(label), icon = VALUES(icon), sort_order = VALUES(sort_order)`,
        [c.id, c.label, c.icon || 'Hash', c.sort_order ?? i],
      )
      if (r.affectedRows > 0) catCount++
    }

    // Then insert links
    let linkCount = 0
    for (const link of data.navLinks) {
      const tags = Array.isArray(link.tags) ? JSON.stringify(link.tags) : (link.tags || '[]')
      const [r] = await pool.query(
        mode === 'replace'
          ? `INSERT INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          : `INSERT INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE title = VALUES(title), description = VALUES(description),
             url = VALUES(url), icon = VALUES(icon), tags = VALUES(tags),
             category_id = VALUES(category_id), sort_order = VALUES(sort_order)`,
        [link.id, link.title, link.description || '', link.url, link.icon || 'Circle', tags, link.category_id, link.sort_order ?? 0],
      )
      if (r.affectedRows > 0) linkCount++
    }

    res.json({
      message: `导入完成：${catCount} 个分类，${linkCount} 个链接`,
      mode,
      categories: catCount,
      links: linkCount,
    })
  } catch (err) {
    console.error('[nav/import]', err)
    res.status(500).json({ error: '导入失败，请检查数据格式' })
  }
})

export default router
