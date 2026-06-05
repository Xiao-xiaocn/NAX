# ⚡ NAX — 极客全栈导航站

> 开发者友好型导航主页，支持点击追踪、多用户协作、玻璃拟态主题切换。

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)
[![Vue](https://img.shields.io/badge/vue-3.5-green.svg)](https://vuejs.org)
[![MySQL](https://img.shields.io/badge/mysql-%3E%3D8.0-orange.svg)](https://www.mysql.com)

---

## ✨ 功能特性

- 🧭 **导航管理** — 分类 + 链接的二级结构，支持拖拽排序、JSON 导入导出
- 👥 **多用户系统** — 注册/登录/密码重置，超级管理员 ↔ 普通管理员 ↔ 普通用户三级权限
- 📊 **点击追踪** — 记录链接点击次数、IP、国家、User-Agent，按日统计时间线
- 🏆 **排行榜** — Top 8 热门链接组件，`public` / `admin` / `off` 三种可见性
- 🎨 **四套主题** — 苹果极简 / 暗黑钛金 / 奢华玻璃 / 新残酷主义，CSS 变量驱动
- 🔍 **聚合搜索** — 多搜索引擎切换（Google / Bing / 百度 / DuckDuckGo 等）
- 🖼️ **Favicon 代理** — 多源回退（Google API / Favicon.im / 直接解析），24h 缓存
- 🔐 **首次免验证** — 无用户时直接注册超级管理员，无需邮箱验证码
- ⚙️ **站点设置** — 动态品牌名称、标语、图标，注册开关，自定义开关，排行榜可见性
- 📝 **法律页面** — 内置服务协议 + 隐私政策页面

---

## 🏗️ 技术栈

| 层 | 技术 |
|---|------|
| 前端 | Vue 3 (Composition API) + Vite + Tailwind CSS + Vue Router |
| 后端 | Express.js (ES Modules) |
| 数据库 | MySQL 8+ (mysql2/promise) |
| 认证 | 自签名 JWT (HMAC-SHA256, 7天有效期) |
| 密码 | PBKDF2-SHA512 (10万次迭代 + 随机盐) |
| 邮件 | Nodemailer (SMTP / 开发模式控制台输出) |
| 图标 | Lucide Vue |

---

## 📋 环境要求

- **Node.js** ≥ 18
- **MySQL** ≥ 8.0
- **npm** ≥ 9

---

## 🚀 本地部署

### 1. 克隆项目

```bash
git clone <your-repo-url>
cd nax
```

### 2. 配置环境变量

在项目根目录创建 `.env` 文件：

```env
# ── 数据库 ───────────────────────
DB_HOST=127.0.0.1        # MySQL 地址 (Windows WSL2 用户可填 ::1)
DB_PORT=3306
DB_USER=root
DB_PASSWORD=你的数据库密码
DB_NAME=nax_nav

# ── 服务器 ───────────────────────
API_PORT=3001

# ── JWT 密钥 (生产环境请修改) ────
# JWT_SECRET=你的随机密钥

# ── 反向代理 (nginx/frp 环境) ────
# TRUST_PROXY=0    # 设为 0 禁用代理信任

# ── 邮件 (可选，开发环境自动忽略) ──
# SMTP_HOST=smtp.qq.com
# SMTP_PORT=587
# SMTP_SECURE=false
# SMTP_USER=your@email.com
# SMTP_PASS=授权码
# SMTP_FROM=your@email.com
# NODE_ENV=production    # 设为 production 才会真正发送邮件
```

### 3. 初始化数据库

```bash
# 创建数据库表结构
npm run db:init

# 按顺序运行增量迁移
node server/migrate-v2.js   # 用户所有权/权限
node server/migrate-v3.js   # 点击追踪 + 设置表
node server/migrate-v4.js   # 超级管理员角色
node server/migrate-v5.js   # 用户自定义 + 权限例外
```

### 4. 安装依赖

```bash
npm install
```

### 5. 启动开发服务器

需要**两个终端**：

```bash
# 终端 1：启动 API 服务器 (:3001)
npm run dev:api

# 终端 2：启动 Vite 前端 (:5173)
npm run dev
```

打开浏览器访问 `http://localhost:5173`

> **首次启动**：系统检测到无用户时，会自动弹出"创建管理员账户"面板，无需邮箱验证码直接注册超级管理员。

---

## 📦 生产部署

### 构建前端

```bash
npm run build
```

构建产物输出到 `dist/` 目录。

### 部署架构建议

```
                 ┌─────────┐
                 │  Nginx  │ ← 反向代理 + 静态文件
                 └────┬────┘
          ┌──────────┼──────────┐
     /api/*     /       /assets/*
          │          │          │
    ┌─────┴─────┐   │    ┌─────┴─────┐
    │ Express   │   │    │  静态文件  │
    │ :3001     │   │    │  dist/    │
    └─────┬─────┘   │    └───────────┘
          │          │
    ┌─────┴─────┐   │
    │   MySQL   │   │
    │   :3306   │   │
    └───────────┘   │
```

### Nginx 配置示例

```nginx
server {
    listen 80;
    server_name your-domain.com;

    # 静态文件
    root /path/to/nax/dist;
    index index.html;

    # SPA 路由
    location / {
        try_files $uri $uri/ /index.html;
    }

    # API 反向代理
    location /api/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### 使用 PM2 管理进程

```bash
# 安装 PM2
npm install -g pm2

# 启动 API 服务器
pm2 start server/index.js --name nax-api

# 保存进程列表
pm2 save

# 开机自启
pm2 startup
```

### FRP 内网穿透

Vite 已配置 `allowedHosts: ['frp.xgoto.cn']`，如需更换域名请修改 `vite.config.js`。

---

## 📖 使用教程

### 首次设置

1. 部署完成后访问网站，系统自动弹出初始化面板
2. 填写用户名、邮箱、密码（无需验证码）
3. 点击"创建超级管理员账户"
4. 自动登录，进入管理后台导入种子数据

### 导入初始导航数据

```bash
# 先登录获取 token
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"identifier":"你的用户名","password":"你的密码"}'

# 复制返回的 token，种子化数据
curl -X POST http://localhost:3001/api/nav/seed \
  -H "Authorization: Bearer <你的token>"
```

### 管理后台

访问 `/admin` 进入管理后台（仅管理员可见）：

- **导航编辑** — 创建/编辑/删除分类和链接，JSON 导入导出
- **点击详情** — 点击链接旁的点击数查看每日统计 + 近期记录
- **用户管理** — 查看/编辑用户权限（超级管理员专属）
- **站点设置** — 修改站点名称、主题、注册开关、排行榜可见性

### 用户权限体系

| 权限 | 超级管理员 | 普通管理员 | 注册用户 | 匿名访客 |
|------|:---:|:---:|:---:|:---:|
| 浏览公开链接 | ✅ | ✅ | ✅ | ✅ |
| 注册账户 | ✅ | ✅ | ✅ | ❌ |
| 创建个人链接 | ✅ | ✅ | ✅ | ❌ |
| 管理所有导航 | ✅ | ✅ | ❌ | ❌ |
| 管理用户权限 | ✅ | ❌ | ❌ | ❌ |
| 修改站点设置 | ✅ | ❌ | ❌ | ❌ |

### 主题切换

点击左下角侧边栏或右侧设置面板切换主题：

| 主题 ID | 名称 | 风格 |
|---------|------|------|
| `apple` | 苹果极简 | 明亮干净，灰色调 |
| `obsidian` | 暗黑钛金 | 深邃暗色，金属质感 |
| `glass` | 奢华玻璃 | 毛玻璃半透明 + 动态光斑 |
| `brutal` | 新残酷主义 | 高对比度粗野风格 |

### 点击统计 API

```bash
# 记录一次点击
curl -X POST http://localhost:3001/api/clicks \
  -H "Content-Type: application/json" \
  -d '{"link_id":"deepseek"}'

# 查看排行榜
curl http://localhost:3001/api/clicks/stats

# 查看最近点击
curl http://localhost:3001/api/clicks/recent
```

---

## 🗄️ 数据库结构

| 表名 | 说明 | 关键字段 |
|------|------|---------|
| `users` | 用户表 | `is_admin`, `is_super_admin`, `max_links`, `can_customize` |
| `categories` | 分类表 | 字符串 ID 主键，`user_id` 外键，`is_public` |
| `nav_links` | 导航链接 | 字符串 ID 主键，`tags` JSON 字段，`category_id` 外键 |
| `clicks` | 点击记录 | `link_id`, `user_id`, `ip_address`, `country`, `user_agent` |
| `verification_codes` | 验证码 | `email`, `code`, `type`, `expires_at`, `used` |
| `settings` | 站点设置 | `setting_key` / `setting_value` 键值对 |

---

## 🔧 开发命令速查

```bash
npm run dev          # Vite 开发服务器 (:5173)
npm run dev:api      # Express API 服务器 (:3001, 热重载)
npm run build        # 生产构建 → dist/
npm run preview      # 预览生产构建 (:4173)
npm run db:init      # 初始化数据库
```

---

## 📁 项目结构

```
nax/
├── server/
│   ├── index.js            # Express 入口
│   ├── db.js               # MySQL 连接池
│   ├── mailer.js           # 邮件服务
│   ├── schema.sql          # 数据库建表语句
│   ├── migrate-v2.js       # 迁移脚本 v2–v5
│   ├── middleware/
│   │   └── auth.js         # JWT 认证中间件 (4种)
│   └── routes/
│       ├── auth.js         # /api/auth/*
│       ├── nav-data.js     # /api/nav/*
│       ├── clicks.js       # /api/clicks/*
│       ├── admin.js        # /api/admin/*
│       └── favicon.js      # /api/favicon/*
├── src/
│   ├── App.vue             # 根组件 (初始化编排)
│   ├── router/index.js     # Vue Router 配置
│   ├── data/navLinks.js    # 静态回退 + 种子数据
│   ├── composables/        # 共享状态 (无 Pinia)
│   │   ├── useAuth.js      #   认证/用户
│   │   ├── useNavData.js   #   导航数据 CRUD
│   │   ├── useClicks.js    #   点击统计
│   │   ├── useTheme.js     #   主题切换
│   │   ├── useSearch.js    #   搜索聚合
│   │   ├── useSiteSettings.js  #   站点设置
│   │   ├── useSidebar.js   #   侧边栏状态
│   │   ├── useEditMode.js  #   编辑模式
│   │   └── useSortable.js  #   拖拽排序
│   ├── components/         # Vue 组件
│   │   ├── StatusBar.vue   #   顶栏 (时间/搜索/登录)
│   │   ├── NavGrid.vue     #   导航卡片网格
│   │   ├── NavCard.vue     #   单个导航卡片
│   │   ├── SearchBox.vue   #   搜索框
│   │   ├── ClickRanking.vue #  排行榜
│   │   ├── LeftSidebar.vue #   左栏 (分类/主题)
│   │   ├── RightSidebar.vue #  右栏 (设置面板)
│   │   ├── LoginForm.vue   #   登录/注册弹窗
│   │   ├── ThemeSwitcher.vue # 主题切换
│   │   ├── LegalContent.vue #  法律条款内容
│   │   └── admin/          #   管理后台组件
│   └── pages/
│       ├── HomePage.vue
│       ├── AdminDashboard.vue  # 懒加载
│       └── LegalPage.vue       # 懒加载
├── vite.config.js
├── package.json
├── .env                    # 环境变量 (需自行创建)
├── CLAUDE.md               # Claude Code 指引
└── README.md
```

---

## 📄 许可证

MIT License — 详见 [LICENSE](LICENSE) 文件
