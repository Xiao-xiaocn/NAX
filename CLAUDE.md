# CLAUDE.md

⚠️ **重要规则：每次修改代码必须新建 Git 分支 → 提交（仅本地）。不允许合并到 main，不允许推送到 GitHub，除非用户明确说"合并"或"推送"。已有未合并分支则继续在该分支修改。合并完成后删除远程和本地新建的分支。**

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Setup
npm install           # Install dependencies (Node ≥18 required)

# Development (two terminals)
npm run dev          # Vite dev server on :5173 (proxies /api → :3001)
npm run dev:api      # Express API server with --watch on :3001

# Build & Preview
npm run build        # Production build to dist/
npm run preview      # Preview production build on :4173

# Database
npm run db:init      # Initialize MySQL database + run migrations (all you need for a fresh install)
npm run db:migrate   # Run pending incremental SQL migrations from server/migrations/

# Seed data (via API after both servers are running)
curl -X POST http://localhost:3001/api/nav/seed -H "Authorization: Bearer <admin-token>"

# One-click backend deploy (Linux)
chmod +x deploy.sh && ./deploy.sh         # Interactive mode
DB_ROOT_PASSWORD=x DB_NAME=nax ./deploy.sh --non-interactive  # CI/CD mode
```

Requires a `.env` file at the project root with at minimum `DB_PASSWORD`. Copy `.env.example` as a starting point (it has detailed Chinese comments for every variable). There is **no `dotenv` dependency** — `.env` is loaded once by `server/env.js` (centralized config module), which all server files import. `process.env` entries (e.g., platform-injected variables from 1Panel/PM2/Docker) take priority over `.env` values.

`DB_NAME` and `DB_USER` are fully configurable via `.env` — no hardcoded database name. `npm run db:init` dynamically creates the database with the name from `.env` and runs the schema.

Three `VITE_*` variables in `.env` are used at **build time** for HTML injection in `index.html`:
- `VITE_SITE_NAME` — default site name (also available as `import.meta.env.VITE_SITE_NAME` at runtime)
- `VITE_SITE_TAGLINE` — default browser tab title (used in `<title>%VITE_SITE_TAGLINE%</title>`)
- `VITE_DEFAULT_THEME` — default theme when no localStorage preference exists

The project has **no test framework** — there is no `npm test` or test directory.

**Vite config** (`vite.config.js`): dev server binds `0.0.0.0:5173`, proxies `/api` to `http://127.0.0.1:3001` with `changeOrigin: true`, and `allowedHosts` uses wildcard patterns (`.jieoo.cn`, `.xgoto.cn`) matching all subdomains. The Express server (`server/index.js`) binds `0.0.0.0:3001`, trusts the first reverse proxy by default (set `TRUST_PROXY=0` to disable). CORS origins support wildcard domain patterns (e.g., `*.xgoto.cn`) in addition to exact URLs; defaults to `localhost:5173`, `127.0.0.1:5173`, `localhost:4173` for dev. CSRF Origin validation (see below) shares the same allowlist.

`npm run db:init` runs `server/init-db.js` which creates the database, executes `server/schema.sql` (the full up-to-date schema for new installs), then runs `server/migrate.js` to apply any additional incremental SQL migrations from `server/migrations/`. On Windows, it auto-detects WSL2's IP when `DB_HOST` is localhost/127.0.0.1.

## Architecture

**NAX** is a developer-friendly navigation homepage with click tracking, multi-user support, and a themeable glassmorphic UI.

### Stack

- **Frontend**: Vue 3 (Composition API) + Vite + Tailwind CSS + Vue Router. Tailwind has custom `fade-in`, `slide-up`, `scale-in`, `ping-slow` animations and extends font families (`Inter` for sans, `JetBrains Mono` for mono).
- **Backend**: Express.js (ES modules, `"type": "module"`)
- **Database**: MySQL via `mysql2/promise` connection pool
- **Auth**: Custom JWT-style HMAC-SHA256 signed tokens (7-day expiry, no external JWT library) + crypto.randomInt() verification codes via Nodemailer. Token revocation uses an in-memory `Map` with per-entry TTL (7-day, matches token expiry). Password hashing via PBKDF2-SHA512 (100k iterations, random salt).

### State Management Pattern

There is **no Pinia or Vuex**. All shared state lives in **module-level `ref()` variables inside composables** (`src/composables/`). Multiple components importing the same composable share the same reactive refs because the variables are declared at module scope. The `App.vue` root calls these composables and passes select pieces down via `provide()`.

Key composables and their shared state:
- `useAuth` — `currentUser`, `isAdmin`, `isSuperAdmin`, `hideDefaultNav`, `canCustomize`, `isLoggedIn`, `showModal`, login/register/logout/updatePreferences methods
- `useNavData` — `navLinks`, `categories`, `loading`, `customizationEnabled`, all CRUD mutations (admin + user-scoped)
- `useSearch` — `query`, `filteredLinks`, `groupedFilteredLinks`, search engine switching; external search on Enter is gated by `searchEnabled` prop (from site settings)
- `useClicks` — `linkStats`, `totalClicks`, `recordClick()` (fire-and-forget), `fetchStats()`
- `useTheme` — `currentTheme` (apple|obsidian|glass|brutal), applied via `data-theme` attribute; `applyDefaultTheme()` uses site settings for default
- `useEditMode` — `editMode` toggle for inline homepage editing
- `useSidebar` — `showLeftSidebar`, `showRightSidebar`, mutually-exclusive toggles
- `useSortable` — drag-and-drop reorder initialization for SortableJS
- `useSiteSettings` — `siteName`, `siteTagline`, `siteIcon`, `defaultTheme`, `searchEnabled`, `registrationEnabled`, `userCustomizationEnabled`, `leaderboardVisibility`; fetched from `GET /api/clicks/settings/public` on mount, powers dynamic branding (title, favicon, meta)
- `useConfirm` — global `confirm(message, opts)` and `alert(message, opts)` replacing native browser dialogs. Uses `<ConfirmModal>` mounted in `App.vue`. Supports `type: 'danger'|'warning'|'info'|'success'`, `requireInput: '确认删除'` for destructive actions, and `showCancel: false` for alert mode. Provided via `inject('confirm')`.

### Component Tree
```
App.vue
├── LeftSidebar (in-flow, category list + theme switcher)
├── StatusBar (top bar: time, search, auth, settings gear)
├── <router-view>
│   ├── HomePage → ClickRanking + NavGrid → NavCard[]
│   ├── AdminDashboard (lazy-loaded, single-page layout with tabs)
│   │   ├── NavEditorTab (category/link CRUD, JSON import/export, click detail)
│   │   │   ├── CategoryFormModal (create/edit categories)
│   │   │   ├── LinkFormModal (create/edit links, with AI autocomplete button)
│   │   │   └── JsonImportExport (bulk import/export nav data as JSON)
│   │   ├── ClickDetailModal (per-link click tracking with daily timeline)
│   │   ├── LinkReviewTab (review queue: approve/reject/ban user-submitted links)
│   │   ├── CategoryReviewTab (review queue: approve/reject/ban user-submitted categories)
│   │   ├── AISettingsTab (configure AI provider, API key, model for autocomplete)
│   │   └── [PermissionsTab removed — merged into Users tab as a modal dialog]
│   └── LegalPage (lazy-loaded, /legal?mode=terms|privacy)
│       └── LegalContent.vue (服务协议 + 隐私政策)
├── RightSidebar (overlay: theme selection, search engine, click stats, auth, preferences)
├── LoginForm (modal overlay, teleported to body)
└── ConfirmModal (global confirm/alert dialog, teleported to body, singleton via useConfirm)
```

### NavCard Right-Click Context Menu

Each `NavCard` has a right-click context menu with these items (varies by user role):

| Menu Item | Visible To | Action |
|-----------|------------|--------|
| 查看详情 | Everyone | Opens hover tooltip with full link info |
| 复制链接 | Everyone | Copies URL to clipboard |
| 编辑链接 | Link owner (logged in + owns link) | Opens `LinkFormModal` pre-filled |
| 删除链接 | Link owner (logged in + owns link) | Prompts confirm → deletes link |
| 举报链接 | Logged-in users | Reports link via `/api/clicks/report` |
| 管理员工具 | Admins only | Approve/reject/ban review actions |

Ownership detection uses both the `isOwner` prop (from `NavGrid`) and a reactive `isOwnerReactive` computed inside `NavCard` that checks `link.user_id` against `auth.currentUserId`. Super admins can edit system default links (`user_id === null`).

The edit/delete overlay buttons on each card still require the global edit mode toggle (`StatusBar` Pencil button). The context menu provides a faster alternative.

The menu is positioned with an offset so the cursor lands on the first item (查看详情) when it opens, allowing immediate click without mouse movement. Menu height is calculated dynamically based on visible items to keep it within the viewport.

App.vue initialization order on mount:
1. `auth.checkInitStatus()` — check if system needs initial setup (no users exist)
2. `siteSettings.fetchSiteSettings()` — fetch public settings from API
3. `siteSettings.applyBranding()` — set document title, favicon, meta
4. `theme.applyDefaultTheme()` — apply site default theme (if user has no saved preference)
5. `auth.verifySession()` — verify stored JWT is still valid (fire-and-forget, not awaited)
6. `fetchNavData()` — fetch categories + links (fire-and-forget)
7. `clicks.fetchStats()` — fetch click statistics (fire-and-forget)
8. Auto-open login modal if `needsSetup` and not logged in
9. Remove `data-no-transition` attribute from `<html>` to re-enable CSS transitions

FOUC prevention: `index.html` sets `class="initial-loading"` on `<html>` with CSS `visibility: hidden` on `<body>`. An inline blocking `<script>` applies the theme from localStorage (or `%VITE_DEFAULT_THEME%`), sets a bridge background-color on `<html>` to match the theme, then removes `initial-loading` to reveal the body. The `data-no-transition` attribute disables all CSS transitions during initial load — step 9 re-enables them once the theme is stable. `src/main.js` clears the bridge background after `app.mount()`.

### API Route Structure (`server/routes/`)

| Prefix | File | Auth | Purpose |
|--------|------|------|---------|
| `/api/auth` | `auth.js` | Mixed | Register, login, email codes, password reset, session verify, logout |
| `/api/nav/data` | `nav-data.js` | `optionalAuth` | Public nav data (filters by ownership+visibility) |
| `/api/nav/*` | `nav-data.js` | `requireAdmin` | Admin CRUD for categories, links, reorder, seed, export, import |
| `/api/nav/my/*` | `nav-data.js` | `requireAuth` | User CRUD for own categories and links (rate-limited by user permissions) |
| `/api/clicks` | `clicks.js` | Mixed | Record clicks (POST w/ optionalAuth), get stats (GET /stats, GET /recent), public settings |
| `/api/admin/*` | `admin.js` | `requireAdmin` | User management, analytics, permissions, click logs, per-link tracking, settings |
| `/api/favicon` | `favicon.js` | None | Favicon proxy with multi-source fallback and 24h cache |
| `/api/ai` | `ai.js` | `requireAuth` | AI-powered link autocomplete (provider-agnostic, OpenAI-compatible API) |

### Auth Middleware (`server/middleware/auth.js`)

Four middlewares, all reading `Authorization: Bearer <token>`:
- `requireAuth` — 401 if not logged in; validates token signature and expiry; **also queries DB to re-verify `is_admin`/`is_super_admin`** (prevents stale roles after demotion)
- `optionalAuth` — attaches `req.user` if token valid, continues either way
- `requireAdmin` — 401/403, verifies `is_admin` against the database (not just the cached token)
- `requireSuperAdmin` — 401/403, verifies BOTH `is_admin` AND `is_super_admin` against the database; used for global site settings

Token implementation: custom JWT-like tokens (HMAC-SHA256 signature over base64url-encoded header + payload). No external JWT library. The secret defaults to a hardcoded value but can be overridden via `JWT_SECRET` in `.env`. **Production mode refuses to start if the default secret is used.** Token revocation uses an in-memory `Map` (`blacklist`, token→expiry) with per-entry TTL (7 days, matching token lifetime); expired entries are cleaned hourly instead of being cleared indiscriminately. Server restart still resets the blacklist.

The token payload includes: `id`, `username`, `email`, `is_admin`, `is_super_admin`, `hide_default_nav` (effective preference, computed from `hide_nav_pref ?? hide_default_nav`), `can_customize`, `hover_enabled`, `hover_delay`, `can_use_ai`, `iat`, `exp`. The `/api/auth/me` and `/api/auth/login` responses additionally return `hide_nav_permission` (the raw admin-granted `hide_default_nav` column) for frontend gating.

### Data Visibility Model

Three tiers for nav data (`/api/nav/data`):
1. **Anonymous** — sees only `is_public = 1` categories and links
2. **Authenticated user** — sees public items + their own private items
3. **Admin** — sees everything

User-scoped CRUD (`/api/nav/my/*`) enforces ownership (users can only modify their own items) and quota limits (`max_categories`, `max_links`). No per-action permission columns — all users can create/edit/delete their own nav items within quota.

**User ID prefixing**: To prevent cross-user ID conflicts (both `categories.id` and `nav_links.id` are globally unique `VARCHAR PRIMARY KEY`), non-super-admin creations auto-prefix the submitted `id` with `u{userId}_`. System defaults and super admin creations keep their original IDs. The frontend receives the prefixed ID in the API response and uses it for all subsequent operations (edit/delete/reorder). When creating a link, `category_id` is also resolved: the server first tries the user-prefixed version, then falls back to the original (for system categories).

Categories and links have an `is_public` flag (default 0). Admin can toggle this in the category/link edit forms to share content with all users.

### Click Tracking

Clicks record `link_id`, `user_id` (nullable, from auth token), `ip_address`, `country`, and `user_agent`. Admin can view per-link detailed click stats (daily timeline + recent records) by clicking the click-count badge in the nav editor. The `POST /api/clicks` endpoint now uses `optionalAuth` to automatically associate logged-in users with their clicks.

### Admin Dashboard Tabs

8 tabs (super admins see all; regular admins see non-`superOnly` ones):

| Tab | superOnly | Content |
|-----|-----------|---------|
| 概览 | — | Analytics cards, link ranking, country dist, daily timeline |
| 导航编辑 | — | `<NavEditorTab />` component |
| 链接审核 | — | `<LinkReviewTab />` component |
| 分类审核 | — | `<CategoryReviewTab />` component |
| **用户** | ✅ | User table + **permissions modal** (`<Teleport to="body">`) opened via `UserCog` button per row |
| 点击记录 | — | Click logs table with link filter |
| AI 设置 | ✅ | `<AISettingsTab />` component |
| 站点设置 | ✅ | Global toggles (leaderboard, registration, customization×2, search, branding, SMTP, favicon, theme) |

**Permissions modal** (replaces the removed PermissionsTab):
- Opens when clicking the `UserCog` icon on a user row
- Fields: `is_admin` checkbox, `max_categories`, `max_links`, `can_customize` (tristate: 跟随全局 / 允许 / 禁止), `hide_default_nav` (tristate: 跟随全局 / 允许 / 禁止), `can_use_ai`
- `can_customize` and `hide_default_nav` are each independent **three-state** (`null`/`1`/`0`) radio groups — `null` = follow global site setting, `1` = force allow, `0` = force deny
- Saving auto-handles admin promotion/demotion via `/api/admin/users/:id/promote` or `/demote`
- Click backdrop or X to close

### Global Customization Settings

Two separate site settings (stored in `settings` table, managed under "站点设置"):

| Setting Key | Default | Controls |
|-------------|---------|----------|
| `user_customization_enabled` | `'true'` | Whether non-admin users can add/edit/delete their own nav items |
| `user_hide_default_nav_enabled` | `'true'` | Whether non-admin users can hide default nav links |

Both are exposed via `GET /api/clicks/settings/public` and checked in `nav-data.js` when determining data visibility. In `nav-data.js`, `hideDefault` only depends on `hide_default_nav` + `hideDefaultNavEnabled` (no longer gated by `can_customize`), making the two permissions truly independent.

A third site setting `allowed_email_domains` (comma-separated, e.g. `"gmail.com, qq.com"`) restricts registration email domains. When empty, all domains are allowed. Checked in `POST /api/auth/send-code` and `POST /api/auth/register` (except for the first user / initial setup). Managed in the admin panel under "站点设置" → "用户注册".

### Category Deletion with Linked Items

Categories can be deleted even when they contain links. The frontend checks link count in the category:
- **0 links** → simple confirm dialog
- **N > 0 links** → requires typing `"确认删除"` in an input field before the confirm button enables

When force-deleting, the frontend passes `?force=true` to `DELETE /api/nav/categories/:id?force=true` (or `/my/categories/:id?force=true`), which skips the backend's link-count safety check. MySQL's `ON DELETE CASCADE` automatically removes associated links.

### Leaderboard

A top-8 click ranking widget (`ClickRanking.vue`) appears on the homepage. Visibility is controlled via the settings API (`leaderboard_visibility`): `public` (everyone), `admin` (only admins), or `off`. Managed in the admin panel under "站点设置".

### Database (`server/schema.sql`)

Seven tables: `users`, `categories`, `nav_links`, `clicks`, `verification_codes`, `settings`, `schema_migrations`. Categories and links use string IDs (e.g., `"ai"`, `"deepseek"`) rather than auto-increment integers. Links store `tags` as a JSON column. The `clicks` table records IP + user-agent with optional country resolution, plus `user_id` for logged-in user tracking. The `settings` table stores key-value app configuration (e.g., `leaderboard_visibility`, AI provider settings). `schema_migrations` tracks which incremental SQL migrations have been applied.

### Database Migrations (`server/migrations/`)

Incremental schema changes go in `server/migrations/` as numbered `.sql` files (e.g., `001_add_foo.sql`). Each file is pure SQL and ends with `INSERT INTO schema_migrations (version, name) VALUES ('001', 'add_foo');`. Run `npm run db:migrate` to apply pending migrations — it reads the `schema_migrations` table, skips already-applied versions, and executes the rest in order. The `schema.sql` file is always the complete up-to-date schema for new installs and marks version `000` as applied. `npm run db:init` also runs migrations automatically after creating tables.

The first user to register is automatically made admin (`is_admin = 1`).

**User permissions model** (columns on `users`):
- `is_admin` / `is_super_admin` — two-tier admin system. Regular admins manage nav data and users. Super admins additionally manage global site settings and user permission columns. The earliest-registered admin is auto-promoted to super admin at setup time.
- `max_categories`, `max_links` — caps on user-created nav items
- `can_create_links`, `can_edit_links`, `can_delete_links` — **removed**. CRUD enforcement now relies on ownership checks (users can always add/edit/delete their own items within quota limits).
- `hide_default_nav` — per-user boolean (PERMISSION): whether the user is **allowed** to toggle hiding default admin-seeded links (admin-granted, independent of `can_customize`). NEVER modified by user preference saves — the user's toggle goes to `hide_nav_pref`.
- `hide_nav_pref` — per-user TINYINT NULL (PREFERENCE, added in v8): the user's actual toggle state. NULL = use `hide_default_nav` permission as default. 0 = show all, 1 = hide defaults. Effective hide state = `hide_nav_pref ?? hide_default_nav`.
- `can_customize` — per-user boolean: whether the user is allowed to add/edit/delete their own nav categories and links. When `true`, the user can manage their own items; when `false`, they can only view defaults. No longer tri-state — simple on/off override.
- `hover_enabled` — user preference for card hover preview (default 1, added in v6)
- `hover_delay` — hover preview delay in milliseconds (default 500, added in v6)
- `can_use_ai` — whether the user can invoke AI autocomplete features (default 1, added in v7)

### Link Review System (v6)

User-submitted links follow a review workflow based on visibility:
- **Public links** (`is_public=1`) → `review_status = 'pending'` — requires admin approval before appearing publicly
- **Private links** (`is_public=0`) → `review_status = 'approved'` — auto-approved, no review needed
- **Super admin** creations → always `'approved'` (system defaults, `user_id IS NULL`)
- When a user toggles a private link to public → re-enters `'pending'` review, previous review data cleared
- When a user toggles a public link to private → auto-approved (no review needed)

The `nav_links` table has four review columns:
- `review_status` — `ENUM('pending','approved','rejected','banned')`, default `'pending'`
- `review_reason` — admin-provided reason for rejection/ban (VARCHAR 500, nullable)
- `reviewed_by` — admin user ID who performed the review (nullable)
- `reviewed_at` — timestamp of review action (nullable)

System-default links (where `user_id IS NULL`) are set to `'approved'` when seeded. The `LinkReviewTab` in AdminDashboard provides a review queue UI for admins to approve, reject, or ban user-submitted links.

### URL Protocol Validation (v9)

All link URL write operations (POST/PUT for admin + user CRUD, JSON import) validate that URLs use `http://` or `https://` protocol only, blocking `javascript:`, `data:`, `vbscript:`, `file:` and other dangerous protocols. Frontend rendering defenses (NavCard `:href`, NavEditorTab `openLink()`, LinkReviewTab `:href`) additionally sanitize URLs before rendering.

The `LinkFormModal` splits URL input into a **protocol selector** (`https://` / `http://` dropdown) and a **path input** (text without protocol). When users paste a full URL (e.g., `https://example.com`), the protocol is auto-detected, stripped from the input, and the dropdown is set accordingly. The form combines them on submit. This ensures URLs are always valid HTTP(S) while reducing user friction. The icon URL field also accepts `data:` URLs (e.g., `data:image/svg+xml;base64,...`) in addition to `http(s)://` URLs.

### CSRF Origin Validation (`server/index.js`)

A defense-in-depth middleware guards all state-changing requests (POST/PUT/DELETE/PATCH) by validating the `Origin` header against the CORS allowlist. Key behaviors:

- **Localhost always allowed**: `localhost`, `127.0.0.1`, `[::1]`, and `192.168.*` origins bypass the check (CSRF cannot originate from the local machine).
- **No Origin header**: Non-browser clients (curl, scripts) skip the check entirely.
- **GET requests**: Skipped — only mutation methods are validated.
- **Mismatch**: Returns 403 `{"error":"请求来源不被允许"}` with a `[csrf]` warning logged.

This is a second layer on top of the Bearer-token architecture (which is already immune to traditional CSRF). The CORS wildcard support (`*.example.com` → RegExp) applies to both the `cors` middleware and this CSRF check.

### Sensitive Settings Masking (v9)

`GET /api/admin/settings` masks sensitive credential fields (`ai_api_key`, `smtp_host`, `smtp_user`, `smtp_pass`) with `前3****后4` format when returning to admin clients. The full values are only accessible via direct database access. The `PUT /settings` endpoint (which writes values) is unchanged — only reads are masked.

### Login Rate Limiting (v9)

`POST /api/auth/login` has dual-layer rate limiting:
- **IP-based**: max 10 requests per minute per IP (before any DB query)
- **Account-based**: max 5 failed attempts per minute per identifier (username/email)
Successful login clears the account failure counter. Rate limiters are shared with `send-code`/`send-reset-code` endpoints and cleaned up every 5 minutes.

### AI Autocomplete (`/api/ai`)

The `POST /api/ai/autocomplete` endpoint calls a configurable OpenAI-compatible AI provider to fill in missing link fields (title, description, tags, URL, category_id) from partial input. Controlled by these settings keys in the `settings` table:

- `ai_autocomplete_enabled` — `'true'`/`'false'` master toggle
- `ai_provider` — provider name (default `'deepseek'`)
- `ai_api_key` — API key for the provider
- `ai_api_base` — base URL (default `'https://api.deepseek.com'`), auto-appends `/v1` if missing
- `ai_model` — model name (default `'deepseek-v4-flash'`)

The endpoint requires auth (`requireAuth`) and checks `ai_autocomplete_enabled` + API key availability. The `LinkFormModal` includes an AI button that invokes this endpoint. Managed via `AISettingsTab` in the admin panel.

### IP Geolocation (`server/services/geoip.js`)

Uses the free ip-api.com service (no API key required) to resolve IP addresses to country names. Features in-memory caching (IP→country mappings persist for process lifetime), rate limiting (max 45 req/min, queued with 1500ms interval), and batch resolution. Also provides `resolveAndPersistCountry()` which updates the `clicks.country` column for already-recorded clicks. Localhost/private IPs return `'本地'`.

### SMTP Mailer (`server/mailer.js`)

Mail transporter is created via `getTransporter()` with config priority: DB settings > env vars > dev stub. Key behaviors:
- **Port auto-detection**: `resolveSecure()` maps 465→SMTPS, 587/25→STARTTLS. Explicit `SMTP_SECURE` setting wins.
- **TLS**: `rejectUnauthorized: false` + `minVersion: 'TLSv1.2'` to tolerate self-signed/internal CA certs (common on Chinese cloud servers).
- **Timeouts**: connection 15s, greeting 12s, socket 30s (generous for cross-region cloud connections).
- **Auth safety**: `auth` object only passed when `user` is non-empty, avoiding empty-credential errors.
- **Diagnostics**: logs `host:port secure=...` at creation; enables Nodemailer debug in dev mode.
- **Dev stub**: when no SMTP host is configured in non-production, codes are logged to console instead of sent.

Error messages from `smtpErrorMessage()` in `server/routes/auth.js` now distinguish 7 categories: DNS failure, connection timeout, connection refused, auth failure, certificate/TLS error, SMTP rejection (550-554), and generic fallback — each with targeted fix suggestions (e.g., "try port 465").

### Seed/Fallback Data (`src/data/navLinks.js`)

Serves dual purpose: static fallback when the API is unreachable, and seed source for `POST /api/nav/seed`. Each link references a category by its string ID. Do not add static `clicks` fields — those come from the API live.

### Theme System

Four themes configured via CSS custom properties on `[data-theme]`. The `useTheme` composable writes the theme to `document.documentElement` and localStorage. The glass theme also renders decorative background blobs in `App.vue`.

### Environment Variables

Loaded once by `server/env.js` (no dotenv dependency). All config centralized there:
- `API_PORT` — Express port (default 3001)
- `BIND_HOST` — IP to bind to (default `0.0.0.0`; set `127.0.0.1` for local-only)
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` — MySQL connection (`DB_NAME` defaults to `nax_nav`, fully customizable)
- `JWT_SECRET` — HMAC-SHA256 signing key (**required for production** — server refuses to start if the default is used with `NODE_ENV=production`)
- `TRUST_PROXY` — set to `'0'` or `'false'` to disable reverse-proxy trust (default: trust first proxy); useful behind nginx/frp
- `CORS_ORIGINS` — comma-separated frontend URLs for CORS (optional; defaults to localhost dev origins; only needed for separated frontend/backend deployments). Supports wildcard patterns like `*.xgoto.cn` which match any subdomain on any protocol/port via RegExp.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — email (optional; dev mode logs codes to console). `SMTP_SECURE` is auto-detected from port (465→true, 587/25→false) if not explicitly set. TLS accepts self-signed certs (`rejectUnauthorized: false`). Connection timeout: 15s, greeting: 12s, socket: 30s.
- `NODE_ENV` — set to `production` to enable real email sending + static file serving. Server prints a mode banner on startup and warns if `NODE_ENV` was not explicitly set.

On Windows, `db.js` auto-detects WSL2's IP for MySQL connections when `DB_HOST` is localhost/127.0.0.1.

### API Routes Detail

| Route | Method | Auth | Purpose |
|-------|--------|------|---------|
| `/api/health` | GET | None | Health check |
| `/api/auth/register` | POST | None | Register (email + code) |
| `/api/auth/login` | POST | None | Login (IP rate-limited 10/min + account rate-limited 5/min), returns signed token |
| `/api/auth/logout` | POST | `requireAuth` | Revoke token (blacklist) |
| `/api/auth/me` | GET | `requireAuth` | Get current user + refresh token info |
| `/api/auth/me/preferences` | PUT | `requireAuth` | Update `hide_default_nav` (checks global `user_hide_default_nav_enabled` + per-user permission), `hover_enabled`, `hover_delay` |
| `/api/auth/send-code` | POST | None | Send registration verification code |
| `/api/auth/send-reset-code` | POST | None | Send password reset code |
| `/api/auth/reset-password` | POST | None | Reset password with code |
| `/api/clicks` | POST | `optionalAuth` | Record a link click |
| `/api/clicks/stats` | GET | None | Get click statistics (leaderboard) |
| `/api/clicks/recent` | GET | None | Get recent clicks |
| `/api/clicks/settings/public` | GET | None | Public site settings (name, theme, toggles including `user_customization_enabled` and `user_hide_default_nav_enabled`) |
| `/api/admin/users` | GET | `requireAdmin` | List all users |
| `/api/admin/users/:id` | GET/PUT/DELETE | `requireAdmin` | User CRUD (delete requires super admin) |
| `/api/admin/users/:id/permissions` | PUT | `requireSuperAdmin` | Update user permission columns |
| `/api/admin/analytics` | GET | `requireAdmin` | Site analytics |
| `/api/admin/clicks` | GET | `requireAdmin` | Click logs with pagination |
| `/api/admin/clicks/:linkId` | GET | `requireAdmin` | Per-link click stats + timeline |
| `/api/admin/settings` | GET/PUT | `requireSuperAdmin` | Global site settings CRUD |
| `/api/ai/autocomplete` | POST | `requireAuth` | AI autocomplete for link fields (requires `ai_autocomplete_enabled` setting + API key) |
