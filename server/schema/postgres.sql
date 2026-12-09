-- ============================================================
-- NAX 极客全栈导航站 — PostgreSQL 数据库建表语句
-- ────────────────────────────────────────────────────────────
-- 数据库由 init-db.js 根据 .env 中的 DB_NAME 自动创建。
-- 手动导入方式（数据库需已存在）:
--   psql -U 用户名 -d 数据库名 -f server/schema/postgres.sql
-- 一键初始化（推荐）:
--   DB_CLIENT=postgres npm run db:init
-- ============================================================

-- ── 迁移追踪表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     VARCHAR(20)  NOT NULL PRIMARY KEY,
  name        VARCHAR(200) NOT NULL,
  applied_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO schema_migrations (version, name) VALUES ('000', 'initial_schema')
ON CONFLICT (version) DO NOTHING;

-- ── 用户表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id               SERIAL PRIMARY KEY,
  username         VARCHAR(50)  NOT NULL UNIQUE,
  email            VARCHAR(255) NOT NULL UNIQUE,
  is_admin         SMALLINT     NOT NULL DEFAULT 0,
  is_super_admin   SMALLINT     NOT NULL DEFAULT 0,
  max_categories   INTEGER      NOT NULL DEFAULT 20,
  max_links        INTEGER      NOT NULL DEFAULT 50,
  hide_default_nav SMALLINT     DEFAULT NULL,
  hide_nav_pref    SMALLINT     DEFAULT NULL,
  can_customize    SMALLINT     DEFAULT NULL,
  can_use_ai       SMALLINT     NOT NULL DEFAULT 2, -- AI 权限：0=禁止 1=允许 2=跟随全局(user_ai_enabled)
  hover_enabled    SMALLINT     NOT NULL DEFAULT 1,
  hover_delay      INTEGER      NOT NULL DEFAULT 500,
  password_hash    VARCHAR(255) NOT NULL,
  created_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ── 分类表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id            VARCHAR(50)   NOT NULL PRIMARY KEY,
  label         VARCHAR(100)  NOT NULL,
  icon          VARCHAR(50)   NOT NULL DEFAULT 'Hash',
  sort_order    INTEGER       NOT NULL DEFAULT 0,
  user_id       INTEGER       DEFAULT NULL REFERENCES users(id)
                ON DELETE CASCADE ON UPDATE CASCADE,
  is_public     SMALLINT      NOT NULL DEFAULT 0, -- 0=private, 1=public, 2=login-only
  review_status VARCHAR(20)   NOT NULL DEFAULT 'approved'
                CHECK (review_status IN ('pending', 'approved', 'rejected', 'banned')),
  review_reason VARCHAR(500)  DEFAULT NULL,
  reviewed_by   INTEGER       DEFAULT NULL,
  reviewed_at   TIMESTAMP     DEFAULT NULL,
  created_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_categories_sort ON categories (sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_user ON categories (user_id);
CREATE INDEX IF NOT EXISTS idx_categories_public ON categories (is_public);
CREATE INDEX IF NOT EXISTS idx_categories_review_status ON categories (review_status);

-- ── 导航链接表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS nav_links (
  id            VARCHAR(50)   NOT NULL PRIMARY KEY,
  title         VARCHAR(200)  NOT NULL,
  description   VARCHAR(500)  NOT NULL DEFAULT '',
  url           VARCHAR(2048) NOT NULL,
  icon          VARCHAR(50)   NOT NULL DEFAULT 'Circle',
  tags          TEXT          NOT NULL,
  category_id   VARCHAR(50)   NOT NULL REFERENCES categories(id)
                ON DELETE CASCADE ON UPDATE CASCADE,
  sort_order    INTEGER       NOT NULL DEFAULT 0,
  user_id       INTEGER       DEFAULT NULL REFERENCES users(id)
                ON DELETE CASCADE ON UPDATE CASCADE,
  is_public     SMALLINT      NOT NULL DEFAULT 0, -- 0=private, 1=public, 2=login-only
  review_status VARCHAR(20)   NOT NULL DEFAULT 'pending'
                CHECK (review_status IN ('pending', 'approved', 'rejected', 'banned')),
  review_reason VARCHAR(500)  DEFAULT NULL,
  reviewed_by   INTEGER       DEFAULT NULL,
  reviewed_at   TIMESTAMP     DEFAULT NULL,
  created_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_nav_links_category ON nav_links (category_id);
CREATE INDEX IF NOT EXISTS idx_nav_links_sort ON nav_links (sort_order);
CREATE INDEX IF NOT EXISTS idx_nav_links_user ON nav_links (user_id);
CREATE INDEX IF NOT EXISTS idx_nav_links_public ON nav_links (is_public);
CREATE INDEX IF NOT EXISTS idx_nav_links_review_status ON nav_links (review_status);

-- ── 点击记录表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS clicks (
  id            BIGSERIAL PRIMARY KEY,
  link_id       VARCHAR(50)  NOT NULL,
  user_id       INTEGER      DEFAULT NULL REFERENCES users(id) ON DELETE SET NULL,
  ip_address    VARCHAR(45)  NOT NULL DEFAULT '',
  country       VARCHAR(100) NOT NULL DEFAULT '',
  user_agent    VARCHAR(512) NOT NULL DEFAULT '',
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_clicks_link_id ON clicks (link_id);
CREATE INDEX IF NOT EXISTS idx_clicks_user_id ON clicks (user_id);
CREATE INDEX IF NOT EXISTS idx_clicks_created_at ON clicks (created_at);

-- ── 应用设置表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
  setting_key   VARCHAR(100) NOT NULL PRIMARY KEY,
  setting_value TEXT         NOT NULL,
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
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
  id            SERIAL PRIMARY KEY,
  email         VARCHAR(255) NOT NULL,
  code          VARCHAR(10)  NOT NULL,
  type          VARCHAR(20)  NOT NULL DEFAULT 'register'
                CHECK (type IN ('register', 'reset')),
  expires_at    TIMESTAMP    NOT NULL,
  used          SMALLINT     NOT NULL DEFAULT 0,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_codes_email_type ON verification_codes (email, type);
CREATE INDEX IF NOT EXISTS idx_codes_expires ON verification_codes (expires_at);

-- ── updated_at 自动更新 ─────────────────────────────

CREATE OR REPLACE FUNCTION nax_set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION nax_set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated_at ON categories;
CREATE TRIGGER trg_categories_updated_at BEFORE UPDATE ON categories
FOR EACH ROW EXECUTE FUNCTION nax_set_updated_at();

DROP TRIGGER IF EXISTS trg_nav_links_updated_at ON nav_links;
CREATE TRIGGER trg_nav_links_updated_at BEFORE UPDATE ON nav_links
FOR EACH ROW EXECUTE FUNCTION nax_set_updated_at();

DROP TRIGGER IF EXISTS trg_settings_updated_at ON settings;
CREATE TRIGGER trg_settings_updated_at BEFORE UPDATE ON settings
FOR EACH ROW EXECUTE FUNCTION nax_set_updated_at();
