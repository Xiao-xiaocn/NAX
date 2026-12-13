# NAX — 极客全栈导航站

> 开发者高效资源索引：可自托管的导航主页，支持多用户协作、权限管理、点击统计、AI 搜索建议与多主题切换。

[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org)
[![Vue](https://img.shields.io/badge/vue-3.5-green.svg)](https://vuejs.org)
[![Express](https://img.shields.io/badge/express-4.x-blue.svg)](https://expressjs.com)
[![Database](https://img.shields.io/badge/database-MySQL%20%7C%20PostgreSQL%20%7C%20SQLite-orange.svg)](#切换数据库)

## 功能特性

- 导航管理：分类 + 链接二级结构，支持拖拽排序、JSON 导入导出、链接与分类审核
- 可见范围：链接与分类支持「仅自己 / 登录可见 / 所有人可见」，后两者发布时进入审核
- 多用户体系：注册、登录、邮箱验证码、密码重置，超级管理员 / 普通管理员 / 注册用户三级权限
- 点击统计：记录点击次数、IP、国家/地区、User-Agent；后台概览提供环比指标（今日 / 近 7 天）、7 天趋势柱状图、链接排行与地区占比、最近点击动态
- 点击记录：服务端分页，支持按链接名称、ID 或网址搜索，可查看单个链接的 7 天趋势与访问明细
- IP 自动解析：点击时异步解析地理位置，后台定时补全，无需手动触发
- 多主题：跟随系统 / 浅色 / 深色三种模式，浅色与深色各 5 套主题，分别记忆用户选择
- 聚合搜索：多搜索引擎切换，可选 AI 搜索建议
- Favicon 代理：多源回退与缓存，避免第三方图标失效
- 邮件服务：SMTP 与 Resend 二选一，后台可测试发送
- AI 配置：支持 DeepSeek 与自定义 OpenAI 兼容接口，支持连接测试
- 站点设置：分组式设置面板，涵盖功能权限、品牌外观、邮件服务与全站备份恢复
- 全站备份：一键导出用户、分类、链接、点击记录与设置，支持事务化覆盖恢复
- 安全防护：同源 CSRF 校验、登录/注册/点击限流、参数化 SQL、SSRF 防护、安全响应头、接口级角色与可见性校验
- 法律页面：内置服务协议与隐私政策页面

## 技术栈

| 层    | 技术                                                           |
| ---- | ------------------------------------------------------------ |
| 前端   | Vue 3 Composition API、Vite、Tailwind CSS、Vue Router、Lucide 图标 |
| 后端   | Express 4（ES Modules）                                        |
| 数据库  | MySQL 8+ / PostgreSQL 13+ / SQLite（可切换，见「切换数据库」）            |
| 认证   | 自签名 JWT（HMAC-SHA256）                                         |
| 密码   | PBKDF2-SHA512 + 随机盐                                          |
| 邮件   | Nodemailer 10（SMTP）或 Resend API                              |
| 地理信息 | ipwho.is 主源 + ip-api 回退                                      |

## 环境要求

- Node.js >= 20（推荐 22 LTS 及以上）
- MySQL >= 8.0 或 PostgreSQL >= 13（任选其一；也可使用 SQLite，无需数据库服务）
- npm >= 9

> Nodemailer 10 要求 Node.js 20+；低于该版本会导致后端无法启动。
> SQLite 驱动使用 Node.js 内置 `node:sqlite`，需要 Node.js >= 22.13。

## 本地开发

### 1. 安装依赖

```bash
git clone https://github.com/Xiao-xiaocn/NAX
cd nax
npm install
```

### 2. 配置环境变量

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

```bash
# Linux / macOS
cp .env.example .env
```

至少填写数据库连接，并生成一个随机的 `JWT_SECRET`：

```env
# 数据库类型：mysql | postgres | sqlite
DB_CLIENT=mysql

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=你的数据库密码
DB_NAME=nax_nav

# 使用 SQLite 时改为：
# DB_CLIENT=sqlite
# DB_FILE=data/nax.db

API_PORT=3001
BIND_HOST=0.0.0.0
NODE_ENV=development

# 生成：node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
JWT_SECRET=替换为随机字符串
```

### 3. 初始化数据库

```bash
npm run db:init
```

该命令会创建数据库、表结构与基础数据。已有数据库升级时使用：

```bash
npm run db:migrate
```

`db:init` 与 `db:migrate` 都是幂等的：建表使用 `CREATE TABLE IF NOT EXISTS`，已执行的迁移记录在
`schema_migrations` 表中，重复执行不会破坏已有数据。

### 4. 启动开发环境

一条命令同时启动前后端（推荐）：

```bash
npm run dev:all
```

- 后端 API：`http://127.0.0.1:3001`，使用 `node --watch` 热重载
- 前端页面：`http://localhost:5173`，Vite 热更新，`/api` 自动代理到后端
- 任一进程退出或按下 `Ctrl + C` 时会同时停止另一个，不会残留端口占用

需要单独查看某一端日志时，也可以分两个终端启动：

```bash
# 终端 1：后端 API（:3001，热重载）
npm run dev:api

# 终端 2：前端 Vite（:5173）
npm run dev
```

访问 `http://localhost:5173`。首次启动且数据库中没有用户时，页面会弹出创建超级管理员面板，无需验证码。

> 修改 `API_PORT` 后需同步修改 `vite.config.js` 中 `/api` 的代理目标（默认 `http://127.0.0.1:3001`）以及 Nginx 反向代理。
> Vite 监听 `0.0.0.0:5173`，默认只允许 `.jieoo.cn`、`.xgoto.cn` 及其子域名；通过其他域名或局域网 IP 访问时，需在 `vite.config.js` 的 `server.allowedHosts` 中添加对应域名。

## 环境变量

配置优先级：系统环境变量（1Panel / PM2 / Docker 注入）> `.env` 文件 > 代码内置默认值。

| 变量                        | 默认值           | 说明                                   |
| ------------------------- | ------------- | ------------------------------------ |
| `DB_CLIENT`               | `mysql`       | 数据库类型：`mysql` / `postgres` / `sqlite`，也接受 `mariadb`、`pg`、`sqlite3` 等别名 |
| `DB_HOST`                 | `127.0.0.1`   | 数据库地址（MySQL / PostgreSQL）             |
| `DB_PORT`                 | `3306`        | 数据库端口，PostgreSQL 未填写时默认 `5432`       |
| `DB_USER`                 | `root`        | 数据库用户，PostgreSQL 默认 `postgres`；生产环境建议使用独立低权限用户 |
| `DB_PASSWORD`             | 空             | 数据库密码                                |
| `DB_NAME`                 | `nax_nav`     | 数据库名（SQLite 忽略）                       |
| `DB_FILE`                 | `data/nax.db` | SQLite 数据库文件路径                        |
| `DB_SSL`                  | `false`       | 远程数据库是否启用 TLS                        |
| `API_PORT`                | `3001`        | Express 监听端口                         |
| `BIND_HOST`               | `0.0.0.0`     | 监听地址；生产环境建议 `127.0.0.1`              |
| `NODE_ENV`                | `development` | 生产环境设为 `production`                  |
| `JWT_SECRET`              | 内置值           | JWT 签名密钥，生产环境必须修改                    |
| `TRUST_PROXY`             | 未设置           | 反向代理层数；Nginx/1Panel 同机部署填 `true`     |
| `CORS_ORIGINS`            | 空             | 跨域前端来源，逗号分隔；同域部署无需设置                 |
| `MAIL_PROVIDER`           | `smtp`        | `smtp` 或 `resend`                    |
| `SMTP_HOST` / `SMTP_PORT` | 空 / `587`     | SMTP 服务器与端口（465 SSL / 587 STARTTLS）  |
| `SMTP_SECURE`             | `false`       | `true` 对应 465（SSL），`false` 对应 587（STARTTLS） |
| `SMTP_USER` / `SMTP_PASS` | 空             | SMTP 账号与授权码                          |
| `SMTP_FROM`               | 空             | 发件人，例如 `"NAX <noreply@example.com>"` |
| `RESEND_API_KEY`          | 空             | Resend API Key                       |
| `RESEND_FROM`             | 空             | Resend 已验证域名下的发件人                    |
| `VITE_SITE_NAME`          | `极客全栈导航站`     | 构建时注入的站点名称                           |
| `VITE_SITE_TAGLINE`       | `开发者高效资源索引`   | 构建时注入的站点标语                           |
| `VITE_DEFAULT_THEME`      | `apple`       | 首次访问的默认主题                            |

`VITE_*` 变量只在 `npm run build` 时注入 HTML；运行时修改请使用管理后台「站点设置 → 品牌与外观」，数据库设置优先。

`CORS_ORIGINS` 支持逗号分隔多个完整来源，也支持 `*.xgoto.cn` 形式的通配符。前后端同域部署时浏览器视为同源，无需配置。

### 切换数据库

项目通过 `DB_CLIENT` 在启动时选择驱动，业务 SQL 已做方言适配，无需修改代码：

```bash
# MySQL（默认）
DB_CLIENT=mysql

# PostgreSQL
DB_CLIENT=postgres
DB_PORT=5432

# SQLite（无需安装数据库服务，Node.js >= 22.13）
DB_CLIENT=sqlite
DB_FILE=data/nax.db
```

切换后执行 `npm run db:init` 在新数据库中创建表结构。三种数据库的建表脚本分别位于
`server/schema/mysql.sql`、`server/schema/postgres.sql`、`server/schema/sqlite.sql`。

> 不同数据库之间不会自动迁移数据，切换后需重新导入导航数据（管理后台支持 JSON 导入/导出）。

### 数据库账号权限

`npm run db:init` 会先检查目标数据库是否存在，不存在才执行 `CREATE DATABASE`：

- **MySQL**：账号需具备建库权限；若已手动建库并授权，普通库权限即可
- **PostgreSQL**：`CREATE DATABASE` 需要 `CREATEDB` 角色属性（无法通过 `GRANT` 授予），二选一：
  1. 先用管理员建库：`CREATE DATABASE nax_nav OWNER nax_app;`
     —— 库已存在时脚本会跳过建库，账号无需 `CREATEDB`
  2. 或授予属性：`ALTER USER nax_app CREATEDB;`（初始化完成后可用 `NOCREATEDB` 收回）
- **SQLite**：无权限概念，只需对 `DB_FILE` 所在目录有写权限

生产环境不建议使用数据库超级用户运行应用，普通账号 + 库所有者权限即可。

## 生产部署

### 1. 构建前端

```bash
npm run build
```

产物位于 `dist/`。可以交给 Nginx 等 Web 服务器托管（见第 4 节），也可以将整个 `dist/` 放到项目根目录——
后端在 `NODE_ENV=production` 且检测到 `dist/` 时会直接托管前端（含哈希资源缓存与 SPA 回退），此时只需暴露一个 Node 端口。

### 2. 部署后端

上传以下内容到服务器（例如 `/opt/nax-backend`）：

```text
server/
dist/               # 可选，由后端直接托管前端时上传
package.json
package-lock.json
.env
```

安装生产依赖并启动：

```bash
cd /opt/nax-backend
npm ci --omit=dev
NODE_ENV=production npm start
```

`npm start` 等价于 `node server/index.js`（定义在 `package.json`）。1Panel、Docker 等把
`npm start` 作为默认启动命令的平台可直接使用，无需额外配置。

使用 PM2：

```bash
npm install -g pm2
pm2 start npm --name nax-api -- start
# 也可直接指定入口：pm2 start server/index.js --name nax-api --time
pm2 save
pm2 startup
```

### 3. 初始化或升级数据库

```bash
# 首次部署
npm run db:init

# 已有数据库升级
npm run db:migrate
```

> 容器部署时数据库主机名通常是 Docker 内网名称（如 `1Panel-postgresql-Tw0r`），宿主机无法解析，
> 需进入容器执行：
>
> ```bash
> docker exec -it <容器名> npm run db:init
> ```
>
> 建表脚本使用 `CREATE TABLE IF NOT EXISTS`，可重复执行，不会覆盖已有数据。

### 4. Nginx 反向代理

```nginx
server {
    listen 80;
    server_name nax.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;  # Nginx < 1.25.1 请删除此行，并改为 listen 443 ssl http2;
    server_name nax.example.com;

    root /www/wwwroot/nax.example.com;
    index index.html;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    # SPA 路由回退，避免刷新 /admin 出现 404
    location / {
        try_files $uri $uri/ /index.html;
    }

    # 带 hash 的静态资源长期缓存
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    # 后端 API
    location /api/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

部署后执行：

```bash
nginx -t && nginx -s reload
```

### 5. 1Panel 部署要点

- 网站：创建静态站点，根目录指向前端 `index.html` 所在目录，并配置 SPA 回退
- 运行环境：创建 Node.js 运行环境，项目目录为后端目录，启动命令 `npm start`（等价于
  `node server/index.js`），端口与 `API_PORT` 保持一致
- 初始化：首次部署后在运行环境「终端」执行 `npm run db:init`，否则接口会报「表不存在」
- 反向代理：`/api` 指向 `http://127.0.0.1:3001`
- `.env`：设置 `BIND_HOST=127.0.0.1`、`NODE_ENV=production`、`TRUST_PROXY=true`
- 修改 `.env` 后必须重启 Node 运行环境

## 首次使用

1. 访问站点，填写用户名、邮箱、密码创建超级管理员
2. 进入 `/admin` 管理后台
3. 在「导航编辑」中创建分类与链接，或导入 JSON 数据
4. 在「站点设置」中配置功能权限、品牌外观、邮件服务，并可导出全站备份
5. 在「AI 设置」中配置 DeepSeek 或自定义模型接口

## 权限说明

| 能力          | 超级管理员 | 普通管理员 | 注册用户 | 匿名访客 |
| ----------- | :---: | :---: | :--: | :--: |
| 浏览公开导航      |   是   |   是   |   是  |   是  |
| 搜索与点击统计     |   是   |   是   |   是  |   是  |
| 创建个人分类/链接   |   是   |   是   |   是  |   否  |
| 管理全站导航      |   是   |   是   |   否  |   否  |
| 审核链接/分类     |   是   |   是   |   否  |   否  |
| 查看点击详情与用户分析 |   是   |   是   |   否  |   否  |
| 管理用户与权限     |   是   |   否   |   否  |   否  |
| 修改站点设置      |   是   |   否   |   否  |   否  |
| 全站备份与恢复    |   是   |   否   |   否  |   否  |
| 配置 AI 与邮件   |   是   |   否   |   否  |   否  |

用户级开关：

- `can_customize`：是否允许创建个人分类与链接
- `can_use_ai`：AI 搜索建议权限，三态存储：`0` 禁止、`1` 允许、`2` 跟随全局；用户级设置优先于后台全局开关

## 可见范围

链接与分类使用同一套三档可见范围（数据库 `is_public` 字段：`0` 私有、`2` 登录可见、`1` 所有人可见）：

| 范围 | 匿名访客 | 登录用户 | 说明 |
| --- | :---: | :---: | --- |
| 仅自己 | 否 | 仅创建者 | 私有，自动通过审核 |
| 登录可见 | 否 | 是 | 任意登录账户可见，发布需审核 |
| 所有人可见 | 是 | 是 | 未登录也可查看，发布需审核 |

发布到「登录可见 / 所有人可见」会进入审核队列；链接发布时会自动把所属分类提升到不低于该链接的可见级别。匿名用户只能看到「所有人可见」且审核通过的内容。

## 主题

主题分为浅色与深色两组，用户可分别选择，并支持跟随系统。

| 模式 | 主题 ID         | 名称    |
| -- | ------------- | ----- |
| 浅色 | `apple`       | 苹果极简  |
| 浅色 | `sakura`      | 樱花物语  |
| 浅色 | `mint`        | 薄荷清风  |
| 浅色 | `glass-light` | 玻璃光韵  |
| 浅色 | `brutal`      | 新残酷主义 |
| 深色 | `midnight`    | 午夜蓝调  |
| 深色 | `obsidian`    | 暗黑钛金  |
| 深色 | `glass`       | 奢华玻璃  |
| 深色 | `cyberpunk`   | 赛博朋克  |
| 深色 | `forest`      | 翡翠森林  |

管理员可在「站点设置」中分别设置浅色默认主题与深色默认主题；用户手动选择后会记住自己的偏好。

管理后台使用与主题解耦的中性表面令牌（标签栏、表头、行悬停、进度条轨道），强调色、边框与阴影仍由各主题决定，10 套主题下均保持一致的层级与可读性。

## AI 配置

在 `/admin → AI 设置` 中配置：

| 字段       | 说明                                                       |
| -------- | -------------------------------------------------------- |
| 提供商      | `DeepSeek` 或 `自定义`                                       |
| Base URL | DeepSeek 默认 `https://api.deepseek.com`，自定义填写 OpenAI 兼容地址 |
| 模型       | DeepSeek：`deepseek-flash`（V4.1 Flash）/ `deepseek-v4-pro`（V4 Pro） |
| API Key  | 对应平台的密钥                                                  |

页面提供「测试连接」，会返回延迟、模型与错误原因。后端会校验目标地址，阻止内网、云元数据地址与重定向访问。

旧模型别名（如 `deepseek-chat`、`deepseek-v4-flash`）会自动映射到当前模型，无需手动修改配置。

## 邮件配置

在 `/admin → 站点设置 → 邮件服务` 中选择：

- SMTP：填写服务器、端口、账号、授权码与发件人；465 使用 SSL，587 使用 STARTTLS
- Resend：填写 API Key 与已验证域名下的发件人

开发环境下验证码会打印到后端控制台；生产环境需完成邮件配置，否则注册与找回密码无法发送验证码。

## API 概览

所有需要登录的接口通过 `Authorization: Bearer <token>` 认证。

| 前缀                     | 说明                               |
| ---------------------- | -------------------------------- |
| `/api/health`          | 健康检查                             |
| `/api/auth/*`          | 初始化状态、注册、登录、验证码、重置密码、当前用户、偏好、退出  |
| `/api/nav/*`           | 导航数据、分类与链接 CRUD、个人导航、导入导出、排序     |
| `/api/clicks/*`        | 点击上报、统计与排行、公开设置、最近点击（管理员）、举报    |
| `/api/admin/*`         | 用户、权限、概览分析（含环比与 7 天趋势）、点击明细、站点设置、邮件测试、AI 测试、审核 |
| `/api/admin/backup/*`  | 全站备份导出与恢复（仅超级管理员）             |
| `/api/ai/autocomplete` | AI 搜索建议（登录用户，限流 5 次/分钟）          |
| `/api/favicon/:domain` | 站点图标代理与缓存                        |

## 项目结构

```text
nax/
├── server/
│   ├── index.js              # Express 入口、安全中间件、静态资源
│   ├── env.js                # 环境变量加载与类型化配置
│   ├── db.js                 # 数据库抽象层（按 DB_CLIENT 选择驱动）
│   ├── db/                   # MySQL / PostgreSQL / SQLite 驱动适配
│   ├── mailer.js             # SMTP / Resend 邮件发送
│   ├── schema/               # 三种数据库的建表脚本
│   ├── init-db.js            # 初始化数据库
│   ├── migrate.js            # 增量迁移
│   ├── migrations/
│   ├── middleware/
│   │   └── auth.js           # JWT 认证与角色校验
│   ├── routes/
│   │   ├── auth.js
│   │   ├── nav-data.js
│   │   ├── clicks.js
│   │   ├── admin.js
│   │   ├── ai.js
│   │   ├── backup.js         # 全站备份与恢复
│   │   └── favicon.js
│   ├── services/
│   │   ├── ai.js             # AI 请求与 SSRF 防护
│   │   ├── geoip.js          # IP 地理位置解析
│   │   └── password.js       # PBKDF2 密码哈希
│   └── utils/
│       └── client-ip.js
├── scripts/
│   └── dev-all.mjs           # 一键启动前端与后端（npm run dev:all）
├── src/
│   ├── pages/
│   │   ├── HomePage.vue
│   │   ├── AdminDashboard.vue
│   │   └── LegalPage.vue
│   ├── components/
│   │   ├── NavGrid.vue
│   │   ├── NavCard.vue
│   │   ├── LeftSidebar.vue
│   │   ├── RightSidebar.vue
│   │   ├── SearchBox.vue
│   │   ├── ThemeSwitcher.vue
│   │   ├── GuestPrompt.vue    # 访客登录引导弹窗
│   │   ├── LoginForm.vue
│   │   ├── HoverTip.vue      # 主题化悬停提示浮层
│   │   └── admin/            # 管理后台各标签页
│   ├── composables/          # 认证、导航、主题、设置、搜索等共享状态
│   ├── router/
│   └── style.css
├── public/
├── index.html
├── vite.config.js
├── tailwind.config.js
├── postcss.config.js
├── package.json
├── .env.example
└── README.md
```

## 数据库表

| 表                    | 说明                       |
| -------------------- | ------------------------ |
| `users`              | 用户、角色、权限开关               |
| `categories`         | 分类，支持公开与个人分类（`is_public` 0/1/2 三档可见范围） |
| `nav_links`          | 导航链接、标签、排序、审核状态与三档可见范围          |
| `clicks`             | 点击记录、IP、国家/地区、User-Agent |
| `settings`           | 站点设置键值对                  |
| `verification_codes` | 邮箱验证码与重置验证码              |
| `schema_migrations`  | 数据迁移记录                   |

## 全站备份与恢复

入口：`/admin → 站点设置 → 全站备份与恢复`（仅超级管理员）。

- **导出**：生成 JSON 文件，包含用户（含密码哈希）、分类、链接、点击记录与站点设置；不包含验证码与迁移记录
- **恢复**：选择备份文件并输入「恢复」确认；在数据库事务中覆盖全站数据，任一步失败都会自动回滚
- 恢复会覆盖现有用户与配置，完成后可能需要重新登录
- 备份文件包含密码哈希与邮件 / AI 等敏感配置，请离线妥善保管，不要公开分享
- 恢复请求体上限 25MB，且请求会先完成超级管理员鉴权再解析大请求体

## 常用命令

| 命令                   | 说明                   |
| -------------------- | -------------------- |
| `npm start`          | 启动后端（生产模式入口，同 `node server/index.js`） |
| `npm run dev`        | 启动 Vite 开发服务器（:5173） |
| `npm run dev:api`    | 启动后端并热重载（:3001）      |
| `npm run dev:all`    | 一条命令同时启动后端与前端，退出时一并停止 |
| `npm run build`      | 构建前端到 `dist/`        |
| `npm run preview`    | 预览生产构建（:4173，需先执行 `npm run build`） |
| `npm run db:init`    | 初始化数据库               |
| `npm run db:migrate` | 执行增量迁移               |

## 安全说明

- 生产环境必须修改 `JWT_SECRET`，并使用独立数据库用户与强密码
- `.env` 不要提交到 Git；仓库仅保留 `.env.example`
- Nginx 必须配置 HTTPS，并建议开启 HSTS
- 修改类请求会校验 `Origin`；同源请求放行，跨域请求需配置 `CORS_ORIGINS`
- 登录、注册、密码重置、点击、举报与 AI 接口均有频率限制
- 密码使用 PBKDF2-SHA512 异步哈希，避免阻塞事件循环
- AI 接口会阻止内网地址、云元数据地址与重定向
- 全站备份仅超级管理员可导出/恢复；文件包含密码哈希与敏感配置，请离线保管
- 角色变更在数据接口即时生效（每次请求按数据库实时角色判定），无需等待 token 过期
- 定期执行 `npm audit` 并更新依赖

## 常见问题

### 刷新 `/admin` 出现 404

Nginx 缺少 SPA 回退，添加：

```nginx
location / {
    try_files $uri $uri/ /index.html;
}
```

### 提交表单提示「请求来源不被允许」

后端 CSRF 校验未放行当前来源：

1. 确认 Nginx 的 `/api` 指向实际运行的后端端口
2. 在对应后端的 `.env` 中设置 `CORS_ORIGINS=https://你的域名`
3. 重启后端进程

同域部署且使用最新代码时，同源请求会自动放行。

### 统计中 IP 全部是 127.0.0.1

反向代理下需要设置：

```env
TRUST_PROXY=true
```

并确保 Nginx 传递 `X-Forwarded-For` 与 `X-Real-IP`。

### 邮件发送失败

- QQ/163/Gmail 使用的是授权码，不是邮箱登录密码
- 465 端口设置 `SMTP_SECURE=true`，587 端口设置 `false`
- Resend 发件人必须使用已验证域名
- 生产环境需配置邮件服务，开发环境验证码只打印在控制台

### 接口报「表不存在」（`relation "users" does not exist` / `42P01`）

数据库已连接成功但尚未建表，执行一次初始化：

```bash
npm run db:init
```

容器部署需进入容器执行（数据库主机名通常是 Docker 内网地址，宿主机无法解析）：

```bash
docker exec -it <容器名> npm run db:init
```

脚本是幂等的，可重复执行，不会覆盖已有数据。

### 容器反复重启，日志提示 `Missing script: "start"`

镜像中的 `package.json` 是旧版本，没有 `start` 脚本。拉取最新代码重新构建镜像即可；
临时绕过方式是把启动命令改为 `node server/index.js`。

## License

本项目基于 [Apache License 2.0](LICENSE) 开源，Copyright 2026 Xiao-xiaocn。

你可以自由使用、修改和分发本项目（包括商业用途），但需保留许可证与版权声明、
在修改过的文件中标注变更，并附带 [LICENSE](LICENSE) 副本。Apache 2.0 同时包含
明确的专利授权条款，详情见许可证原文。
