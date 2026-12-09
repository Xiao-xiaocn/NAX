-- 001: 普通用户 AI 权限改为三态
-- users.can_use_ai: 0=禁止, 1=允许, 2=跟随全局（settings.user_ai_enabled）
-- 旧版本默认值 1 等价于“允许”，此处将普通用户的显式 1 迁移为「跟随全局」，
-- 保留管理员（is_admin / is_super_admin）的显式允许，避免全局开关误伤管理账号。
UPDATE users SET can_use_ai = 2 WHERE can_use_ai = 1 AND is_admin = 0 AND is_super_admin = 0;
