# 1Panel + OpenResty 可视化部署 NAX 完整教程

> 全程使用 1Panel 面板的 **可视化界面** 操作，无需手动编辑 Nginx 配置文件。

---

## 准备工作

| 项目 | 说明 |
|------|------|
| 服务器 | Linux 已安装 1Panel + OpenResty |
| 域名 | 已解析到服务器 IP |
| Node.js | ≥18 |
| 本地操作 | `npm run build` 构建前端 |

---

## 第一步：本地构建

```bash
npm install
npm run build
```

打包（不含 `node_modules`）：

```bash
tar -czf nax-deploy.tar.gz dist/ server/ package.json .env
# Windows：右键压缩 dist/ server/ package.json .env 为 zip
```

---

## 第二步：上传项目到服务器

```
1Panel → 主机 → 文件
```

1. 进入 `/opt/nax/`（新建文件夹）
2. 点击 **上传** → 选择压缩包
3. 右键 **解压**

---

## 第三步：安装依赖

```
1Panel → 主机 → 终端
```

```bash
cd /opt/nax
npm install --production
```

---

## 第四步：创建数据库（可视化）

```
1Panel → 数据库 → MySQL → 创建数据库
```

| 字段 | 值 |
|------|-----|
| 数据库名 | `nax_nav` |
| 用户名 | `nax_user` |
| 密码 | 设置一个强密码 |
| 访问权限 | `本地服务器` |

点击 **确认**。

然后切回终端执行初始化：

```bash
cd /opt/nax
mysql -u nax_user -p nax_nav < server/schema.sql

# 依次执行迁移
node server/migrate-v2.js
node server/migrate-v3.js
node server/migrate-v4.js
node server/migrate-v5.js
node server/migrate-v6.js
node server/migrate-v7.js
node server/migrate-v8.js
```

---

## 第五步：配置环境变量

> **配置优先级**：系统环境变量（1Panel 运行时注入） > `.env` 文件 > 默认值
>
> 所有配置集中在 `server/env.js` 统一管理，无需修改代码。

### 方式一：通过 1Panel 运行时设置（推荐）

```
1Panel → 运行环境 → Node.js → nax-api → 环境变量
```

直接添加键值对：

| 变量名 | 示例值 |
|--------|--------|
| `DB_HOST` | `127.0.0.1` |
| `DB_PORT` | `3306` |
| `DB_USER` | `nax_user` |
| `DB_PASSWORD` | `你的数据库密码` |
| `DB_NAME` | `nax_nav` |
| `JWT_SECRET` | `随机字符串` |

> 💡 1Panel 注入的环境变量优先级最高，无需 `.env` 文件。

### 方式二：使用 .env 文件（兼容传统部署）

1Panel → 主机 → 文件，编辑 `/opt/nax/.env`：

```env
# ── 数据库 ──
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=nax_user
DB_PASSWORD=你的数据库密码
DB_NAME=nax_nav

# ── 服务器 ──
API_PORT=3001
JWT_SECRET=生成一个随机字符串
TRUST_PROXY=true

# ── 邮件（可选）──
SMTP_HOST=smtp.example.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your@email.com
SMTP_PASS=你的邮箱密码
SMTP_FROM="NAX <your@email.com>"
NODE_ENV=production
```

---

## 第六步：⚠️ 修改 CORS 配置

通过 1Panel 文件管理器编辑 `/opt/nax/server/index.js`，加上你的域名：

```javascript
app.use(cors({
  origin: [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'https://你的域名.com',     // ← 新增
  ],
  credentials: true,
}))
```

---

## 第七步：启动后端 Node 服务

### 方式一：1Panel 运行时（可视化）

```
1Panel → 运行环境 → Node.js → 添加项目
```

| 字段 | 值 |
|------|-----|
| 名称 | `nax-api` |
| 项目目录 | `/opt/nax` |
| 启动命令 | `node server/index.js` |
| 进程守护 | ✅ 开启 |

点击 **确认**，服务即启动。

### 方式二：终端 PM2

```bash
cd /opt/nax
npm install -g pm2
pm2 start server/index.js --name nax-api
pm2 save
pm2 startup
```

验证：

```bash
curl http://127.0.0.1:3001/api/health
# → {"status":"ok","timestamp":"..."}
```

---

## 第八步：创建网站（纯可视化操作）

### 8.1 创建站点

```
1Panel → 网站 → 创建网站
```

| 字段 | 操作 |
|------|------|
| 网站类型 | 选择 **静态网站** |
| 主域名 | 填写你的域名 |
| 网站目录 | 点击选择 `/opt/nax/dist` |

点击 **确认**。

### 8.2 配置 SPA 路由回退

网站创建后，点击右侧 **配置** 按钮：

```
配置 → 伪静态
```

在伪静态规则中填入：

```nginx
location / {
    try_files $uri $uri/ /index.html;
}
```

点击 **保存**。

> 💡 这个配置确保用户刷新页面或直接访问子路由时不会 404。

### 8.3 配置 API 反向代理

```
配置 → 反向代理
```

点击 **添加反向代理**：

| 字段 | 值 |
|------|-----|
| 代理名称 | `nax-api` |
| 代理地址 | `http://127.0.0.1:3001` |
| 目标路径 | `/api/` |
| 发送域名 | `$host` |

点击 **确认**。

> 💡 所有 `/api/*` 请求会自动转发到后端 Node 服务。

### 8.4 配置 Gzip 和缓存（可选优化）

```
配置 → 配置文件
```

在 `server` 块内添加：

```nginx
server {
    # ... 已有配置 ...

    # Gzip 压缩
    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;

    # 静态资源缓存
    location ~* \.(js|css|png|jpg|svg|woff2)$ {
        expires 30d;
        add_header Cache-Control "public, immutable";
    }
}
```

保存即可自动重载。

---

## 第九步：SSL 证书（一键申请）

```
1Panel → 网站 → 你的网站 → HTTPS
```

1. 选择 **自动申请 Let's Encrypt 证书**
2. 确保域名已解析到服务器 IP
3. 点击 **申请证书**

等待十几秒，HTTPS 即可生效。

---

## 第十步：播种初始数据

### 注册管理员（第一个用户自动成为管理员）

```bash
# 发送验证码
curl -X POST https://你的域名.com/api/auth/send-code \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com"}'

# 注册
curl -X POST https://你的域名.com/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"你的密码","email":"admin@example.com","code":"验证码"}'
```

> 无 SMTP 时，临时注释 `server/routes/auth.js` 中注册接口的验证码校验逻辑。

### 导入默认导航数据

```bash
# 登录获取 token
curl -X POST https://你的域名.com/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"你的密码"}'

# 导入种子数据
curl -X POST https://你的域名.com/api/nav/seed \
  -H "Authorization: Bearer 返回的token"
```

---

## 可视化配置一览

```
1Panel 操作                             对应 Nginx 配置
─────────────────────────────────────────────────────
创建网站（静态网站）                   → root /opt/nax/dist;
配置 → 伪静态                          → try_files $uri /index.html;
配置 → 反向代理 → 添加                 → proxy_pass http://127.0.0.1:3001;
配置 → 配置文件（可选优化）             → gzip + 缓存策略
HTTPS → 自动申请证书                    → listen 443 ssl;
```

全程无需手写 Nginx 配置文件，1Panel 自动生成并重载。

---

## 最终架构

```
浏览器
  │  https://你的域名.com
  ▼
1Panel OpenResty :80/:443
  │
  ├── /          →  /opt/nax/dist/  (静态网站)
  │                 try_files $uri /index.html
  │
  └── /api/*     →  http://127.0.0.1:3001  (反向代理)
                       │
                       ▼
              Node.js Runtime / PM2
                  server/index.js
                       │
                       ▼
                   MySQL (nax_nav)
```

---

## 后续更新

```bash
# 本地构建
npm run build

# 上传新的 dist/ 覆盖 /opt/nax/dist/
# 后端有改动也上传 server/ 并重启 Node 服务

# 1Panel 运行时 → 重启
# PM2 → pm2 restart nax-api
```

---

## 常见问题

| 问题 | 解决 |
|------|------|
| 页面空白/404 | 检查 伪静态规则是否保存 |
| API CORS 报错 | 检查 `server/index.js` CORS origin |
| 反代 502 | 确认 Node 服务运行中；反代地址是否 `http://127.0.0.1:3001` |
| 数据库连不上 | 检查 `.env` DB_HOST、防火墙 3306 |
| HTTPS 申请失败 | 确认域名已解析、80 端口可访问 |
| 验证码收不到 | 检查 SMTP，或开发阶段注释验证码校验 |
