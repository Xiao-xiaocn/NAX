/**
 * Cloudflare Pages Function — API 反向代理
 * 将 /api/* 请求代理转发到后端 Worker
 */

export async function onRequest(context) {
  const { request, env } = context

  // 后端 Worker 地址
  const API_ORIGIN = env.API_ORIGIN || 'https://nax-nav-prod.cnxiaoxx.workers.dev'

  const url = new URL(request.url)
  const targetUrl = `${API_ORIGIN}${url.pathname}${url.search}`

  // 复制请求头（排除 host 和 cf-* 头）
  const headers = new Headers(request.headers)
  headers.delete('host')
  for (const key of headers.keys()) {
    if (key.startsWith('cf-') || key === 'x-forwarded-for' || key === 'x-real-ip') {
      headers.delete(key)
    }
  }

  const clientIP = request.headers.get('cf-connecting-ip')
  if (clientIP) {
    headers.set('x-forwarded-for', clientIP)
    headers.set('x-real-ip', clientIP)
  }

  try {
    const response = await fetch(targetUrl, {
      method: request.method,
      headers: headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
      redirect: 'manual',
    })

    const resHeaders = new Headers(response.headers)
    resHeaders.set('x-proxied-by', 'cloudflare-pages')

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: resHeaders,
    })
  } catch (error) {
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
    )
  }
}
