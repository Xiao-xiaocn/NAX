-- ============================================================
-- NAX 极客全栈导航站 — SQLite 数据库建表语句
-- ────────────────────────────────────────────────────────────
-- 数据库文件由 init-db.js 根据 .env 中的 DB_FILE 自动创建。
-- 手动导入方式（文件不存在会自动创建）:
--   sqlite3 data/nax.db < server/schema/sqlite.sql
-- 一键初始化（推荐）:
--   DB_CLIENT=sqlite npm run db:init
-- ============================================================

-- ── 迁移追踪表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     TEXT NOT NULL PRIMARY KEY,
  name        TEXT NOT NULL,
  applied_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

INSERT INTO schema_migrations (version, name) VALUES ('000', 'initial_schema')
ON CONFLICT (version) DO NOTHING;

-- ── 用户表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  username         TEXT    NOT NULL UNIQUE,
  email            TEXT    NOT NULL UNIQUE,
  is_admin         INTEGER NOT NULL DEFAULT 0,
  is_super_admin   INTEGER NOT NULL DEFAULT 0,
  max_categories   INTEGER NOT NULL DEFAULT 20,
  max_links        INTEGER NOT NULL DEFAULT 50,
  hide_default_nav INTEGER DEFAULT NULL,
  hide_nav_pref    INTEGER DEFAULT NULL,
  can_customize    INTEGER DEFAULT NULL,
  can_use_ai       INTEGER NOT NULL DEFAULT 2, -- AI 权限：0=禁止 1=允许 2=跟随全局(user_ai_enabled)
  hover_enabled    INTEGER NOT NULL DEFAULT 1,
  hover_delay      INTEGER NOT NULL DEFAULT 500,
  password_hash    TEXT    NOT NULL,
  created_at       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ── 分类表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id            TEXT    NOT NULL PRIMARY KEY,
  label         TEXT    NOT NULL,
  icon          TEXT    NOT NULL DEFAULT 'Hash',
  sort_order    INTEGER NOT NULL DEFAULT 0,
  user_id       INTEGER DEFAULT NULL REFERENCES users(id)
                ON DELETE CASCADE ON UPDATE CASCADE,
  is_public     INTEGER NOT NULL DEFAULT 0, -- 0=private, 1=public, 2=login-only
  review_status TEXT    NOT NULL DEFAULT 'approved'
                CHECK (review_status IN ('pending', 'approved', 'rejected', 'banned')),
  review_reason TEXT    DEFAULT NULL,
  reviewed_by   INTEGER DEFAULT NULL,
  reviewed_at   TEXT    DEFAULT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_categories_sort ON categories (sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_user ON categories (user_id);
CREATE INDEX IF NOT EXISTS idx_categories_public ON categories (is_public);
CREATE INDEX IF NOT EXISTS idx_categories_review_status ON categories (review_status);

-- ── 导航链接表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS nav_links (
  id            TEXT    NOT NULL PRIMARY KEY,
  title         TEXT    NOT NULL,
  description   TEXT    NOT NULL DEFAULT '',
  url           TEXT    NOT NULL,
  icon          TEXT    NOT NULL DEFAULT 'Circle',
  tags          TEXT    NOT NULL,
  category_id   TEXT    NOT NULL REFERENCES categories(id)
                ON DELETE CASCADE ON UPDATE CASCADE,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  user_id       INTEGER DEFAULT NULL REFERENCES users(id)
                ON DELETE CASCADE ON UPDATE CASCADE,
  is_public     INTEGER NOT NULL DEFAULT 0, -- 0=private, 1=public, 2=login-only
  review_status TEXT    NOT NULL DEFAULT 'pending'
                CHECK (review_status IN ('pending', 'approved', 'rejected', 'banned')),
  review_reason TEXT    DEFAULT NULL,
  reviewed_by   INTEGER DEFAULT NULL,
  reviewed_at   TEXT    DEFAULT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_nav_links_category ON nav_links (category_id);
CREATE INDEX IF NOT EXISTS idx_nav_links_sort ON nav_links (sort_order);
CREATE INDEX IF NOT EXISTS idx_nav_links_user ON nav_links (user_id);
CREATE INDEX IF NOT EXISTS idx_nav_links_public ON nav_links (is_public);
CREATE INDEX IF NOT EXISTS idx_nav_links_review_status ON nav_links (review_status);

-- ── 点击记录表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS clicks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id       TEXT    NOT NULL,
  user_id       INTEGER DEFAULT NULL REFERENCES users(id) ON DELETE SET NULL,
  ip_address    TEXT    NOT NULL DEFAULT '',
  country       TEXT    NOT NULL DEFAULT '',
  user_agent    TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_clicks_link_id ON clicks (link_id);
CREATE INDEX IF NOT EXISTS idx_clicks_user_id ON clicks (user_id);
CREATE INDEX IF NOT EXISTS idx_clicks_created_at ON clicks (created_at);

-- ── 应用设置表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
  setting_key   TEXT NOT NULL PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

INSERT INTO settings (setting_key, setting_value) VALUES ('leaderboard_visibility', 'public')
ON CONFLICT (setting_key) DO NOTHING;
INSERT INTO settings (setting_key, setting_value) VALUES ('registration_enabled', 'true')
ON CONFLICT (setting_key) DO NOTHING;
INSERT INTO settings (setting_key, setting_value) VALUES ('user_customization_enabled', 'true')
ON CONFLICT (setting_key) DO NOTHING;
INSERT INTO settings (setting_key, setting_value) VALUES ('user_hide_default_nav_enabled', 'true')
ON CONFLICT (setting_key) DO NOTHING;
INSERT INTO settings (setting_key, setting_value) VALUES ('user_ai_enabled', 'true')
ON CONFLICT (setting_key) DO NOTHING;
INSERT INTO settings (setting_key, setting_value) VALUES ('allowed_email_domains', '')
ON CONFLICT (setting_key) DO NOTHING;

-- ── 验证码表 ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS verification_codes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT    NOT NULL,
  code          TEXT    NOT NULL,
  type          TEXT    NOT NULL DEFAULT 'register'
                CHECK (type IN ('register', 'reset')),
  expires_at    TEXT    NOT NULL,
  used          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_codes_email_type ON verification_codes (email, type);
CREATE INDEX IF NOT EXISTS idx_codes_expires ON verification_codes (expires_at);

-- ── updated_at 自动更新 ─────────────────────────────

CREATE TRIGGER IF NOT EXISTS trg_users_updated_at
AFTER UPDATE ON users FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE users SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_categories_updated_at
AFTER UPDATE ON categories FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE categories SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_nav_links_updated_at
AFTER UPDATE ON nav_links FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE nav_links SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_settings_updated_at
AFTER UPDATE ON settings FOR EACH ROW
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE settings SET updated_at = datetime('now', 'localtime') WHERE setting_key = NEW.setting_key;
END;
