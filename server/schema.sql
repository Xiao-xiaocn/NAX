-- ============================================================
-- NAX 极客全栈导航站 — MySQL 数据库结构
-- 运行方式: mysql -u root -p < server/schema.sql
-- ============================================================

CREATE DATABASE IF NOT EXISTS nax_nav
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE nax_nav;

-- ── 用户表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(50)  NOT NULL UNIQUE,
  email         VARCHAR(255) NOT NULL UNIQUE,
  is_admin      TINYINT(1)   NOT NULL DEFAULT 0,
  password_hash VARCHAR(255) NOT NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_email (email),
  INDEX idx_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 分类表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id            VARCHAR(50)   NOT NULL PRIMARY KEY,
  label         VARCHAR(100)  NOT NULL,
  icon          VARCHAR(50)   NOT NULL DEFAULT 'Hash',
  sort_order    INT           NOT NULL DEFAULT 0,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_sort (sort_order)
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
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_category (category_id),
  INDEX idx_sort (sort_order),
  CONSTRAINT fk_nav_links_category
    FOREIGN KEY (category_id) REFERENCES categories(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 点击记录表 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS clicks (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  link_id       VARCHAR(50)  NOT NULL,
  ip_address    VARCHAR(45)  NOT NULL DEFAULT '',
  country       VARCHAR(100) NOT NULL DEFAULT '',
  user_agent    VARCHAR(512) NOT NULL DEFAULT '',
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_link_id (link_id),
  INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 分类表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id            VARCHAR(50)   NOT NULL PRIMARY KEY,
  label         VARCHAR(100)  NOT NULL,
  icon          VARCHAR(50)   NOT NULL DEFAULT 'Hash',
  sort_order    INT           NOT NULL DEFAULT 0,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_sort (sort_order)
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
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_category (category_id),
  INDEX idx_sort (sort_order),
  CONSTRAINT fk_nav_links_category
    FOREIGN KEY (category_id) REFERENCES categories(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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

-- ── 分类表 ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id            VARCHAR(50)   NOT NULL PRIMARY KEY,
  label         VARCHAR(100)  NOT NULL,
  icon          VARCHAR(50)   NOT NULL DEFAULT 'Hash',
  sort_order    INT           NOT NULL DEFAULT 0,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_sort (sort_order)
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
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_category (category_id),
  INDEX idx_sort (sort_order),
  CONSTRAINT fk_nav_links_category
    FOREIGN KEY (category_id) REFERENCES categories(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
