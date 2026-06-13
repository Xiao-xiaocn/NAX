/**
 * Cloudflare Pages Function - API 反向代理
 *
 * 将 /api/* 请求代理转发到后端 Express 服务器。
 * 后端地址通过 Cloudflare Pages 环境变量 API_ORIGIN 配置。
 *
 * 为什么需要代理？
 * - 开发时 Vite dev server 内置了 /api 代理
 * - 部署到 Cloudflare Pages 后，前端和后端不在同一域，需要代理来：
 *   1. 避免跨域 Cookie/认证问题
 *   2. 隐藏后端真实地址
 *   3. 统一 API 路径（前端代码无需改动）
 */

export async function onRequest(context) {
  const { request, env } = context;

  // 后端 API 源地址（从环境变量读取）
  const API_ORIGIN = env.API_ORIGIN || 'http://localhost:3001';

  // 构造目标 URL：替换路径到后端
  const url = new URL(request.url);
  const targetUrl = `${API_ORIGIN}${url.pathname}${url.search}`;

  // 复制请求头（排除 host 和 cf-* 头）
  const headers = new Headers(request.headers);
  headers.delete('host');
  for (const key of headers.keys()) {
    if (key.startsWith('cf-') || key === 'x-forwarded-for' || key === 'x-real-ip') {
      headers.delete(key);
    }
  }

  // 添加客户端真实 IP（后端日志用）
  const clientIP = request.headers.get('cf-connecting-ip');
  if (clientIP) {
    headers.set('x-forwarded-for', clientIP);
    headers.set('x-real-ip', clientIP);
  }

  try {
    const response = await fetch(targetUrl, {
      method: request.method,
      headers: headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
      redirect: 'manual',
    });

    // 返回后端的响应（保留状态码和响应头）
    const resHeaders = new Headers(response.headers);
    resHeaders.set('x-proxied-by', 'cloudflare-pages');

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: resHeaders,
    });
  } catch (error) {
    // 后端不可达
    return new Response(
      JSON.stringify({
        error: '后端服务暂不可用',
        message: error.message,
      }),
      {
        status: 502,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'x-proxied-by': 'cloudflare-pages',
        },
      }
    );
  }
}
