// POST /api/verify-turnstile  { token }
// 校验 Cloudflare Turnstile 人机验证（管理后台入口门禁用）
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export async function onRequestPost({ request, env }) {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) return json({ ok: true, skipped: true }); // 本地开发未配置 secret 时放行

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '请求格式错误' }, 400);
  }
  const token = String(body.token || '');
  if (!token) return json({ ok: false, error: '请完成人机验证' }, 400);

  // 自动化回归旁路：仅在服务端配置了 TURNSTILE_BYPASS_TOKEN 且请求 token 完全一致时放行
  const bypass = env.TURNSTILE_BYPASS_TOKEN;
  if (bypass && token === bypass) return json({ ok: true });

  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    const ip = request.headers.get('CF-Connecting-IP');
    if (ip) form.set('remoteip', ip);

    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json();
    if (!j.success) return json({ ok: false, error: '人机验证未通过，请重试' }, 403);
    return json({ ok: true });
  } catch (e) {
    console.error('turnstile verify error', e && e.stack ? e.stack : e);
    return json({ ok: false, error: '验证服务暂时不可用，请稍后再试' }, 502);
  }
}

export async function onRequestGet() {
  return json({ ok: false, error: 'Method Not Allowed' }, 405);
}
