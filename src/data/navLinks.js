/**
 * Navigation links data — SEED / FALLBACK DATA.
 *
 * This file serves two purposes:
 * 1. Fallback: when the API is unreachable, the app uses this data.
 * 2. Seed: the /api/nav/seed endpoint reads this file to initialize MySQL.
 *
 * Each link: { id, title, description, url, icon, tags, category }
 * `icon` uses the Lucide icon component name.
 * `tags` enables better search matching.
 * `category` groups links into sections (must match a category id below).
 *
 * NOTE: `clicks` is now provided live by the API (click_count from clicks table).
 * Do NOT add static `clicks` fields.
 */

export const categories = [
  { id: 'ai', label: 'AI 大模型', icon: 'Brain' },
  { id: 'code', label: '代码协作', icon: 'GitFork' },
  { id: 'frontend', label: '前端技术', icon: 'Component' },
  { id: 'design', label: '设计创意', icon: 'Palette' },
  { id: 'cloud', label: '部署与效率', icon: 'Cloud' },
]

export const navLinks = [
  {
    id: 'deepseek',
    title: 'DeepSeek',
    description: '高精度全栈推理与深度思考 AI 引擎',
    url: 'https://chat.deepseek.com',
    icon: 'Brain',
    tags: ['AI', 'LLM', '推理', '代码生成', 'chat'],
    category: 'ai',
  },
  {
    id: 'claude',
    title: 'Claude Code',
    description: 'Anthropic 智能编程助手与代码协作平台',
    url: 'https://claude.ai',
    icon: 'Sparkles',
    tags: ['AI', 'coding', 'assistant', '编程', 'agent'],
    category: 'ai',
  },
  {
    id: 'github',
    title: 'GitHub',
    description: '全球开发者开源协作与代码托管平台',
    url: 'https://github.com',
    icon: 'GitFork',
    tags: ['git', 'code', '开源', 'repository', 'open source'],
    category: 'code',
  },
  {
    id: 'stackoverflow',
    title: 'Stack Overflow',
    description: '全球最大的程序员问答与技术社区',
    url: 'https://stackoverflow.com',
    icon: 'MessageCircle',
    tags: ['问答', '社区', '调试', 'question', 'answer'],
    category: 'code',
  },
  {
    id: 'npm',
    title: 'npm Registry',
    description: 'Node.js 包管理与开源模块生态中心',
    url: 'https://www.npmjs.com',
    icon: 'Package',
    tags: ['node', '包管理', 'javascript', 'package', 'module'],
    category: 'code',
  },
  {
    id: 'vuejs',
    title: 'Vue.js',
    description: '渐进式 JavaScript 框架，易用且高性能',
    url: 'https://vuejs.org',
    icon: 'Component',
    tags: ['框架', 'javascript', '组件', '前端', 'reactive'],
    category: 'frontend',
  },
  {
    id: 'tailwindcss',
    title: 'Tailwind CSS',
    description: '实用优先的 CSS 框架，快速构建现代界面',
    url: 'https://tailwindcss.com',
    icon: 'Palette',
    tags: ['css', '样式', 'utility', 'design', 'framework'],
    category: 'frontend',
  },
  {
    id: 'vite',
    title: 'Vite',
    description: '下一代前端构建工具，极速开发体验',
    url: 'https://vitejs.dev',
    icon: 'Zap',
    tags: ['构建', 'bundler', 'frontend', 'dev server', 'hmr'],
    category: 'frontend',
  },
  {
    id: 'mdn',
    title: 'MDN Web Docs',
    description: 'Mozilla 权威 Web 技术参考文档',
    url: 'https://developer.mozilla.org',
    icon: 'BookOpen',
    tags: ['文档', 'web', 'css', 'javascript', 'html', 'reference'],
    category: 'frontend',
  },
  {
    id: 'figma',
    title: 'Figma',
    description: '协作式界面设计工具，设计与开发同步',
    url: 'https://www.figma.com',
    icon: 'PenTool',
    tags: ['设计', 'UI', '原型', 'design', 'prototype'],
    category: 'design',
  },
  {
    id: 'dribbble',
    title: 'Dribbble',
    description: '全球设计师作品展示与灵感发现社区',
    url: 'https://dribbble.com',
    icon: 'Circle',
    tags: ['设计', '灵感', 'portfolio', 'design', 'creative'],
    category: 'design',
  },
  {
    id: 'devdocs',
    title: 'DevDocs',
    description: '多语言 API 文档聚合检索平台',
    url: 'https://devdocs.io',
    icon: 'FileCode',
    tags: ['文档', 'api', 'offline', 'reference', 'search'],
    category: 'design',
  },
  {
    id: 'vercel',
    title: 'Vercel',
    description: '前端云平台，一键部署与全球加速',
    url: 'https://vercel.com',
    icon: 'Triangle',
    tags: ['部署', 'hosting', 'serverless', 'edge', 'frontend'],
    category: 'cloud',
  },
  {
    id: 'supabase',
    title: 'Supabase',
    description: '开源 Firebase 替代方案，PostgreSQL 驱动',
    url: 'https://supabase.com',
    icon: 'Database',
    tags: ['数据库', 'baas', 'postgresql', 'auth', 'backend'],
    category: 'cloud',
  },
  {
    id: 'linear',
    title: 'Linear',
    description: '现代项目管理工具，为软件团队设计',
    url: 'https://linear.app',
    icon: 'LineChart',
    tags: ['项目管理', 'issue', 'sprint', 'agile', 'tool'],
    category: 'cloud',
  },
  {
    id: 'raycast',
    title: 'Raycast',
    description: 'macOS 效率启动器，开发者工作流集成',
    url: 'https://www.raycast.com',
    icon: 'Command',
    tags: ['效率', 'mac', 'launcher', 'productivity', 'extension'],
    category: 'cloud',
  },
]
