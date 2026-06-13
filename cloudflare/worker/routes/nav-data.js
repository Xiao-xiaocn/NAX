/**
 * Nav-Data Routes — Cloudflare Workers (Hono) + D1 Edition.
 * Migrated from server/routes/nav-data.js (Express + MySQL).
 *
 * Public nav data (auth-aware visibility), admin CRUD, user-scoped CRUD,
 * import/export.
 *
 * Middleware (requireAuth, requireAdmin, optionalAuth) lives at ../middleware/auth.js.
 * Seed data lives at ../data/seed.js.
 */

import { Hono } from 'hono'
import { requireAdmin, requireAuth, optionalAuth } from '../middleware/auth.js'
import { categories as seedCategories, navLinks as seedNavLinks } from '../data/seed.js'

const router = new Hono()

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

// ── Helper: get client IP ────────────────────────
function getClientIP(c) {
  return c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || 'unknown'
}

// ── Helper: check if user can customize ──────────
async function checkCustomization(c, next) {
  try {
    const db = c.env.DB
    const user = c.get('user')

    // Check global setting
    const row = await db.prepare(
      "SELECT setting_value FROM settings WHERE setting_key = 'user_customization_enabled'"
    ).first()
    const globalEnabled = !row || row.setting_value !== 'false'

    // Check per-user override
    const userRow = await db.prepare(
      'SELECT can_customize FROM users WHERE id = ?1'
    ).bind(user.id).first()

    const canCustomize = (userRow?.can_customize === 1)
      || (userRow?.can_customize !== 0 && globalEnabled)

    if (!canCustomize) {
      return c.json({ error: '用户自定义功能已被管理员关闭' }, 403)
    }
    await next()
  } catch (err) {
    console.error('[nav/checkCustomization]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
}

// ── Helper: revert category to private if no public links remain ──
async function revertCategoryIfNoPublicLinks(db, categoryId) {
  const publicLinkRow = await db.prepare(
    'SELECT COUNT(*) as cnt FROM nav_links WHERE category_id = ?1 AND is_public = 1'
  ).bind(categoryId).first()
  if (publicLinkRow && publicLinkRow.cnt === 0) {
    await db.prepare(
      "UPDATE categories SET is_public = 0, review_status = 'approved', review_reason = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?1 AND is_public = 1"
    ).bind(categoryId).run()
  }
}

// Helper: parse link tags (SQLite stores as TEXT/JSON)
function parseLinkTags(link) {
  if (link && typeof link.tags === 'string') {
    try { link.tags = JSON.parse(link.tags) } catch { link.tags = [] }
  }
  if (link && !link.tags) link.tags = []
  return link
}

// ═══════════════════════════════════════════════════════
//  PUBLIC: Navigation data (auth-aware visibility)
// ═══════════════════════════════════════════════════════

router.get('/data', optionalAuth, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')

    // Query global settings first
    let customizationEnabled = true
    let hideDefaultNavEnabled = true
    try {
      const settingRows = await db.prepare(
        "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('user_customization_enabled', 'user_hide_default_nav_enabled')"
      ).all()
      for (const row of settingRows.results) {
        if (row.setting_key === 'user_customization_enabled') {
          customizationEnabled = row.setting_value !== 'false'
        } else if (row.setting_key === 'user_hide_default_nav_enabled') {
          hideDefaultNavEnabled = row.setting_value !== 'false'
        }
      }
    } catch { /* ignore — keep defaults */ }

    // Fetch user permissions + preferences for tristate resolution
    if (user && !user.is_admin) {
      try {
        const prefRow = await db.prepare(
          'SELECT hide_default_nav, hide_nav_pref, can_customize FROM users WHERE id = ?1'
        ).bind(user.id).first()
        if (prefRow) {
          const hideRaw = prefRow.hide_default_nav
          const perm = hideRaw === 1 || (hideRaw !== 0 && hideDefaultNavEnabled)
          const pref = prefRow.hide_nav_pref
          user.hide_default_nav = pref !== null ? !!pref : perm
          user.can_customize = prefRow.can_customize
        }
      } catch { /* ignore — non-critical */ }
    }

    let catWhere, linkWhere, catParams, linkParams

    if (user && user.is_admin) {
      catWhere = '1=1'
      linkWhere = '1=1'
      catParams = []
      linkParams = []
    } else if (user) {
      const canCustomize = user.can_customize === 1
        || (user.can_customize !== 0 && customizationEnabled)
      const hideDefault = user.hide_default_nav && hideDefaultNavEnabled

      if (hideDefault) {
        catWhere = '(user_id = ?1 OR (user_id IS NULL AND is_public = 1))'
        linkWhere = 'l.user_id = ?1'
        catParams = [user.id]
        linkParams = [user.id]
      } else {
        catWhere = "((user_id IS NULL AND is_public = 1) OR user_id = ?1 OR (is_public = 1 AND user_id IS NOT NULL AND review_status = 'approved'))"
        linkWhere = '((l.user_id IS NULL AND l.is_public = 1) OR l.user_id = ?1 OR (l.is_public = 1 AND l.user_id IS NOT NULL))'
        catParams = [user.id]
        linkParams = [user.id]
      }
    } else {
      catWhere = "is_public = 1 AND review_status = 'approved'"
      linkWhere = "l.is_public = 1 AND l.review_status = 'approved'"
      catParams = []
      linkParams = []
    }

    // Sort: user's own categories first, then by sort_order
    let catOrderBy
    if (user && !user.is_admin) {
      catOrderBy = `CASE WHEN user_id = ?${catParams.length + 1} THEN 0 ELSE 1 END, sort_order ASC, id ASC`
      catParams.push(user.id)
    } else {
      catOrderBy = `sort_order ASC, id ASC`
    }

    const catSql = `SELECT * FROM categories WHERE ${catWhere} ORDER BY ${catOrderBy}`
    const categoriesResult = await db.prepare(catSql).bind(...catParams).all()
    const categories = categoriesResult.results

    // Build review status filter for non-admin users
    let reviewFilter = ''
    if (!user || !user.is_admin) {
      if (user) {
        reviewFilter = " AND (l.review_status = 'approved' OR (l.user_id = ?" + (linkParams.length + 1) + " AND l.review_status IN ('pending', 'rejected')))"
        linkParams.push(user.id)
      } else {
        reviewFilter = " AND l.review_status = 'approved'"
      }
    }

    // User's own links first (within each category)
    let linkOrderBy
    if (user && !user.is_admin) {
      linkOrderBy = `l.category_id ASC, CASE WHEN l.user_id = ?${linkParams.length + 1} THEN 0 ELSE 1 END, l.sort_order ASC, l.id ASC`
      linkParams.push(user.id)
    } else {
      linkOrderBy = `l.category_id ASC, l.sort_order ASC, l.id ASC`
    }

    const linkSql = `SELECT l.*, COALESCE(c.click_count, 0) AS click_count, u.username AS owner_username
     FROM nav_links l
     LEFT JOIN (
       SELECT link_id, COUNT(*) AS click_count
       FROM clicks
       GROUP BY link_id
     ) c ON l.id = c.link_id
     LEFT JOIN users u ON l.user_id = u.id
     WHERE ${linkWhere}${reviewFilter}
     ORDER BY ${linkOrderBy}`
    const linksResult = await db.prepare(linkSql).bind(...linkParams).all()
    const links = linksResult.results.map(parseLinkTags)

    // Hide categories with no visible links (except own categories for owners)
    let visibleCategories = categories
    if (!user || !user.is_admin) {
      const visibleCategoryIds = new Set(links.map(l => l.category_id))
      visibleCategories = categories.filter(c =>
        visibleCategoryIds.has(c.id) || (user && c.user_id === user.id)
      )
    }

    return c.json({ categories: visibleCategories, navLinks: links, customizationEnabled })
  } catch (err) {
    console.error('[nav/data]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ── POST /api/nav/seed (admin) ────────────────────
// Idempotent: seeds from ../data/seed.js

router.post('/seed', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    let catCount = 0
    for (let i = 0; i < seedCategories.length; i++) {
      const cat = seedCategories[i]
      const r = await db.prepare(
        `INSERT OR IGNORE INTO categories (id, label, icon, sort_order, is_public) VALUES (?1, ?2, ?3, ?4, 1)`
      ).bind(cat.id, cat.label, cat.icon, i).run()
      if (r.meta.changes > 0) catCount++
    }

    let linkCount = 0
    for (const cat of seedCategories) {
      const links = seedNavLinks.filter(l => l.category === cat.id)
      for (let li = 0; li < links.length; li++) {
        const l = links[li]
        const r = await db.prepare(
          `INSERT OR IGNORE INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, is_public, review_status)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, 'approved')`
        ).bind(l.id, l.title, l.description, l.url, l.icon, JSON.stringify(l.tags || []), cat.id, li).run()
        if (r.meta.changes > 0) linkCount++
      }
    }

    return c.json({
      message: `种子数据已初始化：${catCount} 个分类，${linkCount} 个链接`,
      categories: catCount,
      links: linkCount,
    })
  } catch (err) {
    console.error('[nav/seed]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════════
//  Category CRUD (admin)
// ═══════════════════════════════════════════════════════

router.post('/categories', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    const body = await c.req.json()
    const { id, label, icon = 'Hash', is_public = 0 } = body

    if (!id || !label) {
      return c.json({ error: 'id 和 label 为必填字段' }, 400)
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return c.json({ error: 'id 只能包含小写字母、数字和连字符' }, 400)
    }

    const maxRow = await db.prepare(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM categories'
    ).first()
    const sortOrder = maxRow?.next || 0

    try {
      await db.prepare(
        "INSERT INTO categories (id, label, icon, sort_order, is_public, review_status) VALUES (?1, ?2, ?3, ?4, ?5, 'approved')"
      ).bind(id, label, icon, sortOrder, is_public ? 1 : 0).run()
    } catch (err) {
      if (err.message && err.message.includes('UNIQUE constraint')) {
        return c.json({ error: '分类 id 已存在' }, 409)
      }
      throw err
    }

    const row = await db.prepare('SELECT * FROM categories WHERE id = ?1').bind(id).first()
    return c.json({ category: row }, 201)
  } catch (err) {
    console.error('[nav/categories]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.put('/categories/reorder', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    const body = await c.req.json()
    const { orderedIds } = body

    if (!Array.isArray(orderedIds)) {
      return c.json({ error: 'orderedIds 必须是数组' }, 400)
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await db.prepare('UPDATE categories SET sort_order = ?1 WHERE id = ?2')
        .bind(i, orderedIds[i]).run()
    }

    return c.json({ message: '排序已更新' })
  } catch (err) {
    console.error('[nav/categories/reorder]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.put('/categories/:id', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    const id = c.req.param('id')
    const body = await c.req.json()
    const { label, icon, is_public } = body

    const updates = []
    const params = []
    let paramIdx = 1

    if (label !== undefined) { updates.push(`label = ?${paramIdx}`); params.push(label); paramIdx++ }
    if (icon !== undefined) { updates.push(`icon = ?${paramIdx}`); params.push(icon); paramIdx++ }
    if (is_public !== undefined) { updates.push(`is_public = ?${paramIdx}`); params.push(is_public ? 1 : 0); paramIdx++ }

    if (updates.length === 0) {
      return c.json({ error: '无更新字段' }, 400)
    }

    params.push(id)
    const sql = `UPDATE categories SET ${updates.join(', ')} WHERE id = ?${paramIdx}`
    const result = await db.prepare(sql).bind(...params).run()

    if (result.meta.changes === 0) {
      return c.json({ error: '分类不存在' }, 404)
    }

    const row = await db.prepare('SELECT * FROM categories WHERE id = ?1').bind(id).first()
    return c.json({ category: row })
  } catch (err) {
    console.error('[nav/categories]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.delete('/categories/:id', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    const id = c.req.param('id')
    const user = c.get('user')

    // Check if system category requires super admin
    const catRow = await db.prepare('SELECT user_id FROM categories WHERE id = ?1').bind(id).first()
    if (!catRow) {
      return c.json({ error: '分类不存在' }, 404)
    }
    if (catRow.user_id === null && !user.is_super_admin) {
      return c.json({ error: '系统默认分类只能由超级管理员删除' }, 403)
    }

    // Check for existing links (skip if force=true)
    if (c.req.query('force') !== 'true') {
      const linkRow = await db.prepare(
        'SELECT COUNT(*) AS count FROM nav_links WHERE category_id = ?1'
      ).bind(id).first()
      if (linkRow && linkRow.count > 0) {
        return c.json({
          error: `该分类下有 ${linkRow.count} 个链接，请先删除或移动链接`,
          linkCount: linkRow.count,
        }, 400)
      }
    }

    const result = await db.prepare('DELETE FROM categories WHERE id = ?1').bind(id).run()
    if (result.meta.changes === 0) {
      return c.json({ error: '分类不存在' }, 404)
    }

    return c.json({ message: '分类已删除' })
  } catch (err) {
    console.error('[nav/categories]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════════
//  Link CRUD (admin)
// ═══════════════════════════════════════════════════════

router.post('/links', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    const body = await c.req.json()
    const { id, title, description = '', url, icon = 'Circle', tags = [], category_id, is_public = 0 } = body

    if (!id || !title || !url || !category_id) {
      return c.json({ error: 'id, title, url, category_id 为必填字段' }, 400)
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return c.json({ error: 'id 只能包含小写字母、数字和连字符' }, 400)
    }
    if (!isValidHttpUrl(url)) {
      return c.json({ error: 'URL 仅支持 http:// 或 https:// 协议' }, 400)
    }

    // Verify category exists
    const catRow = await db.prepare('SELECT id FROM categories WHERE id = ?1').bind(category_id).first()
    if (!catRow) {
      return c.json({ error: '所属分类不存在' }, 400)
    }

    // Get max sort_order in this category
    const maxRow = await db.prepare(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM nav_links WHERE category_id = ?1'
    ).bind(category_id).first()
    const sortOrder = maxRow?.next || 0

    try {
      await db.prepare(
        `INSERT INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, is_public, review_status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'approved')`
      ).bind(id, title, description, url, icon, JSON.stringify(tags), category_id, sortOrder, is_public ? 1 : 0).run()
    } catch (err) {
      if (err.message && err.message.includes('UNIQUE constraint')) {
        return c.json({ error: '链接 id 已存在' }, 409)
      }
      throw err
    }

    const linkResult = await db.prepare(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       WHERE l.id = ?1`
    ).bind(id).first()
    parseLinkTags(linkResult)

    return c.json({ link: linkResult }, 201)
  } catch (err) {
    console.error('[nav/links]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.put('/links/reorder', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    const body = await c.req.json()
    const { category_id, orderedIds } = body

    if (!category_id || !Array.isArray(orderedIds)) {
      return c.json({ error: 'category_id 和 orderedIds 为必填' }, 400)
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await db.prepare(
        'UPDATE nav_links SET sort_order = ?1, category_id = ?2 WHERE id = ?3'
      ).bind(i, category_id, orderedIds[i]).run()
    }

    return c.json({ message: '排序已更新' })
  } catch (err) {
    console.error('[nav/links/reorder]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.put('/links/:id', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    const id = c.req.param('id')
    const body = await c.req.json()
    const { title, description, url, icon, tags, category_id, is_public } = body

    const updates = []
    const params = []
    let paramIdx = 1

    if (title !== undefined) { updates.push(`title = ?${paramIdx}`); params.push(title); paramIdx++ }
    if (description !== undefined) { updates.push(`description = ?${paramIdx}`); params.push(description); paramIdx++ }
    if (url !== undefined) {
      if (!isValidHttpUrl(url)) {
        return c.json({ error: 'URL 仅支持 http:// 或 https:// 协议' }, 400)
      }
      updates.push(`url = ?${paramIdx}`); params.push(url); paramIdx++
    }
    if (icon !== undefined) { updates.push(`icon = ?${paramIdx}`); params.push(icon); paramIdx++ }
    if (tags !== undefined) { updates.push(`tags = ?${paramIdx}`); params.push(JSON.stringify(tags)); paramIdx++ }
    if (is_public !== undefined) { updates.push(`is_public = ?${paramIdx}`); params.push(is_public ? 1 : 0); paramIdx++ }
    if (category_id !== undefined) {
      const catRow = await db.prepare('SELECT id FROM categories WHERE id = ?1').bind(category_id).first()
      if (!catRow) {
        return c.json({ error: '所属分类不存在' }, 400)
      }
      updates.push(`category_id = ?${paramIdx}`)
      params.push(category_id)
      paramIdx++
    }

    if (updates.length === 0) {
      return c.json({ error: '无更新字段' }, 400)
    }

    params.push(id)
    const sql = `UPDATE nav_links SET ${updates.join(', ')} WHERE id = ?${paramIdx}`
    const result = await db.prepare(sql).bind(...params).run()

    if (result.meta.changes === 0) {
      return c.json({ error: '链接不存在' }, 404)
    }

    const linkResult = await db.prepare(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       WHERE l.id = ?1`
    ).bind(id).first()
    parseLinkTags(linkResult)

    return c.json({ link: linkResult })
  } catch (err) {
    console.error('[nav/links]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.delete('/links/:id', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    const id = c.req.param('id')
    const user = c.get('user')

    // Check if system link requires super admin
    const linkRow = await db.prepare('SELECT user_id FROM nav_links WHERE id = ?1').bind(id).first()
    if (!linkRow) {
      return c.json({ error: '链接不存在' }, 404)
    }
    if (linkRow.user_id === null && !user.is_super_admin) {
      return c.json({ error: '系统默认链接只能由超级管理员删除' }, 403)
    }

    const result = await db.prepare('DELETE FROM nav_links WHERE id = ?1').bind(id).run()
    if (result.meta.changes === 0) {
      return c.json({ error: '链接不存在' }, 404)
    }

    return c.json({ message: '链接已删除' })
  } catch (err) {
    console.error('[nav/links]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════════
//  USER-SCOPED: My Categories
// ═══════════════════════════════════════════════════════

router.post('/my/categories', requireAuth, checkCustomization, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')
    const body = await c.req.json()
    const { id, label, icon = 'Hash', is_public = 0 } = body

    if (!id || !label) {
      return c.json({ error: 'id 和 label 为必填字段' }, 400)
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return c.json({ error: 'id 只能包含小写字母、数字和连字符' }, 400)
    }

    const isSuperAdmin = !!user.is_super_admin
    const actualUserId = isSuperAdmin ? null : user.id
    const actualId = isSuperAdmin ? id : `u${user.id}_${id}`

    if (!isSuperAdmin) {
      const userRow = await db.prepare('SELECT max_categories FROM users WHERE id = ?1').bind(user.id).first()
      const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM categories WHERE user_id = ?1').bind(user.id).first()
      if (userRow && countRow && countRow.cnt >= userRow.max_categories) {
        return c.json({ error: `最多创建 ${userRow.max_categories} 个分类` }, 403)
      }
    }

    const maxRow = await db.prepare(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM categories'
    ).first()
    const sortOrder = maxRow?.next || 0

    const isPublicCat = is_public ? 1 : 0
    const catReviewStatus = isSuperAdmin ? 'approved' : (isPublicCat ? 'pending' : 'approved')

    try {
      await db.prepare(
        'INSERT INTO categories (id, label, icon, sort_order, user_id, is_public, review_status) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)'
      ).bind(actualId, label, icon, sortOrder, actualUserId, isPublicCat, catReviewStatus).run()
    } catch (err) {
      if (err.message && err.message.includes('UNIQUE constraint')) {
        return c.json({ error: '分类 id 已存在' }, 409)
      }
      throw err
    }

    const row = await db.prepare('SELECT * FROM categories WHERE id = ?1').bind(actualId).first()
    return c.json({ category: row }, 201)
  } catch (err) {
    console.error('[nav/my/categories]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.put('/my/categories/reorder', requireAuth, checkCustomization, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')
    const body = await c.req.json()
    const { orderedIds } = body

    if (!Array.isArray(orderedIds)) {
      return c.json({ error: 'orderedIds 必须是数组' }, 400)
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await db.prepare(
        'UPDATE categories SET sort_order = ?1 WHERE id = ?2 AND user_id = ?3'
      ).bind(i, orderedIds[i], user.id).run()
    }

    return c.json({ message: '排序已更新' })
  } catch (err) {
    console.error('[nav/my/categories/reorder]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.put('/my/categories/:id', requireAuth, checkCustomization, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')
    const id = c.req.param('id')
    const body = await c.req.json()
    const { label, icon, is_public } = body

    // Check ownership and current status
    const ownRow = await db.prepare(
      'SELECT user_id, review_status, is_public FROM categories WHERE id = ?1'
    ).bind(id).first()
    if (!ownRow) {
      return c.json({ error: '分类不存在' }, 404)
    }
    if (ownRow.user_id !== user.id && !(ownRow.user_id === null && user.is_super_admin)) {
      return c.json({ error: '无权编辑此分类' }, 403)
    }
    if (ownRow.review_status === 'banned') {
      return c.json({ error: '该分类已被管理员封禁，无法修改' }, 403)
    }

    const currentStatus = ownRow.review_status
    const wasPublic = ownRow.is_public === 1

    const updates = []
    const params = []
    let paramIdx = 1

    if (label !== undefined) { updates.push(`label = ?${paramIdx}`); params.push(label); paramIdx++ }
    if (icon !== undefined) { updates.push(`icon = ?${paramIdx}`); params.push(icon); paramIdx++ }

    if (is_public !== undefined) {
      updates.push(`is_public = ?${paramIdx}`)
      params.push(is_public ? 1 : 0)
      paramIdx++
      const skipReview = user.is_super_admin || ownRow.user_id === null
      if (is_public && !skipReview) {
        updates.push("review_status = 'pending'", 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
      } else {
        updates.push("review_status = 'approved'", 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
      }
    } else if (currentStatus === 'rejected') {
      const status = (user.is_super_admin || ownRow.user_id === null) ? 'approved' : 'pending'
      updates.push('review_status = ?' + paramIdx, 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
      params.push(status)
      paramIdx++
    }

    if (updates.length === 0) {
      return c.json({ error: '无更新字段' }, 400)
    }

    const isSystemCategory = ownRow.user_id === null
    params.push(id)
    if (!isSystemCategory) {
      params.push(user.id)
    }

    const whereClause = isSystemCategory ? `id = ?${paramIdx}` : `id = ?${paramIdx} AND user_id = ?${paramIdx + 1}`
    const sql = `UPDATE categories SET ${updates.join(', ')} WHERE ${whereClause}`
    const result = await db.prepare(sql).bind(...params).run()

    if (result.meta.changes === 0) {
      return c.json({ error: '分类不存在或无权操作' }, 404)
    }

    const row = await db.prepare('SELECT * FROM categories WHERE id = ?1').bind(id).first()
    return c.json({ category: row })
  } catch (err) {
    console.error('[nav/my/categories]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.delete('/my/categories/:id', requireAuth, checkCustomization, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')
    const id = c.req.param('id')

    // Check ownership
    const ownRow = await db.prepare('SELECT user_id FROM categories WHERE id = ?1').bind(id).first()
    if (!ownRow) {
      return c.json({ error: '分类不存在' }, 404)
    }
    if (ownRow.user_id !== user.id && !(ownRow.user_id === null && user.is_super_admin)) {
      return c.json({ error: '无权删除此分类' }, 403)
    }

    const isSystemCategory = ownRow.user_id === null

    // Check for existing links (skip if force=true)
    if (c.req.query('force') !== 'true') {
      let linkRow
      if (isSystemCategory) {
        linkRow = await db.prepare('SELECT COUNT(*) AS count FROM nav_links WHERE category_id = ?1').bind(id).first()
      } else {
        linkRow = await db.prepare('SELECT COUNT(*) AS count FROM nav_links WHERE category_id = ?1 AND user_id = ?2')
          .bind(id, user.id).first()
      }
      if (linkRow && linkRow.count > 0) {
        return c.json({ error: '该分类下有链接，请先删除或移动' }, 400)
      }
    }

    let result
    if (isSystemCategory) {
      result = await db.prepare('DELETE FROM categories WHERE id = ?1').bind(id).run()
    } else {
      result = await db.prepare('DELETE FROM categories WHERE id = ?1 AND user_id = ?2').bind(id, user.id).run()
    }

    if (result.meta.changes === 0) {
      return c.json({ error: '分类不存在或无权操作' }, 404)
    }

    return c.json({ message: '分类已删除' })
  } catch (err) {
    console.error('[nav/my/categories]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════════
//  USER-SCOPED: My Links
// ═══════════════════════════════════════════════════════

router.post('/my/links', requireAuth, checkCustomization, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')
    const body = await c.req.json()
    const { id, title, description = '', url, icon = 'Circle', tags = [], category_id, is_public = 0 } = body

    if (!id || !title || !url || !category_id) {
      return c.json({ error: 'id, title, url, category_id 为必填字段' }, 400)
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return c.json({ error: 'id 只能包含小写字母、数字和连字符' }, 400)
    }
    if (!isValidHttpUrl(url)) {
      return c.json({ error: 'URL 仅支持 http:// 或 https:// 协议' }, 400)
    }

    const isSuperAdmin = !!user.is_super_admin
    const actualUserId = isSuperAdmin ? null : user.id
    const isPublic = is_public ? 1 : 0
    const reviewStatus = isSuperAdmin ? 'approved' : (isPublic ? 'pending' : 'approved')
    const actualId = isSuperAdmin ? id : `u${user.id}_${id}`

    if (!isSuperAdmin) {
      const userRow = await db.prepare('SELECT max_links FROM users WHERE id = ?1').bind(user.id).first()
      const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM nav_links WHERE user_id = ?1').bind(user.id).first()
      if (userRow && countRow && countRow.cnt >= userRow.max_links) {
        return c.json({ error: `最多创建 ${userRow.max_links} 个链接` }, 403)
      }
    }

    // Resolve category_id — try user-prefixed version first
    let actualCategoryId = category_id
    if (!isSuperAdmin) {
      const prefixedCatId = `u${user.id}_${category_id}`
      const prefixedCat = await db.prepare('SELECT id FROM categories WHERE id = ?1').bind(prefixedCatId).first()
      if (prefixedCat) {
        actualCategoryId = prefixedCatId
      }
    }

    // Verify category exists and is accessible
    const catRow = await db.prepare(
      'SELECT id, user_id FROM categories WHERE id = ?1'
    ).bind(actualCategoryId).first()
    if (!catRow) {
      return c.json({ error: '所属分类不存在' }, 400)
    }
    if (!isSuperAdmin && catRow.user_id !== null && catRow.user_id !== user.id) {
      return c.json({ error: '不能在其他用户的分类下创建链接' }, 403)
    }

    const maxRow = await db.prepare(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM nav_links WHERE category_id = ?1'
    ).bind(actualCategoryId).first()
    const sortOrder = maxRow?.next || 0

    try {
      await db.prepare(
        `INSERT INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, user_id, is_public, review_status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`
      ).bind(actualId, title, description, url, icon, JSON.stringify(tags), actualCategoryId, sortOrder, actualUserId, isPublic, reviewStatus).run()
    } catch (err) {
      if (err.message && err.message.includes('UNIQUE constraint')) {
        return c.json({ error: '链接 id 已存在' }, 409)
      }
      throw err
    }

    // If link is public, ensure category becomes public
    if (isPublic) {
      const catStatus = isSuperAdmin ? 'approved' : 'pending'
      await db.prepare(
        `UPDATE categories SET is_public = 1, review_status = ?1, review_reason = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?2 AND is_public = 0`
      ).bind(catStatus, actualCategoryId).run()
    }

    const linkResult = await db.prepare(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       WHERE l.id = ?1`
    ).bind(actualId).first()
    parseLinkTags(linkResult)

    return c.json({ link: linkResult }, 201)
  } catch (err) {
    console.error('[nav/my/links]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.put('/my/links/reorder', requireAuth, checkCustomization, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')
    const body = await c.req.json()
    const { category_id, orderedIds } = body

    if (!category_id || !Array.isArray(orderedIds)) {
      return c.json({ error: 'category_id 和 orderedIds 为必填' }, 400)
    }

    // Verify target category belongs to user or is a system category
    const catRow = await db.prepare(
      'SELECT id, user_id FROM categories WHERE id = ?1'
    ).bind(category_id).first()
    if (!catRow) {
      return c.json({ error: '目标分类不存在' }, 400)
    }
    if (catRow.user_id !== null && catRow.user_id !== user.id) {
      return c.json({ error: '不能将链接移动到其他用户的分类' }, 403)
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await db.prepare(
        'UPDATE nav_links SET sort_order = ?1, category_id = ?2 WHERE id = ?3 AND user_id = ?4'
      ).bind(i, category_id, orderedIds[i], user.id).run()
    }

    return c.json({ message: '排序已更新' })
  } catch (err) {
    console.error('[nav/my/links/reorder]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.put('/my/links/:id', requireAuth, checkCustomization, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')
    const id = c.req.param('id')
    const body = await c.req.json()
    const { title, description, url, icon, tags, category_id, is_public } = body

    // Check ownership and review status (also get current is_public + category_id)
    const ownRow = await db.prepare(
      'SELECT user_id, review_status, is_public, category_id FROM nav_links WHERE id = ?1'
    ).bind(id).first()
    if (!ownRow) {
      return c.json({ error: '链接不存在' }, 404)
    }
    if (ownRow.user_id !== user.id && !(ownRow.user_id === null && user.is_super_admin)) {
      return c.json({ error: '无权编辑此链接' }, 403)
    }
    if (ownRow.review_status === 'banned') {
      return c.json({ error: '该链接已被管理员封禁，无法修改' }, 403)
    }

    const currentStatus = ownRow.review_status
    const oldIsPublic = !!ownRow.is_public
    const oldCategoryId = ownRow.category_id

    const updates = []
    const params = []
    let paramIdx = 1

    if (title !== undefined) { updates.push(`title = ?${paramIdx}`); params.push(title); paramIdx++ }
    if (description !== undefined) { updates.push(`description = ?${paramIdx}`); params.push(description); paramIdx++ }
    if (url !== undefined) {
      if (!isValidHttpUrl(url)) {
        return c.json({ error: 'URL 仅支持 http:// 或 https:// 协议' }, 400)
      }
      updates.push(`url = ?${paramIdx}`); params.push(url); paramIdx++
    }
    if (icon !== undefined) { updates.push(`icon = ?${paramIdx}`); params.push(icon); paramIdx++ }
    if (tags !== undefined) { updates.push(`tags = ?${paramIdx}`); params.push(JSON.stringify(tags)); paramIdx++ }

    if (is_public !== undefined) {
      updates.push(`is_public = ?${paramIdx}`)
      params.push(is_public ? 1 : 0)
      paramIdx++
      const skipReview = user.is_super_admin || ownRow.user_id === null
      if (is_public && !skipReview) {
        updates.push('review_status = ?' + paramIdx, 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
        params.push('pending')
        paramIdx++
      } else {
        updates.push('review_status = ?' + paramIdx)
        params.push('approved')
        paramIdx++
      }
    } else if (currentStatus === 'rejected') {
      const status = (user.is_super_admin || ownRow.user_id === null) ? 'approved' : 'pending'
      updates.push('review_status = ?' + paramIdx, 'review_reason = NULL', 'reviewed_by = NULL', 'reviewed_at = NULL')
      params.push(status)
      paramIdx++
    }

    if (category_id !== undefined) {
      // Resolve category_id — try user-prefixed version first
      let actualCategoryId = category_id
      if (!user.is_super_admin) {
        const prefixedCatId = `u${user.id}_${category_id}`
        const prefixedCat = await db.prepare('SELECT id FROM categories WHERE id = ?1').bind(prefixedCatId).first()
        if (prefixedCat) {
          actualCategoryId = prefixedCatId
        }
      }

      const catRow = await db.prepare(
        'SELECT id, user_id FROM categories WHERE id = ?1'
      ).bind(actualCategoryId).first()
      if (!catRow) {
        return c.json({ error: '目标分类不存在' }, 400)
      }
      if (catRow.user_id !== null && catRow.user_id !== user.id) {
        return c.json({ error: '不能将链接移动到其他用户的分类' }, 403)
      }
      updates.push(`category_id = ?${paramIdx}`)
      params.push(actualCategoryId)
      paramIdx++
    }

    if (updates.length === 0) {
      return c.json({ error: '无更新字段' }, 400)
    }

    const isSystemLink = ownRow.user_id === null
    params.push(id)
    if (!isSystemLink) {
      params.push(user.id)
    }

    const whereClause = isSystemLink ? `id = ?${paramIdx}` : `id = ?${paramIdx} AND user_id = ?${paramIdx + 1}`
    const sql = `UPDATE nav_links SET ${updates.join(', ')} WHERE ${whereClause}`
    const result = await db.prepare(sql).bind(...params).run()

    if (result.meta.changes === 0) {
      return c.json({ error: '链接不存在或无权操作' }, 404)
    }

    // Auto-public / auto-revert category based on link changes
    const currentLink = await db.prepare(
      'SELECT is_public, category_id FROM nav_links WHERE id = ?1'
    ).bind(id).first()
    const finalIsPublic = currentLink ? !!currentLink.is_public : false
    const finalCategoryId = currentLink ? currentLink.category_id : null

    if (finalCategoryId) {
      const categoryChanged = oldCategoryId !== finalCategoryId

      // Old category: revert to private if no public links remain
      if (oldIsPublic && (!finalIsPublic || categoryChanged)) {
        await revertCategoryIfNoPublicLinks(db, oldCategoryId)
      }

      // New category: auto-public if link became public or moved here as public
      if (finalIsPublic && (!oldIsPublic || categoryChanged)) {
        const catStatus = (user.is_super_admin || ownRow.user_id === null) ? 'approved' : 'pending'
        await db.prepare(
          `UPDATE categories SET is_public = 1, review_status = ?1, review_reason = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?2 AND is_public = 0`
        ).bind(catStatus, finalCategoryId).run()
      }
    }

    const linkResult = await db.prepare(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       WHERE l.id = ?1`
    ).bind(id).first()
    parseLinkTags(linkResult)

    return c.json({ link: linkResult })
  } catch (err) {
    console.error('[nav/my/links]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.delete('/my/links/:id', requireAuth, checkCustomization, async (c) => {
  try {
    const db = c.env.DB
    const user = c.get('user')
    const id = c.req.param('id')

    // Check ownership and review status (also get is_public + category_id)
    const ownRow = await db.prepare(
      'SELECT user_id, review_status, is_public, category_id FROM nav_links WHERE id = ?1'
    ).bind(id).first()
    if (!ownRow) {
      return c.json({ error: '链接不存在' }, 404)
    }

    if (ownRow.user_id !== user.id && !(ownRow.user_id === null && user.is_super_admin)) {
      return c.json({ error: '无权删除此链接' }, 403)
    }

    if (ownRow.review_status === 'banned') {
      return c.json({ error: '该链接已被管理员封禁，无法删除' }, 403)
    }

    const isSystemLink = ownRow.user_id === null
    const wasPublic = !!ownRow.is_public
    const linkCategoryId = ownRow.category_id

    let result
    if (isSystemLink) {
      result = await db.prepare('DELETE FROM nav_links WHERE id = ?1').bind(id).run()
    } else {
      result = await db.prepare('DELETE FROM nav_links WHERE id = ?1 AND user_id = ?2').bind(id, user.id).run()
    }

    if (result.meta.changes === 0) {
      return c.json({ error: '链接不存在或无权操作' }, 404)
    }

    // If deleted link was public, revert category to private if no public links remain
    if (wasPublic && linkCategoryId) {
      await revertCategoryIfNoPublicLinks(db, linkCategoryId)
    }

    return c.json({ message: '链接已删除' })
  } catch (err) {
    console.error('[nav/my/links]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

// ═══════════════════════════════════════════════════════
//  Export / Import
// ═══════════════════════════════════════════════════════

router.post('/export', requireAdmin, async (c) => {
  try {
    const db = c.env.DB

    const catResult = await db.prepare('SELECT * FROM categories ORDER BY sort_order').all()
    const linkResult = await db.prepare(
      `SELECT l.*, COALESCE(c.click_count, 0) AS click_count
       FROM nav_links l
       LEFT JOIN (SELECT link_id, COUNT(*) AS click_count FROM clicks GROUP BY link_id) c
       ON l.id = c.link_id
       ORDER BY l.category_id, l.sort_order`
    ).all()
    const links = linkResult.results.map(parseLinkTags)

    return c.json({
      exportedAt: new Date().toISOString(),
      version: '1.0',
      data: { categories: catResult.results, navLinks: links },
    })
  } catch (err) {
    console.error('[nav/export]', err)
    return c.json({ error: '服务器内部错误' }, 500)
  }
})

router.post('/import', requireAdmin, async (c) => {
  try {
    const db = c.env.DB
    const body = await c.req.json()
    const { data, mode = 'replace' } = body

    if (!data || !Array.isArray(data.categories) || !Array.isArray(data.navLinks)) {
      return c.json({ error: '数据格式错误：需要 { categories: [...], navLinks: [...] }' }, 400)
    }

    const nullOr = (v) => v == null ? null : v
    const toDatetime = (v) => {
      if (!v) return null
      try { return new Date(v).toISOString().replace('T', ' ').replace('Z', '') } catch { return null }
    }

    if (mode === 'replace') {
      // Delete in correct order
      await db.prepare('DELETE FROM nav_links').run()
      await db.prepare('DELETE FROM categories').run()
    }

    // Insert categories first
    let catCount = 0
    for (let i = 0; i < data.categories.length; i++) {
      const cat = data.categories[i]
      try {
        if (mode === 'replace') {
          const r = await db.prepare(
            `INSERT INTO categories (id, label, icon, sort_order, user_id, is_public, review_status, review_reason, reviewed_by, reviewed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
          ).bind(
            cat.id, cat.label, cat.icon || 'Hash', cat.sort_order ?? i,
            nullOr(cat.user_id), cat.is_public ?? 0, cat.review_status || 'approved',
            nullOr(cat.review_reason), nullOr(cat.reviewed_by), toDatetime(cat.reviewed_at),
          ).run()
          if (r.meta.changes > 0) catCount++
        } else {
          // merge mode: INSERT OR REPLACE
          const r = await db.prepare(
            `INSERT OR REPLACE INTO categories (id, label, icon, sort_order, user_id, is_public, review_status, review_reason, reviewed_by, reviewed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
          ).bind(
            cat.id, cat.label, cat.icon || 'Hash', cat.sort_order ?? i,
            nullOr(cat.user_id), cat.is_public ?? 0, cat.review_status || 'approved',
            nullOr(cat.review_reason), nullOr(cat.reviewed_by), toDatetime(cat.reviewed_at),
          ).run()
          if (r.meta.changes > 0) catCount++
        }
      } catch (err) {
        if (err.message && err.message.includes('UNIQUE constraint') && mode === 'merge') {
          // In merge mode with OR REPLACE, this shouldn't happen but handle defensively
          console.error('[nav/import] category insert failed:', cat.id, err.message)
        }
      }
    }

    // Then insert links
    let linkCount = 0
    for (const link of data.navLinks) {
      if (!isValidHttpUrl(link.url)) {
        return c.json({ error: `链接 "${link.title || link.id}" 的 URL 格式无效，仅支持 http:// 或 https:// 协议` }, 400)
      }
      const tags = Array.isArray(link.tags) ? JSON.stringify(link.tags) : (link.tags || '[]')
      const r = await db.prepare(
        mode === 'replace'
          ? `INSERT INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, user_id, is_public, review_status, review_reason, reviewed_by, reviewed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`
          : `INSERT OR REPLACE INTO nav_links (id, title, description, url, icon, tags, category_id, sort_order, user_id, is_public, review_status, review_reason, reviewed_by, reviewed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`
      ).bind(
        link.id, link.title, link.description || '', link.url, link.icon || 'Circle', tags,
        link.category_id, link.sort_order ?? 0,
        nullOr(link.user_id), link.is_public ?? 0, link.review_status || 'pending',
        nullOr(link.review_reason), nullOr(link.reviewed_by), toDatetime(link.reviewed_at),
      ).run()
      if (r.meta.changes > 0) linkCount++
    }

    return c.json({
      message: `导入完成：${catCount} 个分类，${linkCount} 个链接`,
      mode,
      categories: catCount,
      links: linkCount,
    })
  } catch (err) {
    console.error('[nav/import]', err)
    return c.json({ error: '导入失败，请检查数据格式' }, 500)
  }
})

export default router
