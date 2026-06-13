#!/usr/bin/env bash
# NAX Cloudflare Workers + D1 + Pages 一键部署脚本
# 用法: ./cloudflare/deploy.sh [worker|pages|all] [production|preview]
#
# 首次部署前需要：
#   1. npx wrangler d1 create nax-db
#   2. 将输出的 database_id 填入 cloudflare/wrangler.toml
#   3. npx wrangler d1 execute nax-db --file=cloudflare/migrations/0001_initial.sql

set -euo pipefail

TARGET="${1:-all}"
MODE="${2:-preview}"
ENV_FLAG=""
if [ "$MODE" = "production" ]; then
    ENV_FLAG="--env production"
fi

echo "🚀 NAX Cloudflare 全栈部署"
echo "=============================="
echo "目标: $TARGET | 环境: $MODE"
echo ""

# 检查依赖
check_deps() {
    if ! command -v node &> /dev/null; then
        echo "❌ 需要安装 Node.js (≥18)"
        exit 1
    fi
    if ! command -v npx &> /dev/null; then
        echo "❌ 需要安装 npx"
        exit 1
    fi
    if ! npx wrangler --version &> /dev/null 2>&1; then
        echo "📥 安装 Wrangler CLI..."
        npm install -g wrangler
    fi
}

# 构建前端
build_frontend() {
    echo "📦 构建 Vue 3 前端..."
    npm run build
    if [ ! -d "dist" ]; then
        echo "❌ 构建失败：dist/ 目录不存在"
        exit 1
    fi
    echo "✅ 前端构建完成"
}

# 部署 Worker + D1
deploy_worker() {
    echo "⚡ 部署 Cloudflare Worker (含 D1 绑定)..."
    npx wrangler deploy --config cloudflare/wrangler.toml $ENV_FLAG
    echo "✅ Worker 部署完成"
}

# 部署 Pages
deploy_pages() {
    echo "🌐 部署前端到 Cloudflare Pages..."
    if [ "$MODE" = "production" ]; then
        npx wrangler pages deploy dist --project-name=nax-nav --branch=main
    else
        npx wrangler pages deploy dist --project-name=nax-nav
    fi
    echo "✅ Pages 部署完成"
}

# 执行
check_deps

case "$TARGET" in
    worker)
        deploy_worker
        ;;
    pages)
        build_frontend
        deploy_pages
        ;;
    all)
        build_frontend
        deploy_worker
        deploy_pages
        ;;
    *)
        echo "❌ 未知目标: $TARGET"
        echo "用法: ./cloudflare/deploy.sh [worker|pages|all] [production|preview]"
        exit 1
        ;;
esac

echo ""
echo "=============================="
echo "✅ 部署完成！"
echo ""

# 首次部署提示
echo "📌 首次部署检查清单："
echo "  ☐ 创建 D1 数据库：npx wrangler d1 create nax-db"
echo "  ☐ 执行迁移：      npx wrangler d1 execute nax-db --file=cloudflare/migrations/0001_initial.sql"
echo "  ☐ 设置 JWT_SECRET：Cloudflare Dashboard → Workers & Pages → Settings → Variables"
echo "  ☐ 配置 SMTP：      站点设置页面或环境变量中配置邮件服务"
echo "  ☐ 初始化种子数据： curl -X POST <your-worker>/api/nav/seed -H 'Authorization: Bearer <token>'"
echo "  ☐ 配置 Worker 路由： Dashboard → 域名 → Workers 路由 → <domain>/api/* → nax-nav"
