#!/usr/bin/env bash
# ╔══════════════════════════════════════════════════════════════════╗
# ║  ⚡ NAX 极客全栈导航站 — 后端一键部署脚本（Linux）               ║
# ╚══════════════════════════════════════════════════════════════════╝
#  使用方式:
#    chmod +x deploy.sh
#    ./deploy.sh                  # 交互式部署
#    ./deploy.sh --non-interactive  # 通过环境变量一键部署（见下方）
#
#  环境变量（非交互模式）:
#    DB_ROOT_PASSWORD  MySQL root 密码
#    DB_HOST           MySQL 地址（默认 127.0.0.1）
#    DB_PORT           MySQL 端口（默认 3306）
#    DB_NAME           数据库名（默认 nax_nav）
#    DB_USER           应用数据库用户名（默认 nax_app）
#    DB_PASSWORD       应用数据库密码（默认自动生成）
#    API_PORT          API 端口（默认 3001）
#    JWT_SECRET        JWT 密钥（默认自动生成）
#    SKIP_DB_SETUP     跳过建库建用户（设为 1 表示库和用户已存在）
#    SKIP_NPM_INSTALL  跳过 npm install + npm run build（设为 1）
#    SKIP_BUILD        仅跳过 npm run build（设为 1，需要已安装 devDeps）
set -euo pipefail

# ── 颜色 ──────────────────────────────────────────────────────────
readonly RED='\033[0;31m'
readonly GREEN='\033[0;32m'
readonly YELLOW='\033[1;33m'
readonly CYAN='\033[0;36m'
readonly BOLD='\033[1m'
readonly NC='\033[0m'

# ── 全局变量 ──────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$SCRIPT_DIR"
NON_INTERACTIVE=false

# ── 从 .env 文件加载配置（必须在设默认值之前！）─────────────────────

load_dotenv() {
  local env_path="$1"
  if [ ! -f "$env_path" ]; then return; fi

  while IFS='=' read -r key value; do
    key=$(echo "$key" | xargs)
    value=$(echo "$value" | xargs | sed "s/^['\"]//;s/['\"]$//")
    case "$key" in
      ''|''\#*|DB_ROOT_PASSWORD|SKIP_DB_SETUP|SKIP_NPM_INSTALL|SKIP_BUILD|VITE_*|TRUST_PROXY|NODE_ENV|SMTP_*) continue ;;
    esac
    # 仅当变量尚未通过系统环境变量设置时才从 .env 加载
    if [ -z "${!key:-}" ] && [ -n "$key" ] && [ -n "$value" ]; then
      printf -v "$key" '%s' "$value"
    fi
  done < <(grep -E '^[A-Z_]+\s*=' "$env_path" 2>/dev/null || true)
}

# .env 优先于脚本默认值（但低于系统环境变量），提前加载
load_dotenv "${PROJECT_ROOT}/.env"

# 配置默认值（仅对未设置的变量生效，优先级：系统环境 > .env > 默认值）
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_NAME="${DB_NAME:-nax_nav}"
DB_USER="${DB_USER:-nax_app}"
DB_PASSWORD="${DB_PASSWORD:-}"
DB_ROOT_PASSWORD="${DB_ROOT_PASSWORD:-}"
API_PORT="${API_PORT:-3001}"
JWT_SECRET="${JWT_SECRET:-}"
SKIP_DB_SETUP="${SKIP_DB_SETUP:-0}"
SKIP_NPM_INSTALL="${SKIP_NPM_INSTALL:-0}"
SKIP_BUILD="${SKIP_BUILD:-0}"

# ── 工具函数 ──────────────────────────────────────────────────────

say()  { echo -e "${GREEN}[✓]${NC} $*"; }
warn() { echo -e "${YELLOW}[!]${NC} $*"; }
err()  { echo -e "${RED}[✗]${NC} $*"; }
info() { echo -e "${CYAN}[·]${NC} $*"; }
header() {
  echo ""
  echo -e "${BOLD}${CYAN}──  $*  ──${NC}"
  echo ""
}

die() {
  err "$*"
  exit 1
}

confirm() {
  local prompt="$1"
  local default="${2:-y}"
  local yn
  if [ "$NON_INTERACTIVE" = true ]; then
    return 0
  fi
  if [ "$default" = "y" ]; then
    read -r -p "$(echo -e "${CYAN}[?]${NC} ${prompt} [Y/n]: ")" yn
    yn="${yn:-y}"
  else
    read -r -p "$(echo -e "${CYAN}[?]${NC} ${prompt} [y/N]: ")" yn
    yn="${yn:-n}"
  fi
  [[ "$yn" =~ ^[Yy]$ ]]
}

gen_secret() {
  if command -v openssl &>/dev/null; then
    openssl rand -hex 32
  elif command -v node &>/dev/null; then
    node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  else
    cat /dev/urandom | tr -dc 'a-zA-Z0-9' | head -c 64
  fi
}

# ── 打印 Banner ────────────────────────────────────────────────────

print_banner() {
  echo ""
  echo -e "  ${CYAN}╔══════════════════════════════════════════╗${NC}"
  echo -e "  ${CYAN}║${NC}  ${BOLD}⚡ NAX 极客全栈导航站 — 后端部署${NC}       ${CYAN}║${NC}"
  echo -e "  ${CYAN}║${NC}  目标服务器: $(uname -s) $(uname -m)             ${CYAN}║${NC}"
  echo -e "  ${CYAN}╚══════════════════════════════════════════╝${NC}"
  echo ""
}

# ── Step 1: 检测 Node.js ───────────────────────────────────────────

check_node() {
  header "Step 1/8 检测 Node.js 环境"

  if ! command -v node &>/dev/null; then
    err "未找到 Node.js，需要 Node ≥ 18"
    echo ""
    echo "  快速安装（Ubuntu/Debian）:"
    echo "    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -"
    echo "    sudo apt-get install -y nodejs"
    echo ""
    echo "  快速安装（CentOS/RHEL）:"
    echo "    curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -"
    echo "    sudo yum install -y nodejs"
    echo ""
    die "请先安装 Node.js 后重新运行此脚本"
  fi

  local node_ver
  node_ver=$(node -v | sed 's/v//' | cut -d. -f1)
  if [ "$node_ver" -lt 18 ]; then
    die "Node.js 版本过低（当前 $(node -v)），需要 ≥ 18"
  fi

  say "Node.js $(node -v) ✓"
}

# ── Step 2: 检测 MySQL ─────────────────────────────────────────────

check_mysql() {
  header "Step 2/8 检测 MySQL 连接"

  if ! command -v mysql &>/dev/null; then
    warn "未找到 mysql 客户端，尝试 apt 安装..."
    if command -v apt-get &>/dev/null; then
      sudo apt-get install -y mysql-client 2>/dev/null || true
    elif command -v yum &>/dev/null; then
      sudo yum install -y mysql 2>/dev/null || true
    fi
  fi

  if ! command -v mysql &>/dev/null; then
    warn "仍无法使用 mysql 客户端，将跳过连接检测，使用 Node.js 直接操作"
    return
  fi

  info "MySQL 客户端可用 ✓"
}

# ── Step 3: 收集配置 ───────────────────────────────────────────────

gather_config() {
  header "Step 3/8 配置参数"

  local env_file="${PROJECT_ROOT}/.env"

  # ── .env 已存在 → 已由脚本开头加载，跳过交互 ──────
  if [ -f "$env_file" ] && [ "$NON_INTERACTIVE" = false ]; then
    say "检测到 .env 文件，已自动加载配置（跳过交互输入）"

    echo ""
    info "配置汇总（来自 .env）："
    echo "  DB_HOST     = ${DB_HOST}"
    echo "  DB_PORT     = ${DB_PORT}"
    echo "  DB_NAME     = ${DB_NAME}"
    echo "  DB_USER     = ${DB_USER}"
    echo "  DB_PASSWORD = ${DB_PASSWORD:-（已设置）}"
    echo "  API_PORT    = ${API_PORT}"
    echo "  JWT_SECRET  = ${JWT_SECRET:0:16}..."
    return
  fi

  # ── 交互模式 ────────────────────────────
  if [ "$NON_INTERACTIVE" = false ]; then
    echo "数据库连接信息："
    read -r -p "  MySQL 主机地址 [${DB_HOST}]: " input;  DB_HOST="${input:-${DB_HOST}}"
    read -r -p "  MySQL 端口     [${DB_PORT}]: " input;  DB_PORT="${input:-${DB_PORT}}"

    echo ""
    echo "应用数据库（将自动创建）："
    read -r -p "  数据库名称 [${DB_NAME}]: " input;  DB_NAME="${input:-${DB_NAME}}"
    read -r -p "  数据库用户 [${DB_USER}]: " input;  DB_USER="${input:-${DB_USER}}"

    DB_PASSWORD="${DB_PASSWORD:-$(gen_secret | cut -c1-20)}"
    read -r -p "  数据库密码 [自动生成]: " input
    if [ -n "$input" ]; then DB_PASSWORD="$input"; fi
    echo "  数据库密码 → ${DB_PASSWORD}"

    echo ""
    echo "API 服务："
    read -r -p "  API 端口 [${API_PORT}]: " input;  API_PORT="${input:-${API_PORT}}"

    JWT_SECRET="${JWT_SECRET:-$(gen_secret)}"
    read -r -p "  JWT 密钥 [自动生成] → ${JWT_SECRET:0:16}..." yn

    echo ""
  fi

  # 回显确认
  echo ""
  info "配置汇总："
  echo "  DB_HOST     = ${DB_HOST}"
  echo "  DB_PORT     = ${DB_PORT}"
  echo "  DB_NAME     = ${DB_NAME}"
  echo "  DB_USER     = ${DB_USER}"
  echo "  DB_PASSWORD = ${DB_PASSWORD}"
  echo "  API_PORT    = ${API_PORT}"
  echo "  JWT_SECRET  = ${JWT_SECRET:0:16}..."

  if [ "$NON_INTERACTIVE" = false ]; then
    echo ""
    confirm "确认以上配置？" y || die "已取消部署"
  fi
}

# ── Step 4: 创建数据库和用户 ───────────────────────────────────────

setup_database() {
  header "Step 4/8 创建数据库 & 专属用户"

  if [ "$SKIP_DB_SETUP" = "1" ]; then
    info "跳过数据库建库建用户（SKIP_DB_SETUP=1）"
    return
  fi

  # ── 先尝试用应用账号连接（如果 .env 已配好，DB 大概率已存在）───
  local APP_MYSQL="mysql -h${DB_HOST} -P${DB_PORT} -u${DB_USER} -p${DB_PASSWORD}"
  if $APP_MYSQL -e "SELECT 1 FROM information_schema.schemata WHERE schema_name='${DB_NAME}'" 2>/dev/null | grep -q 1; then
    say "数据库 ${DB_NAME} 已存在，应用用户 ${DB_USER} 可正常连接（跳过建库）"
    return
  fi

  # ── 数据库不存在，需要 root 权限 ───────────
  warn "数据库 ${DB_NAME} 不存在或用户 ${DB_USER} 无法连接，需要 root 权限创建"

  # 尝试免密连接 root（Ubuntu auth_socket / 已配置 .my.cnf）
  local MYSQL_CMD
  local ROOT_OK=false

  for try_cmd in "sudo mysql" "mysql" "mysql -uroot"; do
    if $try_cmd -e "SELECT 1" 2>/dev/null | grep -q 1; then
      MYSQL_CMD="$try_cmd"
      ROOT_OK=true
      break
    fi
  done

  # 免密不行 → 问密码
  if [ "$ROOT_OK" = false ]; then
    if [ -n "$DB_ROOT_PASSWORD" ]; then
      MYSQL_CMD="mysql -h${DB_HOST} -P${DB_PORT} -uroot -p${DB_ROOT_PASSWORD}"
    elif [ "$NON_INTERACTIVE" = false ]; then
      echo "Ubuntu 使用 auth_socket 认证可直接回车（sudo mysql 无需密码）。"
      read -r -s -p "MySQL root 密码: " DB_ROOT_PASSWORD
      echo ""
      MYSQL_CMD="mysql -h${DB_HOST} -P${DB_PORT} -uroot -p${DB_ROOT_PASSWORD}"
    else
      die "无法连接 MySQL root（请设置 DB_ROOT_PASSWORD 环境变量）"
    fi

    if ! $MYSQL_CMD -e "SELECT 1" 2>/dev/null | grep -q 1; then
      die "无法连接 MySQL，请检查 root 密码及 MySQL 是否运行"
    fi
  fi

  say "MySQL root 连接成功"

  info "创建数据库 ${DB_NAME} ..."

  # 建库
  $MYSQL_CMD -e "
    CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\`
      CHARACTER SET utf8mb4
      COLLATE utf8mb4_unicode_ci;
  " || die "无法创建数据库，请检查 root 密码及 MySQL 是否运行"

  say "数据库 ${DB_NAME} 已就绪"

  # 建用户（先尝试本机，再尝试任意主机）
  info "创建用户 ${DB_USER} ..."

  local user_host="127.0.0.1"
  # 检查是否已存在
  if $MYSQL_CMD -e "SELECT 1 FROM mysql.user WHERE User='${DB_USER}' AND Host='${user_host}'" 2>/dev/null | grep -q 1; then
    warn "用户 '${DB_USER}'@'${user_host}' 已存在，更新密码..."
    $MYSQL_CMD -e "ALTER USER '${DB_USER}'@'${user_host}' IDENTIFIED BY '${DB_PASSWORD}';" 2>/dev/null || true
  else
    $MYSQL_CMD -e "
      CREATE USER '${DB_USER}'@'${user_host}' IDENTIFIED BY '${DB_PASSWORD}';
    " 2>/dev/null || warn "创建用户 '${DB_USER}'@'${user_host}' 失败，可能已存在"
  fi

  # 授权
  $MYSQL_CMD -e "
    GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'${user_host}';
    FLUSH PRIVILEGES;
  " || die "授权失败"

  say "用户 '${DB_USER}'@'${user_host}' 已授权到 ${DB_NAME}"

  # 如果 MySQL 不在本机，再尝试创建远程用户
  if [ "$DB_HOST" != "127.0.0.1" ] && [ "$DB_HOST" != "localhost" ]; then
    info "检测到远程 MySQL，创建 % 通配符用户..."
    $MYSQL_CMD -e "
      CREATE USER IF NOT EXISTS '${DB_USER}'@'%' IDENTIFIED BY '${DB_PASSWORD}';
      GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'%';
      FLUSH PRIVILEGES;
    " 2>/dev/null || warn "远程用户创建失败（可忽略，在服务器本机运行无需远程用户）"
  fi
}

# ── Step 5: 生成 .env 文件 ─────────────────────────────────────────

create_env_file() {
  header "Step 5/8 生成 .env 配置"

  local env_path="${PROJECT_ROOT}/.env"

  if [ -f "$env_path" ]; then
    # 已有 .env → 检查是否包含必要字段
    if grep -q 'DB_HOST=' "$env_path" 2>/dev/null && grep -q 'DB_PASSWORD=' "$env_path" 2>/dev/null; then
      say ".env 已配置完整，跳过"
      return
    fi
    # 不完整 → 覆盖
    warn ".env 存在但缺少必要字段，将重新生成"
    cp "$env_path" "${env_path}.bak.$(date +%Y%m%d_%H%M%S)"
    say "已备份旧 .env"
  fi

  cat > "$env_path" <<EOF
# ╔══════════════════════════════════════════════════════════════╗
# ║  NAX 导航站 — 环境变量（由 deploy.sh 自动生成）             ║
# ╚══════════════════════════════════════════════════════════════╝
#  生成时间: $(date '+%Y-%m-%d %H:%M:%S')

# ── 数据库 ─────────────────────────
DB_HOST=${DB_HOST}
DB_PORT=${DB_PORT}
DB_USER=${DB_USER}
DB_PASSWORD=${DB_PASSWORD}
DB_NAME=${DB_NAME}

# ── 服务器 ─────────────────────────
API_PORT=${API_PORT}
JWT_SECRET=${JWT_SECRET}
TRUST_PROXY=true
NODE_ENV=production

# ── 站点品牌（构建时注入）──────────
VITE_SITE_NAME=极客全栈导航站
VITE_SITE_TAGLINE=开发者高效资源索引
VITE_DEFAULT_THEME=apple

# ── 邮件（按需配置）────────────────
# SMTP_HOST=
# SMTP_PORT=587
# SMTP_SECURE=false
# SMTP_USER=
# SMTP_PASS=
# SMTP_FROM=
EOF

  say ".env 已生成 → ${env_path}"
}

# ── Step 6: 安装依赖 ───────────────────────────────────────────────

install_deps() {
  header "Step 6/8 安装依赖 & 构建前端"

  if [ "$SKIP_NPM_INSTALL" = "1" ]; then
    info "跳过 npm install（SKIP_NPM_INSTALL=1）"
    if [ ! -d "dist" ]; then
      warn "dist/ 目录不存在，构建步骤被跳过，前端将不可用"
      warn "如需构建前端，请手动执行: npm install && npm run build"
    fi
    return
  fi

  cd "$PROJECT_ROOT"

  if [ ! -f "package.json" ]; then
    die "未找到 package.json，请在项目根目录下运行此脚本"
  fi

  # ── 自动修复版本兼容（vue-router 5→4, plugin-vue 5→6）───
  if grep -q '"vue-router".*"\^5\.' package.json 2>/dev/null; then
    info "检测到 vue-router@^5.x（不兼容），自动修正为 ^4.5.0 ..."
    sed -i 's/"vue-router": "\^5\.1\.0"/"vue-router": "^4.5.0"/' package.json
  fi
  if grep -q '"@vitejs/plugin-vue".*"\^5\.' package.json 2>/dev/null; then
    info "检测到 @vitejs/plugin-vue@^5.x（不兼容 Vite 6），自动修正为 ^6.0.0 ..."
    sed -i 's/"@vitejs\/plugin-vue": "\^5\.2\.3"/"@vitejs\/plugin-vue": "^6.0.0"/' package.json
  fi

  info "npm install（含构建依赖）..."
  npm install --no-audit --no-fund

  say "依赖安装完成"

  # ── 构建前端 ────────────────────────
  if [ "$SKIP_BUILD" = "1" ]; then
    info "跳过 npm run build（SKIP_BUILD=1）"
    if [ ! -d "dist" ]; then
      warn "dist/ 目录不存在，前端将不可用"
    fi
  else
    info "npm run build（Vite 构建前端）..."
    npm run build
    say "前端构建完成 → dist/"
  fi
}

# ── Step 7: 初始化数据库 & 迁移 ─────────────────────────────────────

init_and_migrate() {
  header "Step 7/8 初始化数据库表 & 运行迁移"

  cd "$PROJECT_ROOT"

  # 7.1 建表
  info "执行 init-db.js（建表）..."
  node server/init-db.js || die "数据库初始化失败，请检查 .env 配置"

  # 7.2 依次迁移
  local migrations=(
    "migrate-v2.js  # 用户所有权/权限"
    "migrate-v3.js  # 点击追踪 + 设置表"
    "migrate-v4.js  # 超级管理员角色"
    "migrate-v5.js  # 用户自定义 + 权限例外"
    "migrate-v6.js  # 链接审核 + 悬停偏好"
    "migrate-v7.js  # AI 权限字段"
    "migrate-v8.js  # hide_nav_pref 分离"
    "migrate-v9.js  # hide_default_nav 三态 (NULL/0/1)"
  )

  for entry in "${migrations[@]}"; do
    local file="${entry%%  *}"
    local desc="${entry#*  # }"
    info "运行迁移: ${file} (${desc})..."
    if [ -f "server/${file}" ]; then
      node "server/${file}" || warn "${file} 执行有警告（可忽略，可能是字段已存在）"
    else
      warn "${file} 不存在，跳过"
    fi
  done

  say "数据库初始化 & 迁移完成"
}

# ── Step 8: PM2 启动 ────────────────────────────────────────────────

start_with_pm2() {
  header "Step 8/8 启动 PM2 进程守护"

  cd "$PROJECT_ROOT"

  # 安装 PM2
  if ! command -v pm2 &>/dev/null; then
    info "安装 PM2..."
    npm install -g pm2
  fi
  say "PM2 $(pm2 -v) ✓"

  local app_name="nax-api"

  # 已存在则重启
  if pm2 list 2>/dev/null | grep -q "$app_name"; then
    info "已存在 ${app_name} 进程，执行 reload..."
    pm2 reload "$app_name" --update-env || pm2 restart "$app_name"
  else
    info "启动 ${app_name}..."
    pm2 start server/index.js --name "$app_name" --update-env
  fi

  pm2 save
  say "已保存进程列表"

  # 开机自启
  if ! pm2 startup 2>/dev/null | grep -q 'already'; then
    info "配置开机自启..."
    local startup_cmd
    startup_cmd=$(pm2 startup 2>/dev/null | tail -1)
    if [ -n "$startup_cmd" ]; then
      echo "  执行: ${startup_cmd}"
      eval "$startup_cmd" 2>/dev/null || warn "开机自启配置可能需要 sudo，请手动执行上面的命令"
    fi
  fi

  echo ""
  say "PM2 进程状态："
  pm2 list 2>/dev/null || true
}

# ── 完成 ────────────────────────────────────────────────────────────

print_success() {
  echo ""
  echo -e "  ${GREEN}╔══════════════════════════════════════════════════════════════╗${NC}"
  echo -e "  ${GREEN}║${NC}            ${BOLD}🎉 NAX 后端部署完成！${NC}                            ${GREEN}║${NC}"
  echo -e "  ${GREEN}╠══════════════════════════════════════════════════════════════╣${NC}"
  echo -e "  ${GREEN}║${NC}  前端地址:   http://localhost:${API_PORT}                       ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}  API 地址:   http://localhost:${API_PORT}/api/health           ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}  PM2 名称:   nax-api                                        ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}  PM2 命令:   pm2 status | logs | restart nax-api            ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}  数据库:     ${DB_USER}@${DB_HOST}:${DB_PORT}/${DB_NAME}              ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}                                                            ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}  ${BOLD}下一步操作：${NC}                                              ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}  1. 验证:    curl http://localhost:${API_PORT}/api/health     ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}  2. 查看:    pm2 logs nax-api                                ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}  3. 配置 Nginx 反向代理（见 README.md）                     ${GREEN}║${NC}"
  echo -e "  ${GREEN}║${NC}  4. 注册管理员 → 浏览器打开 → 首次自动弹出注册面板           ${GREEN}║${NC}"
  echo -e "  ${GREEN}╚══════════════════════════════════════════════════════════════╝${NC}"
  echo ""
}

# ── 主流程 ──────────────────────────────────────────────────────────

main() {
  # 解析参数
  for arg in "$@"; do
    case "$arg" in
      --non-interactive|-y|--yes)
        NON_INTERACTIVE=true ;;
      --help|-h)
        echo "用法: ./deploy.sh [--non-interactive]"
        echo ""
        echo "  交互模式:   ./deploy.sh"
        echo "  非交互模式: DB_ROOT_PASSWORD=xxx DB_NAME=nax_nav ./deploy.sh --non-interactive"
        echo ""
        echo "  环境变量详见脚本顶部注释。"
        exit 0 ;;
    esac
  done

  print_banner

  check_node
  check_mysql
  gather_config
  setup_database
  create_env_file
  install_deps
  init_and_migrate
  start_with_pm2
  print_success
}

main "$@"
