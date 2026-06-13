# NAX Cloudflare 全栈部署指南

将 NAX 导航站**完整迁移**到 Cloudflare 平台：Workers（后端）+ D1（数据库）+ Pages（前端）。

## 架构

```
用户浏览器
    ├── /, /admin/* 等页面路由
    │   └── Cloudflare Pages (Vue 3 SPA 静态资源 — 全球CDN)
    │
    └── /api/*
        └── Cloudflare Worker (Hono — 替代 Express)
            └── D1 数据库 (SQLite — 替代 MySQL)
```

| 原组件 | Cloudflare 替代 | 说明 |
|--------|----------------|------|
| Express.js | Cloudflare Workers (Hono) | 无服务器，全球边缘运行 |
| MySQL | D1 (SQLite) | 5GB免费，自动备份 |
| Nodemailer | MailChannels / SMTP Relay | Worker 原生 fetch 发送 |
| ip-api.com | `request.cf` + ip-api.com | CF 内置 geo + API 回退 |
| JWT (Node crypto) | Web Crypto API | 零依赖，原生支持 |

## 文件结构（仅 cloudflare/ 目录）

```
cloudflare/
├── README.md                    # 本文件
├── wrangler.toml               # Workers + D1 + 环境变量
├── deploy.sh                   # 一键部署脚本
├── migrations/
│   └── 0001_initial.sql        # D1 数据库建表（MySQL → SQLite 转换）
└── worker/
    ├── index.js                # Hono 入口，挂载所有路由
    ├── data/
    │   └── seed.js             # 种子数据（独立副本，Worker 无法引用 src/）
    ├── middleware/
    │   └── auth.js             # JWT 签名/验证 + PBKDF2 密码哈希 + 5 个中间件
    ├── routes/
    │   ├── auth.js             # /api/auth/* (9 端点)
    │   ├── nav-data.js         # /api/nav/* (20 端点)
    │   ├── clicks.js           # /api/clicks/* (5 端点)
    │   ├── admin.js            # /api/admin/* (17 端点)
    │   ├── favicon.js          # /api/favicon/* (1 端点)
    │   └── ai.js               # /api/ai/* (1 端点)
    └── services/
        ├── mailer.js           # 邮件发送（MailChannels / SMTP Relay / Console）
        └── geoip.js            # IP 地理位置解析
```

## 部署步骤

### 1. 前置条件

- Cloudflare 账号
- 安装 Wrangler CLI：`npm install -g wrangler`
- 登录：`wrangler login`

### 2. 创建 D1 数据库

```bash
# 创建 D1 数据库
npx wrangler d1 create nax-db

# 记录输出的 database_id，填入 wrangler.toml 的 [[d1_databases]] 段
```

### 3. 执行数据库迁移

```bash
npx wrangler d1 execute nax-db --file=cloudflare/migrations/0001_initial.sql
```

### 4. 配置环境变量

在 Cloudflare Dashboard → Workers & Pages → 项目 → Settings → Variables 中设置：

| 变量名 | 必填 | 说明 |
|--------|------|------|
| `JWT_SECRET` | **生产必填** | JWT 签名密钥（随机字符串，长度≥32） |
| `CORS_ORIGINS` | 否 | CORS 允许的前端域名（逗号分隔，支持 `*.domain.com`） |
| `NODE_ENV` | 否 | 设 `production` 启用邮件发送 |
| `SMTP_HOST` | 邮件必填 | SMTP 服务器地址 |
| `SMTP_PORT` | 否 | SMTP 端口（默认 587） |
| `SMTP_USER` | 邮件必填 | SMTP 用户名 |
| `SMTP_PASS` | 邮件必填 | SMTP 密码/授权码 |
| `SMTP_FROM` | 否 | 发件人地址 |
| `SITE_NAME` | 否 | 站点名称（默认取数据库设置） |

### 5. 部署 Worker

```bash
# 部署 Worker
npx wrangler deploy --config cloudflare/wrangler.toml

# 或使用一键脚本
bash cloudflare/deploy.sh
```

### 6. 部署前端到 Cloudflare Pages

```bash
# 构建前端
npm run build

# 部署到 Cloudflare Pages
npx wrangler pages deploy dist --project-name=nax-nav
```

### 7. 配置 Worker 路由（可选）

如果需要 Worker 和 Pages 共享同一个域名：

1. 在 Cloudflare Dashboard → 域名 → Workers 路由
2. 添加路由：`yourdomain.com/api/*` → nax-nav Worker
3. Pages 处理其他所有路径（SPA）

### 8. 初始化种子数据

部署后访问（需要管理员 token）：

```bash
curl -X POST https://your-worker.workers.dev/api/nav/seed \
  -H "Authorization: Bearer <admin-token>"
```

## 与原项目的区别

| 特性 | 原版 (Express + MySQL) | Cloudflare 版 |
|------|----------------------|--------------|
| 密码哈希 | Node crypto PBKDF2 | Web Crypto PBKDF2 (兼容) |
| JWT | Node crypto HMAC | Web Crypto HMAC (兼容) |
| 令牌格式 | 完全相同的 `header.payload.sig` 格式 | 完全相同，可互操作 |
| 数据库 | MySQL | D1 (SQLite) |
| SQL 语法 | MySQL 方言 | SQLite 方言 |
| 邮件 | Nodemailer SMTP | MailChannels / HTTP Relay |
| 外键约束 | MySQL 强制 | 应用层检查（D1 不支持） |
| 定时任务 | setInterval (Node) | setInterval (Worker isolate) |
| 速率限制 | 内存 Map (同进程) | 内存 Map (同 isolate) |

## 注意事项

- **D1 限制**：D1 不支持 FOREIGN KEY，级联删除由应用代码处理
- **Worker 限制**：单次请求 CPU 时间有限（免费版 10ms，付费版 30s 墙钟时间）
- **Token 黑名单**：Worker 重启时丢失（冷启动），但 token 本身有 7 天过期
- **速率限制**：使用内存 Map，冷启动时清零
- **邮件服务**：生产环境优先使用 MailChannels（Cloudflare 免费集成），需配置 DKIM
- **JWT_SECRET**：务必在生产环境覆盖默认值，否则 Worker 拒绝启动
