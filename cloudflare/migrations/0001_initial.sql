-- ============================================================
-- NAX 极客全栈导航站 — D1 (SQLite) 数据库建表语句
-- ────────────────────────────────────────────────────────────
-- 从 MySQL schema.sql 转换而来，适配 Cloudflare D1 (SQLite)
-- 用于 Cloudflare Workers + D1 迁移
--
-- 关键转换:
--   INT UNSIGNED AUTO_INCREMENT → INTEGER PRIMARY KEY AUTOINCREMENT
--   VARCHAR(N) → TEXT
--   TINYINT(1) → INTEGER (0/1)
--   ENUM(...) → TEXT (带 CHECK 约束)
--   JSON → TEXT (JSON 字符串，JS 中解析)
--   DATETIME DEFAULT CURRENT_TIMESTAMP → TEXT DEFAULT (datetime('now'))
--   ON UPDATE CURRENT_TIMESTAMP → 应用代码处理
--   ENGINE/COLLATE → 删除
--   INSERT IGNORE → INSERT OR IGNORE
--   FOREIGN KEY → 删除 (D1 不强制外键)
--   NOW() → datetime('now')
--   CURDATE() → date('now')
-- ============================================================

-- 启用外键检查 (D1 在生产环境中已默认开启)
PRAGMA foreign_keys = ON;

-- ── 迁移追踪表 ──────────────────────────────────────
-- 记录已执行的 schema 迁移版本，用于增量升级。
-- 新项目初始化时自动标记 000 (initial_schema)。
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     TEXT NOT NULL PRIMARY KEY,
  name        TEXT NOT NULL,
  applied_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO schema_migrations (version, name) VALUES ('000', 'initial_schema');

-- ── 用户表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  username         TEXT NOT NULL UNIQUE,
  email            TEXT NOT NULL UNIQUE,
  is_admin         INTEGER NOT NULL DEFAULT 0,
  is_super_admin   INTEGER NOT NULL DEFAULT 0,
  max_categories   INTEGER NOT NULL DEFAULT 20,
  max_links        INTEGER NOT NULL DEFAULT 50,
  hide_default_nav INTEGER DEFAULT NULL,
  hide_nav_pref    INTEGER DEFAULT NULL,
  can_customize    INTEGER DEFAULT NULL,
  can_use_ai       INTEGER NOT NULL DEFAULT 1,
  hover_enabled    INTEGER NOT NULL DEFAULT 1,
  hover_delay      INTEGER NOT NULL DEFAULT 500,
  password_hash    TEXT NOT NULL,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_username ON users (username);

-- ── 分类表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id            TEXT NOT NULL PRIMARY KEY,
  label         TEXT NOT NULL,
  icon          TEXT NOT NULL DEFAULT 'Hash',
  sort_order    INTEGER NOT NULL DEFAULT 0,
  user_id       INTEGER DEFAULT NULL,
  is_public     INTEGER NOT NULL DEFAULT 0,
  review_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (review_status IN ('pending', 'approved', 'rejected', 'banned')),
  review_reason TEXT DEFAULT NULL,
  reviewed_by   INTEGER DEFAULT NULL,
  reviewed_at   TEXT DEFAULT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cat_sort ON categories (sort_order);
CREATE INDEX IF NOT EXISTS idx_cat_user ON categories (user_id);
CREATE INDEX IF NOT EXISTS idx_cat_public ON categories (is_public);
CREATE INDEX IF NOT EXISTS idx_cat_review_status ON categories (review_status);

-- ── 导航链接表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS nav_links (
  id            TEXT NOT NULL PRIMARY KEY,
  title         TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  url           TEXT NOT NULL,
  icon          TEXT NOT NULL DEFAULT 'Circle',
  tags          TEXT NOT NULL DEFAULT '[]',
  category_id   TEXT NOT NULL,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  user_id       INTEGER DEFAULT NULL,
  is_public     INTEGER NOT NULL DEFAULT 0,
  review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'approved', 'rejected', 'banned')),
  review_reason TEXT DEFAULT NULL,
  reviewed_by   INTEGER DEFAULT NULL,
  reviewed_at   TEXT DEFAULT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_link_category ON nav_links (category_id);
CREATE INDEX IF NOT EXISTS idx_link_sort ON nav_links (sort_order);
CREATE INDEX IF NOT EXISTS idx_link_user ON nav_links (user_id);
CREATE INDEX IF NOT EXISTS idx_link_public ON nav_links (is_public);

-- ── 点击记录表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS clicks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id       TEXT NOT NULL,
  user_id       INTEGER DEFAULT NULL,
  ip_address    TEXT NOT NULL DEFAULT '',
  country       TEXT NOT NULL DEFAULT '',
  user_agent    TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clicks_link_id ON clicks (link_id);
CREATE INDEX IF NOT EXISTS idx_clicks_user_id ON clicks (user_id);
CREATE INDEX IF NOT EXISTS idx_clicks_created_at ON clicks (created_at);

-- ── 应用设置表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
  setting_key   TEXT NOT NULL PRIMARY KEY,
  setting_value TEXT NOT NULL DEFAULT '',
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO settings (setting_key, setting_value) VALUES ('leaderboard_visibility', 'public');
INSERT OR IGNORE INTO settings (setting_key, setting_value) VALUES ('registration_enabled', 'true');
INSERT OR IGNORE INTO settings (setting_key, setting_value) VALUES ('user_customization_enabled', 'true');
INSERT OR IGNORE INTO settings (setting_key, setting_value) VALUES ('user_hide_default_nav_enabled', 'true');
INSERT OR IGNORE INTO settings (setting_key, setting_value) VALUES ('allowed_email_domains', '');

-- ── 验证码表 ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS verification_codes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL,
  code          TEXT NOT NULL,
  type          TEXT NOT NULL DEFAULT 'register'
    CHECK (type IN ('register', 'reset')),
  expires_at    TEXT NOT NULL,
  used          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_vc_email_type ON verification_codes (email, type);
CREATE INDEX IF NOT EXISTS idx_vc_expires ON verification_codes (expires_at);
