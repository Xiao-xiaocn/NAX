import { Router } from 'express'
import pool, { insert, insertIgnore, upsert, isDuplicateError } from '../db.js'
import { requireAdmin, requireAuth, optionalAuth } from '../middleware/auth.js'

const router = Router()

// ── URL protocol whitelist (prevents javascript:/data: XSS) ──
function isValidHttpUrl(url) {
  if (!url || typeof url !== 'string') return false
  try {
    const parsed = new URL(url.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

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

// ── Visibility: 0=private, 2=login-only, 1=public (anonymous visible) ──
function normalizeVisibility(value) {
  if (value === 2 || value === '2' || value === 'members' || value === 'login') return 2
  if (value === 1 || value === true || value === '1' || value === 'public') return 1
  return 0
}

function visibilityRank(value) {
  const v = Number(value) || 0
  if (v === 1) return 2
  if (v === 2) return 1
  return 0
}

// ── A link can never be broader than its category ──
// Effective scope = min(link scope, category scope)
function clampVisibilityToCategory(linkVisibility, categoryVisibility) {
  const link = normalizeVisibility(linkVisibility)
  const cat = normalizeVisibility(categoryVisibility)
  return visibilityRank(link) <= visibilityRank(cat) ? link : cat
}

// Narrow every existing link in the category to the category's new scope
async function clampCategoryLinks(categoryId, categoryVisibility) {
  const visibility = normalizeVisibility(categoryVisibility)
  if (visibility === 1) return // widest scope — nothing to clamp
  if (visibility === 2) {
    await pool.query(
      'UPDATE nav_links SET is_public = 2 WHERE category_id = ? AND is_public = 1',
      [categoryId],
    )
    return
  }
  // Category turned private: force all links private, owned links auto-approved
  await pool.query(
    "UPDATE nav_links SET is_public = 0, review_status = 'approved', review_reason = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE category_id = ? AND is_public > 0",
    [categoryId],
  )
}

// ── Helper: revert category to private if no shared links remain ──
async function revertCategoryIfNoPublicLinks(categoryId) {
  const [publicLinks] = await pool.query(
    'SELECT COUNT(*) as cnt FROM nav_links WHERE category_id = ? AND is_public > 0',
    [categoryId]
  )
  if (publicLinks[0].cnt === 0) {
    await pool.query(
      "UPDATE categories SET is_public = 0, review_status = 'approved', review_reason = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ? AND is_public > 0",
      [categoryId]
    )
  }
}

// ═══════════════════════════════════════════════════════
//  PUBLIC: Navigation data (auth-aware visibility)
// ═══════════════════════════════════════════════════════

router.get('/data', optionalAuth, async (req, res) => {
  try {
    // Query global settings first (needed for tristate permission resolution)
    let customizationEnabled = true
    let hideDefaultNavEnabled = true
    try {
      const [settingRows] = await pool.query(
        "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('user_customization_enabled', 'user_hide_default_nav_enabled')"
      )
      for (const row of settingRows) {
        if (row.setting_key === 'user_customization_enabled') {
          customizationEnabled = row.setting_value !== 'false'
        } else if (row.setting_key === 'user_hide_default_nav_enabled') {
          hideDefaultNavEnabled = row.setting_value !== 'false'
        }
      }
    } catch { /* ignore — keep defaults */ }

    // Re-validate role and preferences from the database — JWT claims may be stale
    // (e.g. a demoted admin's old token must not keep the admin view).
    if (req.user) {
      try {
        const [dbUsers] = await pool.query(
          'SELECT is_admin, is_super_admin, hide_default_nav, hide_nav_pref, can_customize FROM users WHERE id = ?',
          [req.user.id],
        )
        if (dbUsers.length === 0) {
          req.user = null
        } else {
          const dbUser = dbUsers[0]
          req.user.is_admin = !!(dbUser.is_admin || dbUser.is_super_admin)
          req.user.is_super_admin = !!dbUser.is_super_admin
          // hide_default_nav = PERMISSION (tristate: null/0/1), hide_nav_pref = user PREFERENCE
          const hideRaw = dbUser.hide_default_nav
          const perm = hideRaw === 1 || (hideRaw !== 0 && hideDefaultNavEnabled)
          const pref = dbUser.hide_nav_pref
          req.user.hide_default_nav = pref !== null ? !!pref : perm
          req.user.can_customize = dbUser.can_customize
        }
      } catch {
        req.user = null
      }
    }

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

      // Determine if user hides default nav (permission + global toggle, independent of can_customize)
      const hideDefault = req.user.hide_default_nav && hideDefaultNavEnabled

      if (hideDefault) {
        // Only the user's own items — hide system defaults (except public system categories containing user's links)
        catWhere = '(user_id = ? OR (user_id IS NULL AND is_public > 0))'
        linkWhere = 'l.user_id = ?'
        catParams = [req.user.id]
        linkParams = [req.user.id]
      } else {
        // System defaults (shared) + own items + other users' APPROVED shared items
        catWhere = "((user_id IS NULL AND is_public > 0) OR user_id = ? OR (is_public > 0 AND user_id IS NOT NULL AND review_status = 'approved'))"
        linkWhere = '((l.user_id IS NULL AND l.is_public > 0) OR l.user_id = ? OR (l.is_public > 0 AND l.user_id IS NOT NULL))'
        catParams = [req.user.id]
        linkParams = [req.user.id]
      }
    } else {
      // Anonymous: only APPROVED public items
      catWhere = "is_public = 1 AND review_status = 'approved'"
      linkWhere = "l.is_public = 1 AND l.review_status = 'approved'"
      catParams = []
      linkParams = []
    }

    // Sort: user's own categories first, then system defaults, then by sort_order
    let catOrderBy
    if (req.user && !req.user.is_admin) {
      catOrderBy = `CASE WHEN user_id = ? THEN 0 ELSE 1 END, sort_order ASC, id ASC`
      catParams.push(req.user.id)
    } else {
      catOrderBy = `sort_order ASC, id ASC`
    }

    const [categories] = await pool.query(
      `SELECT * FROM categories WHERE ${catWhere} ORDER BY ${catOrderBy}`,
      catParams,
    )

    // Build review status filter for non-admin users
    let reviewFilter = ''
    if (!req.user || !req.user.is_admin) {
      if (req.user) {
        // Authenticated non-admin: show approved + own pending + own rejected (banned stays hidden)
        reviewFilter = " AND (l.review_status = 'approved' OR (l.user_id = ? AND l.review_status IN ('pending', 'rejected')))"
        linkParams.push(req.user.id)
      } else {
        // Anonymous: only show approved public links
        reviewFilter = " AND l.review_status = 'approved'"
      }
    }
    // Admin: no review filter — sees everything

    // User's own links first (within each category)
    let linkOrderBy
    if (req.user && !req.user.is_admin) {
      linkOrderBy = `l.category_id ASC, CASE WHEN l.user_id = ? THEN 0 ELSE 1 END, l.sort_order ASC, l.id ASC`
      linkParams.push(req.user.id)
    } else {
      linkOrderBy = `l.category_id ASC, l.sort_order ASC, l.id ASC`
    }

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
       ORDER BY ${linkOrderBy}`,
      linkParams,
    )

    for (const link of links) {
      if (typeof link.tags === 'string') {
        try { link.tags = JSON.parse(link.tags) } catch { link.tags = [] }
      }
    }

    // For non-admin users: hide categories that have no visible links
    // (e.g. a public approved category whose links are all private/pending)
    // Exception: category owners can always see their own categories (even empty)
    let visibleCategories = categories
    if (!req.user || !req.user.is_admin) {
      const visibleCategoryIds = new Set(links.map(l => l.category_id))
      visibleCategories = categories.filter(c =>
        visibleCategoryIds.has(c.id) || (req.user && c.user_id === req.user.id)
      )
    }

    // A link's scope can never exceed its category's scope, and links in
    // categories the viewer cannot see must not be returned at all.
    const categoryScope = new Map(categories.map(c => [c.id, normalizeVisibility(c.is_public)]))
    const allowedCategoryIds = new Set(visibleCategories.map(c => c.id))
    const visibleLinks = links
      .filter(l => allowedCategoryIds.has(l.category_id))
      .map(l => ({
        ...l,
        is_public: clampVisibilityToCategory(l.is_public, categoryScope.get(l.category_id) ?? 0),
      }))

    res.json({ categories: visibleCategories, navLinks: visibleLinks, customizationEnabled })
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
      const affected = await insertIgnore('categories', {
        id: c.id,
        label: c.label,
        icon: c.icon,
        sort_order: i,
        is_public: 1,
      })
      if (affected > 0) catCount++
    }

    let linkCount = 0
    for (const cat of categories) {
      const links = navLinks.filter((l) => l.category === cat.id)
      for (let li = 0; li < links.length; li++) {
        const l = links[li]
        const affected = await insertIgnore('nav_links', {
          id: l.id,
          title: l.title,
          description: l.description,
          url: l.url,
          icon: l.icon,
          tags: JSON.stringify(l.tags || []),
          category_id: cat.id,
          sort_order: li,
          is_public: 1,
          review_status: 'approved',
        })
        if (affected > 0) linkCount++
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
    const { id, label, icon = 'Hash' } = req.body
    const visibility = normalizeVisibility(req.body.is_public)
    if (!id || !label) {
      return res.status(400).json({ error: 'id 和 label 为必填字段' })
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return res.status(400).json({ error: 'id 只能包含小写字母、数字和连字符' })
    }

    // Get max sort_order
    const [maxRow] = await pool.query('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_sort FROM categories')
    const sortOrder = maxRow[0]?.next_sort || 0

    await pool.query(
      "INSERT INTO categories (id, label, icon, sort_order, is_public, review_status) VALUES (?, ?, ?, ?, ?, 'approved')",
      [id, label, icon, sortOrder, visibility],
    )

    const [rows] = await pool.query('SELECT * FROM categories WHERE id = ?', [id])
    res.status(201).json({ category: rows[0] })
  } catch (err) {
    if (isDuplicateError(err)) {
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
    if (is_public !== undefined) { updates.push('is_public = ?'); params.push(normalizeVisibility(is_public)) }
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

    // A category's scope is the ceiling for every link inside it
    if (is_public !== undefined) {
      await clampCategoryLinks(id, normalizeVisibility(is_public))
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

    // Check category exists
    const [cat] = await pool.query('SELECT user_id FROM categories WHERE id = ?', [id])
    if (cat.length === 0) {
      return res.status(404).json({ error: '分类不存在' })
    }

    // Check for existing links (skip if force=true, CASCADE will clean up)
    if (req.query.force !== 'true') {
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
    const { id, title, description = '', url, icon = 'Circle', tags = [], category_id } = req.body
    const visibility = normalizeVisibility(req.body.is_public)

    if (!id || !title || !url || !category_id) {
      return res.status(400).json({ error: 'id, title, url, category_id 为必填字段' })
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return res.status(400).json({ error: 'id 只能包含小写字母、数字和连字符' })
    }
    if (!isValidHttpUrl(url)) {
      return res.status(400).json({ error: 'URL 仅支持 http:// 或 https:// 协议' })
    }

    // Verify category exists and read its scope (links can't exceed it)
    const [cat] = await pool.query('SELECT id, is_public FROM categories WHERE id = ?', [category_id])
    if (cat.length === 0) {
      return res.status(400).json({ error: '所属分类不存在' })
    }
    const effectiveVisibility = clampVisibilityToCategory(visibility, cat[0].is_public)

    // Get max sort_order in this category
    const [maxRow] = await pool.query(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_sort FROM nav_links WHERE category_id = ?',
      [category_id],
    )
    const sortOrder = maxRow[0]?.next_sort || 0

    await pool.query(
      `INSERT INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, is_public, review_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved')`,
      [id, title, description, url, icon, JSON.stringify(tags), category_id, sortOrder, effectiveVisibility],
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
    if (isDuplicateError(err)) {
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
    if (url !== undefined) {
      if (!isValidHttpUrl(url)) {
        return res.status(400).json({ error: 'URL 仅支持 http:// 或 https:// 协议' })
      }
      updates.push('url = ?'); params.push(url)
    }
    if (icon !== undefined) { updates.push('icon = ?'); params.push(icon) }
    if (tags !== undefined) { updates.push('tags = ?'); params.push(JSON.stringify(tags)) }
    if (is_public !== undefined) { updates.push('is_public = ?'); params.push(normalizeVisibility(is_public)) }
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

    // A link can never be broader than its (possibly new) category
    if (is_public !== undefined || category_id !== undefined) {
      const [cur] = await pool.query('SELECT is_public, category_id FROM nav_links WHERE id = ?', [id])
      if (cur.length > 0) {
        const [curCat] = await pool.query('SELECT is_public FROM categories WHERE id = ?', [cur[0].category_id])
        const clamped = clampVisibilityToCategory(cur[0].is_public, curCat[0]?.is_public ?? 0)
        if (normalizeVisibility(cur[0].is_public) !== clamped) {
          await pool.query('UPDATE nav_links SET is_public = ? WHERE id = ?', [clamped, id])
        }
      }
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

    // Check link exists
    const [link] = await pool.query('SELECT user_id FROM nav_links WHERE id = ?', [id])
    if (link.length === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }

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
    const { id, label, icon = 'Hash' } = req.body
    const visibility = normalizeVisibility(req.body.is_public)
    if (!id || !label) {
      return res.status(400).json({ error: 'id 和 label 为必填字段' })
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return res.status(400).json({ error: 'id 只能包含小写字母、数字和连字符' })
    }

    // Super admin creations are system defaults (user_id = NULL), no limits
    // Non-super-admin IDs are auto-prefixed with u{userId}_ to avoid cross-user conflicts
    const isSuperAdmin = !!req.user.is_super_admin
    const actualUserId = isSuperAdmin ? null : req.user.id
    const actualId = isSuperAdmin ? id : `u${req.user.id}_${id}`

    if (!isSuperAdmin) {
      // Check user permission
      const [user] = await pool.query('SELECT max_categories FROM users WHERE id = ?', [req.user.id])
      const [count] = await pool.query('SELECT COUNT(*) AS cnt FROM categories WHERE user_id = ?', [req.user.id])
      if (user[0] && count[0].cnt >= user[0].max_categories) {
        return res.status(403).json({ error: `最多创建 ${user[0].max_categories} 个分类` })
      }
    }

    const [maxRow] = await pool.query('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_sort FROM categories')
    const sortOrder = maxRow[0]?.next_sort || 0

    // Shared user categories go to pending review; super admin bypasses review
    const catReviewStatus = isSuperAdmin ? 'approved' : (visibility > 0 ? 'pending' : 'approved')

    await pool.query(
      'INSERT INTO categories (id, label, icon, sort_order, user_id, is_public, review_status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [actualId, label, icon, sortOrder, actualUserId, visibility, catReviewStatus],
    )

    const [rows] = await pool.query('SELECT * FROM categories WHERE id = ?', [actualId])
    res.status(201).json({ category: rows[0] })
  } catch (err) {
    if (isDuplicateError(err)) {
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

    // Check ownership and current status
    const [own] = await pool.query('SELECT user_id, review_status, is_public FROM categories WHERE id = ?', [id])
    if (own.length === 0) {
      return res.status(404).json({ error: '分类不存在' })
    }
    if (own[0].user_id !== req.user.id && !(own[0].user_id === null && req.user.is_super_admin)) {
      return res.status(403).json({ error: '无权编辑此分类' })
    }
    // Banned categories cannot be modified
    if (own[0].review_status === 'banned') {
      return res.status(403).json({ error: '该分类已被管理员封禁，无法修改' })
    }

    const currentStatus = own[0].review_status

    const updates = []
    const params = []
    if (label !== undefined) { updates.push('label = ?'); params.push(label) }
    if (icon !== undefined) { updates.push('icon = ?'); params.push(icon) }
    if (is_public !== undefined) {
      const visibility = normalizeVisibility(is_public)
      updates.push('is_public = ?')
      params.push(visibility)
      // Super admin & system categories skip review (auto-approved)
      const skipReview = req.user.is_super_admin || own[0].user_id === null
      if (visibility > 0 && !skipReview) {
        // Publishing (login-only or public) → enter review queue (or re-enter if rejected)
        updates.push("review_status = 'pending'", 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
      } else {
        // Private, super admin, or system → auto-approved
        updates.push("review_status = 'approved'", 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
      }
    } else if (currentStatus === 'rejected') {
      // Editing a rejected category without toggling visibility → re-enter review
      // Super admin & system categories skip review
      const status = (req.user.is_super_admin || own[0].user_id === null) ? 'approved' : 'pending'
      updates.push('review_status = ?', 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
      params.push(status)
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: '无更新字段' })
    }
    const isSystemCategory = own[0].user_id === null
    params.push(id)
    if (!isSystemCategory) {
      params.push(req.user.id)
    }

    const [result] = await pool.query(
      `UPDATE categories SET ${updates.join(', ')} WHERE id = ?${isSystemCategory ? '' : ' AND user_id = ?'}`,
      params,
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '分类不存在或无权操作' })
    }

    // A category's scope is the ceiling for every link inside it
    if (is_public !== undefined) {
      await clampCategoryLinks(id, normalizeVisibility(is_public))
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

    // Check ownership (super admins can delete system categories)
    const [own] = await pool.query('SELECT user_id FROM categories WHERE id = ?', [id])
    if (own.length === 0) {
      return res.status(404).json({ error: '分类不存在' })
    }
    if (own[0].user_id !== req.user.id && !(own[0].user_id === null && req.user.is_super_admin)) {
      return res.status(403).json({ error: '无权删除此分类' })
    }

    const isSystemCategory = own[0].user_id === null

    // Check for existing links (skip if force=true, CASCADE will clean up)
    if (req.query.force !== 'true') {
      const linkQuery = isSystemCategory
        ? 'SELECT COUNT(*) AS count FROM nav_links WHERE category_id = ?'
        : 'SELECT COUNT(*) AS count FROM nav_links WHERE category_id = ? AND user_id = ?'
      const linkParams = isSystemCategory ? [id] : [id, req.user.id]
      const [links] = await pool.query(linkQuery, linkParams)
      if (links[0]?.count > 0) {
        return res.status(400).json({ error: '该分类下有链接，请先删除或移动' })
      }
    }

    const [result] = isSystemCategory
      ? await pool.query('DELETE FROM categories WHERE id = ?', [id])
      : await pool.query('DELETE FROM categories WHERE id = ? AND user_id = ?', [id, req.user.id])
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
    const { id, title, description = '', url, icon = 'Circle', tags = [], category_id } = req.body
    const visibility = normalizeVisibility(req.body.is_public)
    if (!id || !title || !url || !category_id) {
      return res.status(400).json({ error: 'id, title, url, category_id 为必填字段' })
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return res.status(400).json({ error: 'id 只能包含小写字母、数字和连字符' })
    }
    if (!isValidHttpUrl(url)) {
      return res.status(400).json({ error: 'URL 仅支持 http:// 或 https:// 协议' })
    }

    // Super admin creations are system defaults (user_id = NULL, pre-approved), no limits
    // Non-super-admin IDs are auto-prefixed with u{userId}_ to avoid cross-user conflicts
    const isSuperAdmin = !!req.user.is_super_admin
    const actualUserId = isSuperAdmin ? null : req.user.id
    const actualId = isSuperAdmin ? id : `u${req.user.id}_${id}`

    if (!isSuperAdmin) {
      // Check user max_links limit
      const [user] = await pool.query(
        'SELECT max_links FROM users WHERE id = ?',
        [req.user.id],
      )
      const [count] = await pool.query('SELECT COUNT(*) AS cnt FROM nav_links WHERE user_id = ?', [req.user.id])
      if (user[0] && count[0].cnt >= user[0].max_links) {
        return res.status(403).json({ error: `最多创建 ${user[0].max_links} 个链接` })
      }
    }

    // Resolve category_id — try user-prefixed version first (for user-owned categories)
    let actualCategoryId = category_id
    if (!isSuperAdmin) {
      const prefixedCatId = `u${req.user.id}_${category_id}`
      const [prefixedCat] = await pool.query(
        'SELECT id FROM categories WHERE id = ?',
        [prefixedCatId],
      )
      if (prefixedCat.length > 0) {
        actualCategoryId = prefixedCatId
      }
    }

    // Verify category exists and is accessible
    const [cat] = await pool.query(
      'SELECT id, user_id, is_public FROM categories WHERE id = ?',
      [actualCategoryId],
    )
    if (cat.length === 0) {
      return res.status(400).json({ error: '所属分类不存在' })
    }
    // Super admin can create in any category; regular users in own or system categories
    if (!isSuperAdmin && cat[0].user_id !== null && cat[0].user_id !== req.user.id) {
      return res.status(403).json({ error: '不能在其他用户的分类下创建链接' })
    }

    // A link can never be broader than its category — clamp to the category scope
    const effectiveVisibility = clampVisibilityToCategory(visibility, cat[0].is_public)
    // Private links (visibility 0) are auto-approved; shared links go to review
    const reviewStatus = isSuperAdmin ? 'approved' : (effectiveVisibility > 0 ? 'pending' : 'approved')

    const [maxRow] = await pool.query(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_sort FROM nav_links WHERE category_id = ?',
      [actualCategoryId],
    )
    const sortOrder = maxRow[0]?.next_sort || 0

    await pool.query(
      `INSERT INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, user_id, is_public, review_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [actualId, title, description, url, icon, JSON.stringify(tags), actualCategoryId, sortOrder, actualUserId, effectiveVisibility, reviewStatus],
    )

    const [rows] = await pool.query(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       WHERE l.id = ?`,
      [actualId],
    )
    if (typeof rows[0]?.tags === 'string') {
      try { rows[0].tags = JSON.parse(rows[0].tags) } catch { rows[0].tags = [] }
    }

    res.status(201).json({ link: rows[0] })
  } catch (err) {
    if (isDuplicateError(err)) {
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

    // Check ownership and review status (also get current is_public + category_id for auto-revert)
    const [own] = await pool.query('SELECT user_id, review_status, is_public, category_id FROM nav_links WHERE id = ?', [id])
    if (own.length === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }
    if (own[0].user_id !== req.user.id && !(own[0].user_id === null && req.user.is_super_admin)) {
      // Non-owners cannot edit links (super admins can edit system links)
      return res.status(403).json({ error: '无权编辑此链接' })
    }
    if (own[0].review_status === 'banned') {
      return res.status(403).json({ error: '该链接已被管理员封禁，无法修改' })
    }

    const currentStatus = own[0].review_status
    const oldVisibility = normalizeVisibility(own[0].is_public)
    const oldCategoryId = own[0].category_id
    const updates = []
    const params = []
    if (title !== undefined) { updates.push('title = ?'); params.push(title) }
    if (description !== undefined) { updates.push('description = ?'); params.push(description) }
    if (url !== undefined) {
      if (!isValidHttpUrl(url)) {
        return res.status(400).json({ error: 'URL 仅支持 http:// 或 https:// 协议' })
      }
      updates.push('url = ?'); params.push(url)
    }
    if (icon !== undefined) { updates.push('icon = ?'); params.push(icon) }
    if (tags !== undefined) { updates.push('tags = ?'); params.push(JSON.stringify(tags)) }
    if (is_public !== undefined) {
      const visibility = normalizeVisibility(is_public)
      updates.push('is_public = ?')
      params.push(visibility)
      // Super admin & system links skip review (auto-approved)
      const skipReview = req.user.is_super_admin || own[0].user_id === null
      if (visibility > 0 && !skipReview) {
        // Publishing (login-only or public) → re-enter review queue, clear previous review data
        updates.push('review_status = ?', 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
        params.push('pending')
      } else {
        // Private, super admin, or system → auto-approved
        updates.push('review_status = ?')
        params.push('approved')
      }
    } else if (currentStatus === 'rejected') {
      // Editing a rejected link (without toggling visibility) → re-enter review
      // Super admin & system links skip review
      const status = (req.user.is_super_admin || own[0].user_id === null) ? 'approved' : 'pending'
      updates.push('review_status = ?', 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
      params.push(status)
    }
    if (category_id !== undefined) {
      // Resolve category_id — try user-prefixed version first (for user-owned categories)
      let actualCategoryId = category_id
      if (!req.user.is_super_admin) {
        const prefixedCatId = `u${req.user.id}_${category_id}`
        const [prefixedCat] = await pool.query(
          'SELECT id FROM categories WHERE id = ?',
          [prefixedCatId],
        )
        if (prefixedCat.length > 0) {
          actualCategoryId = prefixedCatId
        }
      }

      // Verify target category belongs to user or is a system category
      const [cat] = await pool.query(
        'SELECT id, user_id FROM categories WHERE id = ?',
        [actualCategoryId],
      )
      if (cat.length === 0) {
        return res.status(400).json({ error: '目标分类不存在' })
      }
      if (cat[0].user_id !== null && cat[0].user_id !== req.user.id) {
        return res.status(403).json({ error: '不能将链接移动到其他用户的分类' })
      }
      updates.push('category_id = ?')
      params.push(actualCategoryId)
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: '无更新字段' })
    }
    const isSystemLink = own[0].user_id === null
    params.push(id)
    if (!isSystemLink) {
      params.push(req.user.id)
    }

    const [result] = await pool.query(
      `UPDATE nav_links SET ${updates.join(', ')} WHERE id = ?${isSystemLink ? '' : ' AND user_id = ?'}`,
      params,
    )
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '链接不存在或无权操作' })
    }

    // ── Enforce the category ceiling, then auto-revert the old category ──
    // Re-fetch current state after update to determine final visibility + category_id
    const [currentLink] = await pool.query('SELECT is_public, category_id FROM nav_links WHERE id = ?', [id])
    let finalVisibility = currentLink.length > 0 ? normalizeVisibility(currentLink[0].is_public) : 0
    const finalCategoryId = currentLink.length > 0 ? currentLink[0].category_id : null

    if (finalCategoryId) {
      // A link can never be broader than its category — clamp the stored value
      const [finalCat] = await pool.query('SELECT is_public FROM categories WHERE id = ?', [finalCategoryId])
      const clamped = clampVisibilityToCategory(finalVisibility, finalCat[0]?.is_public ?? 0)
      if (clamped !== finalVisibility) {
        await pool.query('UPDATE nav_links SET is_public = ? WHERE id = ?', [clamped, id])
        if (clamped === 0) {
          // Forced-private links are auto-approved (no review needed)
          await pool.query(
            "UPDATE nav_links SET review_status = 'approved', review_reason = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?",
            [id],
          )
        }
        finalVisibility = clamped
      }

      // Category changed? → old category lost a link, new category gained one
      const categoryChanged = oldCategoryId !== finalCategoryId

      // Old category: revert to private if no shared links remain
      if (oldVisibility > 0 && (finalVisibility === 0 || categoryChanged)) {
        await revertCategoryIfNoPublicLinks(oldCategoryId)
      }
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

    // Check ownership and review status (also get is_public + category_id for auto-revert)
    const [own] = await pool.query('SELECT user_id, review_status, is_public, category_id FROM nav_links WHERE id = ?', [id])
    if (own.length === 0) {
      return res.status(404).json({ error: '链接不存在' })
    }

    // Non-owners cannot delete links (super admins can delete system links)
    if (own[0].user_id !== req.user.id && !(own[0].user_id === null && req.user.is_super_admin)) {
      return res.status(403).json({ error: '无权删除此链接' })
    }

    // Banned links cannot be deleted by owner (rejected links can)
    if (own[0].review_status === 'banned') {
      return res.status(403).json({ error: '该链接已被管理员封禁，无法删除' })
    }

    const isSystemLink = own[0].user_id === null
    const wasPublic = !!own[0].is_public
    const linkCategoryId = own[0].category_id

    const [result] = isSystemLink
      ? await pool.query('DELETE FROM nav_links WHERE id = ?', [id])
      : await pool.query('DELETE FROM nav_links WHERE id = ? AND user_id = ?', [id, req.user.id])
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: '链接不存在或无权操作' })
    }

    // If deleted link was public, revert category to private if no public links remain
    if (wasPublic && linkCategoryId) {
      await revertCategoryIfNoPublicLinks(linkCategoryId)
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

    // Helper: safely convert values to SQL-compatible NULL or value
    const nullOr = (v) => v == null ? null : v
    // Helper: convert ISO date string to database datetime (null-safe)
    const toDatetime = (v) => {
      if (!v) return null
      try { return new Date(v).toISOString().slice(0, 19).replace('T', ' ') } catch { return null }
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
      const row = {
        id: c.id,
        label: c.label,
        icon: c.icon || 'Hash',
        sort_order: c.sort_order ?? i,
        user_id: nullOr(c.user_id),
        is_public: c.is_public ?? 0,
        review_status: c.review_status || 'approved',
        review_reason: nullOr(c.review_reason),
        reviewed_by: nullOr(c.reviewed_by),
        reviewed_at: toDatetime(c.reviewed_at),
      }
      const affected = mode === 'replace'
        ? await insert('categories', row)
        : await upsert('categories', row, ['id'])
      if (affected > 0) catCount++
    }

    // Then insert links
    let linkCount = 0
    for (const link of data.navLinks) {
      if (!isValidHttpUrl(link.url)) {
        return res.status(400).json({ error: `链接 "${link.title || link.id}" 的 URL 格式无效，仅支持 http:// 或 https:// 协议` })
      }
      const row = {
        id: link.id,
        title: link.title,
        description: link.description || '',
        url: link.url,
        icon: link.icon || 'Circle',
        tags: Array.isArray(link.tags) ? JSON.stringify(link.tags) : (link.tags || '[]'),
        category_id: link.category_id,
        sort_order: link.sort_order ?? 0,
        user_id: nullOr(link.user_id),
        is_public: link.is_public ?? 0,
        review_status: link.review_status || 'pending',
        review_reason: nullOr(link.review_reason),
        reviewed_by: nullOr(link.reviewed_by),
        reviewed_at: toDatetime(link.reviewed_at),
      }
      const affected = mode === 'replace'
        ? await insert('nav_links', row)
        : await upsert('nav_links', row, ['id'])
      if (affected > 0) linkCount++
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
