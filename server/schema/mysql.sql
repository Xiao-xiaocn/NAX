-- ============================================================
-- NAX 极客全栈导航站 — MySQL 数据库建表语句
-- ────────────────────────────────────────────────────────────
-- 此文件仅包含表结构，不含 CREATE DATABASE / USE 语句。
-- 数据库名称由 init-db.js 根据 .env 中的 DB_NAME 动态创建。
--
-- 手动导入方式（数据库需已存在）:
--   mysql -u 用户名 -p 数据库名 < server/schema/mysql.sql
-- ────────────────────────────────────────────────────────────
-- 一键初始化（推荐）:
--   npm run db:init
-- ============================================================

-- ── 迁移追踪表 ──────────────────────────────────────
-- 记录已执行的 schema 迁移版本，用于增量升级。
-- 新项目初始化时自动标记 000 (initial_schema)。
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     VARCHAR(20)  NOT NULL PRIMARY KEY,
  name        VARCHAR(200) NOT NULL,
  applied_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO schema_migrations (version, name) VALUES ('000', 'initial_schema');

-- ── 用户表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username         VARCHAR(50)  NOT NULL UNIQUE,
  email            VARCHAR(255) NOT NULL UNIQUE,
  is_admin         TINYINT(1)   NOT NULL DEFAULT 0,
  is_super_admin   TINYINT(1)   NOT NULL DEFAULT 0,
  max_categories   INT UNSIGNED NOT NULL DEFAULT 20,
  max_links        INT UNSIGNED NOT NULL DEFAULT 50,
  hide_default_nav TINYINT(1)   DEFAULT NULL COMMENT 'Permission to hide default nav (NULL=follow global, 1=on, 0=off)',
  hide_nav_pref   TINYINT(1)   DEFAULT NULL COMMENT 'User toggle preference for hiding default nav (NULL=use permission)',
  can_customize   TINYINT(1)   DEFAULT NULL,
  can_use_ai      TINYINT(1)   NOT NULL DEFAULT 2 COMMENT 'AI 权限：0=禁止 1=允许 2=跟随全局(user_ai_enabled)',
  hover_enabled    TINYINT(1)   NOT NULL DEFAULT 1,
  hover_delay      INT UNSIGNED NOT NULL DEFAULT 500,
  password_hash    VARCHAR(255) NOT NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_email (email),
  INDEX idx_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 分类表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id            VARCHAR(50)   NOT NULL PRIMARY KEY,
  label         VARCHAR(100)  NOT NULL,
  icon          VARCHAR(50)   NOT NULL DEFAULT 'Hash',
  sort_order    INT           NOT NULL DEFAULT 0,
  user_id       INT UNSIGNED  DEFAULT NULL,
  is_public     TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '0=私有 1=所有人可见 2=登录可见',
  review_status ENUM('pending','approved','rejected','banned') NOT NULL DEFAULT 'approved',
  review_reason VARCHAR(500)  DEFAULT NULL,
  reviewed_by   INT UNSIGNED  DEFAULT NULL,
  reviewed_at   DATETIME      DEFAULT NULL,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_sort (sort_order),
  INDEX idx_cat_user (user_id),
  INDEX idx_cat_public (is_public),
  INDEX idx_cat_review_status (review_status),
  CONSTRAINT fk_categories_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 导航链接表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS nav_links (
  id            VARCHAR(50)   NOT NULL PRIMARY KEY,
  title         VARCHAR(200)  NOT NULL,
  description   VARCHAR(500)  NOT NULL DEFAULT '',
  url           VARCHAR(2048) NOT NULL,
  icon          VARCHAR(50)   NOT NULL DEFAULT 'Circle',
  tags          JSON          NOT NULL,
  category_id   VARCHAR(50)   NOT NULL,
  sort_order    INT           NOT NULL DEFAULT 0,
  user_id       INT UNSIGNED  DEFAULT NULL,
  is_public     TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '0=私有 1=所有人可见 2=登录可见',
  review_status  ENUM('pending','approved','rejected','banned') NOT NULL DEFAULT 'pending',
  review_reason  VARCHAR(500)  DEFAULT NULL,
  reviewed_by   INT UNSIGNED  DEFAULT NULL,
  reviewed_at   DATETIME      DEFAULT NULL,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_category (category_id),
  INDEX idx_sort (sort_order),
  INDEX idx_link_user (user_id),
  INDEX idx_link_public (is_public),
  CONSTRAINT fk_nav_links_category
    FOREIGN KEY (category_id) REFERENCES categories(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_nav_links_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 点击记录表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS clicks (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  link_id       VARCHAR(50)  NOT NULL,
  user_id       INT UNSIGNED  DEFAULT NULL,
  ip_address    VARCHAR(45)  NOT NULL DEFAULT '',
  country       VARCHAR(100) NOT NULL DEFAULT '',
  user_agent    VARCHAR(512) NOT NULL DEFAULT '',
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_link_id (link_id),
  INDEX idx_user_id (user_id),
  INDEX idx_created_at (created_at),
  CONSTRAINT fk_clicks_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 应用设置表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
  setting_key   VARCHAR(100) NOT NULL PRIMARY KEY,
  setting_value TEXT         NOT NULL,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('leaderboard_visibility', 'public');
INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('registration_enabled', 'true');
INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('user_customization_enabled', 'true');
INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('user_hide_default_nav_enabled', 'true');
INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('user_ai_enabled', 'true');
INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('allowed_email_domains', '');

-- ── 验证码表 ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS verification_codes (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email         VARCHAR(255) NOT NULL,
  code          VARCHAR(10)  NOT NULL,
  type          ENUM('register', 'reset') NOT NULL DEFAULT 'register',
  expires_at    DATETIME     NOT NULL,
  used          TINYINT(1)   NOT NULL DEFAULT 0,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_email_type (email, type),
  INDEX idx_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
