#!/usr/bin/env bash
# NAX Cloudflare Pages 一键部署脚本
# 用法: ./cloudflare/deploy.sh [production|preview]

set -euo pipefail

MODE="${1:-preview}"

echo "🚀 NAX Cloudflare Pages 部署"
echo "=============================="
echo ""

# 检查依赖
if ! command -v npm &> /dev/null; then
    echo "❌ 需要安装 Node.js (≥18)"
    exit 1
fi

if ! command -v npx &> /dev/null; then
    echo "❌ 需要安装 npx"
    exit 1
fi

# 构建前端
echo "📦 构建前端..."
npm run build

# 检查构建产物
if [ ! -d "dist" ]; then
    echo "❌ 构建失败：dist/ 目录不存在"
    exit 1
fi

# 检查 Wrangler
if ! npx wrangler --version &> /dev/null; then
    echo "📥 安装 Wrangler..."
    npm install -g wrangler
fi

# 部署
if [ "$MODE" = "production" ]; then
    echo "🔥 部署到生产环境..."
    npx wrangler pages deploy dist --project-name=nax-nav --branch=main
else
    echo "🔍 部署到预览环境..."
    npx wrangler pages deploy dist --project-name=nax-nav
fi

echo ""
echo "✅ 部署完成！"
echo ""

# 提示
echo "📌 后续步骤："
echo "1. 在 Cloudflare Dashboard 设置 API_ORIGIN 环境变量"
echo "2. 更新后端 .env 的 CORS_ORIGINS，添加 Cloudflare Pages 域名"
echo "3. （可选）配置自定义域名"
