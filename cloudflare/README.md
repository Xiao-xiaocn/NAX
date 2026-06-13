# NAX Cloudflare 全栈部署教程

将 NAX 极客全栈导航站**完整迁移**到 Cloudflare 免费套餐：Workers（后端）+ D1（数据库）+ Pages（前端）+ Pages Functions（API 代理）。

## 架构图

```
用户浏览器
  │
  ├── https://你的域名.com/
  │       │
  │       ├── /, /admin/* 等页面路由
  │       │   └── Cloudflare Pages（全球 CDN 分发 Vue 3 SPA 静态资源）
  │       │
  │       └── /api/*
  │           └── Pages Functions（functions/api/[[path]].js）
  │               └── 反向代理 → Cloudflare Worker
  │                   └── D1 数据库（SQLite，全球读、就近写）
```

**为什么需要 Pages Functions？**
- Cloudflare Pages 的 `_redirects` 文件只能做 SPA 回退（`/* → /index.html 200`），无法代理外部请求
- Pages Functions 运行在 Pages 的边缘节点上，将 `/api/*` 请求反向代理到 Worker
- 同一个域名下前后端同源，无需跨域，避免 CORS/CSRF 问题

## 技术栈对照

| 原组件 | Cloudflare 替代 | 免费额度 |
|--------|----------------|---------|
| Express.js (Node) | Workers (Hono) | 10万次/天 |
| MySQL | D1 (SQLite) | 5GB 存储，50亿行读/月 |
| 静态资源 | Pages | 无限带宽 |
| Nodemailer | MailChannels | 免费（CF 集成） |
| ip-api.com | `request.cf` + ip-api | 免费 |
| JWT (Node crypto) | Web Crypto API | 零依赖 |
| 密码哈希 (PBKDF2) | Web Crypto API | 零依赖 |

## 文件结构

```
项目根目录/
├── cloudflare/                   ← 本教程关注的核心目录
│   ├── README.md                 ← 本教程
│   ├── wrangler.toml             ← Workers + D1 绑定 + 环境变量
│   ├── deploy.sh                 ← 一键部署脚本
│   ├── migrations/
│   │   └── 0001_initial.sql      ← D1 建表（7张表 + 默认设置）
│   └── worker/                   ← Worker 源码（53 个 API 端点）
│       ├── index.js              ← Hono 入口：CORS、CSRF、路由挂载
│       ├── data/seed.js          ← 种子数据（16 链接 + 5 分类）
│       ├── middleware/auth.js    ← JWT + PBKDF2 + 5 个认证中间件
│       ├── routes/               ← 路由模块
│       │   ├── auth.js           ← /api/auth/*      9 端点
│       │   ├── nav-data.js       ← /api/nav/*      20 端点
│       │   ├── clicks.js         ← /api/clicks/*    5 端点
│       │   ├── admin.js          ← /api/admin/*    17 端点
│       │   ├── favicon.js        ← /api/favicon/*   1 端点
│       │   └── ai.js             ← /api/ai/*        1 端点
│       └── services/
│           ├── mailer.js         ← MailChannels / SMTP Relay / Console
│           └── geoip.js          ← CF 内置 geo + ip-api 回退
├── functions/
│   └── api/
│       └── [[path]].js           ← Pages Function: /api/* → Worker 代理
├── public/
│   ├── _redirects               ← SPA 回退规则
│   └── _headers                 ← 安全响应头
└── wrangler.toml                 ← Pages 部署配置（根目录，仅 pages_build_output_dir）
```

## 第一步：准备工作

### 1.1 注册 Cloudflare 账号
前往 [dash.cloudflare.com](https://dash.cloudflare.com) 注册。

### 1.2 安装 Wrangler CLI

```bash
npm install -g wrangler
```

### 1.3 登录

```bash
wrangler login
```

浏览器会自动打开 Cloudflare 授权页面，点击"允许"即可。

### 1.4 准备域名（可选）

如果你打算使用自定义域名，先在 Cloudflare Dashboard → Websites → Add a site 中添加你的域名，并将域名的 NS 记录修改为 Cloudflare 分配的 Name Server。

> **注意**：使用 `*.pages.dev` 免费域名可以跳过这一步。

## 第二步：创建 D1 数据库

```bash
# 在项目根目录执行
cd /path/to/nax

# 创建生产数据库
npx wrangler d1 create nax-db-prod
```

输出示例：
```
✅ Successfully created DB 'nax-db-prod' in region APAC
database_id = "741a02ff-204e-4c46-b98f-a89cf47b2347"
```

记录下这个 `database_id`。

> **提示**：可以同时创建开发库 `npx wrangler d1 create nax-db-dev`，避免在开发调试时影响生产数据。

## 第三步：初始化数据库表

```bash
npx wrangler d1 execute nax-db-prod --remote \
  --file=cloudflare/migrations/0001_initial.sql
```

这会创建 7 张表：
- `users` — 用户
- `categories` — 导航分类
- `nav_links` — 导航链接
- `clicks` — 点击记录
- `verification_codes` — 邮箱验证码
- `settings` — 站点设置
- `schema_migrations` — 迁移版本记录

### 验证

```bash
npx wrangler d1 execute nax-db-prod --remote --command ".tables"
```

应输出以上 7 张表名。

## 第四步：配置 wrangler.toml

编辑 `cloudflare/wrangler.toml`，将第三步获得的 `database_id` 填入：

```toml
# cloudflare/wrangler.toml
name = "nax-nav"
main = "worker/index.js"
compatibility_date = "2025-06-13"

[[d1_databases]]
binding = "DB"
database_name = "nax-db-prod"
database_id = "741a02ff-204e-4c46-b98f-a89cf47b2347"  # ← 替换为你的 database_id

[env.production]
name = "nax-nav-prod"

[[env.production.d1_databases]]
binding = "DB"
database_name = "nax-db-prod"
database_id = "741a02ff-204e-4c46-b98f-a89cf47b2347"  # ← 同上

[env.production.vars]
NODE_ENV = "production"
JWT_SECRET = "换成你自己的随机密钥（至少32字符）"
CORS_ORIGINS = "https://你的域名.com,https://www.你的域名.com"
```

**关键配置说明：**

| 变量 | 说明 |
|------|------|
| `JWT_SECRET` | 生产环境必须修改，Worker 会拒绝使用默认密钥启动 |
| `CORS_ORIGINS` | 逗号分隔，支持 `*.域名.com` 通配符 |
| `NODE_ENV` | `production` 启用邮件真实发送（否则验证码打印到控制台） |

## 第五步：配置 CORS 和安全头

### 5.1 Pages 安全头（`public/_headers`）

```
# public/_headers
/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN
  Referrer-Policy: strict-origin-when-cross-origin
```

### 5.2 SPA 路由回退（`public/_redirects`）

```
# public/_redirects
/*  /index.html  200
```

> `200` 状态码表示服务端渲染 `index.html`（而不是 301 跳转），让 Vue Router 处理前端路由。

## 第六步：部署全栈

### 方式一：一键脚本

```bash
# 部署到生产环境
bash cloudflare/deploy.sh all production
```

### 方式二：逐步部署

```bash
# 1. 构建前端（生成 dist/ 目录）
npm run build

# 2. 部署 Worker（后端 + D1）
npx wrangler deploy --config cloudflare/wrangler.toml --env production

# 3. 部署 Pages（前端）
npx wrangler pages deploy dist --project-name=nax-nav --branch=main
```

### 方式三：仅更新 Worker

如果只改了后端代码，无需重新构建前端：

```bash
npx wrangler deploy --config cloudflare/wrangler.toml --env production
```

## 第七步：初始化和种子数据

### 7.1 注册超级管理员

打开浏览器访问你的 Pages 地址（如 `https://nax-nav.pages.dev`），页面会自动检测到没有用户 → 显示注册表单。第一个注册的用户自动成为**超级管理员**。

### 7.2 或通过 API 种子数据

```bash
# 先注册一个账号
curl -X POST https://你的域名.com/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","email":"admin@example.com","password":"你的密码"}'

# 获取登录 token
TOKEN=$(curl -s -X POST https://你的域名.com/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"login":"admin","password":"你的密码"}' \
  | node -e "process.stdin.on('data',d=>console.log(JSON.parse(d).token))")

# 种子数据：5个分类 + 16个常用开发链接
curl -X POST https://你的域名.com/api/nav/seed \
  -H "Authorization: Bearer $TOKEN"
```

## 第八步：添加自定义域名（可选）

### 8.1 确保域名在 Cloudflare 上

在 Cloudflare Dashboard → Websites 中添加域名并修改 NS 记录。

### 8.2 添加到 Pages 项目

Cloudflare Dashboard → Workers & Pages → 你的 Pages 项目 → Custom domains → Set up a custom domain。

输入域名（如 `nav.yourdomain.com`），Cloudflare 会自动添加 DNS 记录和 SSL 证书。

### 8.3 更新 CORS_ORIGINS

添加域名后，更新 Worker 环境变量：

```bash
# 方式一：Dashboard 手动设置
# Workers & Pages → nax-nav → Settings → Variables → 编辑 CORS_ORIGINS

# 方式二：修改 wrangler.toml 后重新部署
# [env.production.vars]
# CORS_ORIGINS = "https://nav.你的域名.com,*.你的域名.com"
npx wrangler deploy --config cloudflare/wrangler.toml --env production
```

### 8.4 设置 API_ORIGIN Secret

Pages Function 需要知道 Worker 地址来代理 API 请求：

```bash
echo "https://nax-nav-prod.你的用户名.workers.dev" | npx wrangler pages secret put API_ORIGIN --project-name=nax-nav
```

## 环境变量速查表

| 变量 | 位置 | 必填 | 说明 |
|------|------|------|------|
| `JWT_SECRET` | Worker vars / wrangler.toml | **生产必填** | 随机密钥，长度≥32 |
| `CORS_ORIGINS` | Worker vars / wrangler.toml | 推荐 | 逗号分隔，如 `https://a.com,*.b.com` |
| `NODE_ENV` | Worker vars / wrangler.toml | 推荐 | `production` 启用邮件发送 |
| `API_ORIGIN` | Pages Secret | **必须** | Worker URL，供 Pages Function 代理 |
| `SMTP_HOST` | 站点设置（数据库） | 邮件必填 | SMTP 服务器地址 |
| `SMTP_PORT` | 站点设置（数据库） | 否 | 默认 587 |
| `SMTP_USER` | 站点设置（数据库） | 邮件必填 | SMTP 用户名 |
| `SMTP_PASS` | 站点设置（数据库） | 邮件必填 | SMTP 密码/授权码 |
| `SMTP_FROM` | 站点设置（数据库） | 否 | 发件人地址 |

## 常用运维命令

```bash
# 查看 Worker 日志（实时）
npx wrangler tail --config cloudflare/wrangler.toml

# 查询 D1 数据库
npx wrangler d1 execute nax-db-prod --remote --command "SELECT * FROM users;"

# 查看 Worker 部署历史
npx wrangler deployments --config cloudflare/wrangler.toml

# 回滚到上一个版本
npx wrangler rollback --config cloudflare/wrangler.toml

# 查看 Pages 部署历史
npx wrangler pages deployment list --project-name=nax-nav

# 在本地开发
npx wrangler dev --config cloudflare/wrangler.toml
```

## 常见问题排查

### Q: 访问 /api/* 返回 HTML 而不是 JSON
**原因**：`functions/api/[[path]].js` 文件不存在或未部署。
**解决**：确认 `functions/api/[[path]].js` 存在，重新部署 Pages `npx wrangler pages deploy dist --project-name=nax-nav --branch=main`。

### Q: API 返回「请求来源不被允许」
**原因**：Worker 的 CSRF 检测拦截了来自未知 Origin 的请求。
**解决**：将自定义域名加入 `CORS_ORIGINS` 环境变量，重新部署 Worker。

### Q: 注册时收不到验证邮件
**原因**：`NODE_ENV` 不是 `production`，或未配置 SMTP。
**解决**：
1. 确认 `NODE_ENV=production` 已设置
2. 在管理面板 → 站点设置中配置 SMTP 参数
3. 或在 Worker 日志中查看验证码（开发模式会打印到控制台）

### Q: 「JWT_SECRET 使用默认值，生产环境拒绝启动」
**原因**：生产模式下 Worker 检测到使用了默认密钥。
**解决**：在 `wrangler.toml` 或 Dashboard Variables 中设置自定义 `JWT_SECRET`。

### Q: Worker 部署失败「setInterval is not allowed within global scope」
**原因**：Cloudflare Workers 禁止在模块顶层作用域使用定时器。
**解决**：代码已做惰性清理处理，如果你自行修改了 Worker 代码，请将 `setInterval` 调用移到请求处理逻辑内部。

### Q: D1 返回「no such table」
**原因**：未执行数据库迁移。
**解决**：执行 `npx wrangler d1 execute nax-db-prod --remote --file=cloudflare/migrations/0001_initial.sql`。

## 免费套餐限制

| 服务 | 免费额度 | 够用吗？ |
|------|---------|----------|
| Workers | 10万次请求/天 | ✅ 个人/小团队导航站 |
| D1 | 5GB存储，50亿行读/月 | ✅ 数百万点击记录 |
| Pages | 无限带宽，500次构建/月 | ✅ 静态资源零成本 |
| MailChannels | 免费（CF集成） | ✅ 注册验证邮件 |

**总结**：对于一个导航站来说，Cloudflare 免费套餐完全够用。
