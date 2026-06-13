# NAX Cloudflare Pages 部署指南

将 NAX 导航站的前端部署到 Cloudflare Pages，后端（Express + MySQL）保留在原服务器。

## 架构

```
用户浏览器
    │
    ├── /, /admin/* 等页面路由
    │   └── Cloudflare Pages (静态资源 + SPA)
    │
    └── /api/*
        └── Cloudflare Pages Function (代理)
            └── 后端服务器 (Express :3001)
```

- **前端**：Vue 3 SPA 部署在 Cloudflare Pages（全球 CDN）
- **API 代理**：Cloudflare Pages Function 将 `/api/*` 请求转发到后端服务器
- **后端**：Express + MySQL 保留在原服务器，无需改动

## 前置条件

1. Cloudflare 账号
2. 后端服务器已运行并可公网访问
3. （可选）自定义域名，托管在 Cloudflare DNS

## 部署步骤

### 1. 配置环境变量

在 Cloudflare Pages 项目设置中添加：

| 变量名 | 说明 | 示例 |
|--------|------|------|
| `API_ORIGIN` | 后端 API 服务器地址 | `https://api.yourdomain.com` 或 `http://123.45.67.89:3001` |

### 2. 构建配置

| 设置项 | 值 |
|--------|-----|
| 构建命令 | `npm run build` |
| 构建输出目录 | `dist` |
| Node.js 版本 | 18+ |

### 3. 部署方式

#### 方式 A：Git 集成（推荐）

1. 在 Cloudflare Dashboard → Workers & Pages → 创建 → Pages
2. 连接 GitHub/GitLab 仓库
3. 配置构建设置（见上表）
4. 部署

#### 方式 B：Wrangler CLI 直接上传

```bash
# 安装 Wrangler
npm install -g wrangler

# 登录
wrangler login

# 构建 + 部署
npm run build
npx wrangler pages deploy dist --project-name=nax-nav
```

### 4. 配置后端 CORS

在后端 `.env` 的 `CORS_ORIGINS` 中添加 Cloudflare Pages 域名：

```env
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,https://nax-nav.pages.dev
```

如果使用自定义域名，添加对应的域名（支持 `*.yourdomain.com` 通配符）。

### 5. 自定义域名（可选）

1. 在 Cloudflare Pages 项目 → 自定义域 → 添加域名
2. Cloudflare 自动配置 DNS（需域名在 Cloudflare DNS 管理下）
3. 更新后端 `CORS_ORIGINS` 添加新域名

## 文件说明

```
cloudflare/                  # Cloudflare 部署相关文件（与主项目隔离）
├── README.md               # 本文件
├── deploy.sh               # 一键部署脚本
└── wrangler.toml           # Cloudflare Pages 配置参考

functions/                   # Cloudflare Pages Functions（API 代理）
└── api/
    └── [[path]].js         # 代理 /api/* → 后端

public/                      # 静态资源（Vite 构建时复制到 dist/）
├── _redirects              # SPA 路由重定向规则
└── _headers                # 安全响应头

wrangler.toml               # Cloudflare Wrangler 配置（项目根目录）
```

## 注意事项

- 后端服务器必须能从公网访问（API 代理需要）
- 如果后端 IP 变更，只需更新 Cloudflare Pages 的 `API_ORIGIN` 环境变量
- Pages Functions 有请求超时限制（免费版 10s，付费版 30s）
- 首次部署后 SSL 证书自动配置（Cloudflare 托管）
