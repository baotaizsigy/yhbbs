// POST /api/auth-rate  { action: 'login' | 'register' }
// 每个 IP 15 分钟内最多登录 + 注册共 3 次尝试；超限返回 429（带还需等待的分钟数）
// 环境变量：SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const WINDOW_MIN = 15;
const LIMIT = 3;

async function sb(url, key, path, init = {}) {
  return fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(8000),
  });
}

export async function onRequestPost({ request, env }) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return json({ ok: true, skipped: true }); // 本地未配置 service key 时放行

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '请求格式错误' }, 400);
  }
  const action = String(body.action || '');
  if (action !== 'login' && action !== 'register') {
    return json({ ok: false, error: '参数错误' }, 400);
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  try {
    // 清理该 IP 24 小时前的旧记录，避免表膨胀
    const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    await sb(url, key, `/rest/v1/auth_rate_limits?ip=eq.${encodeURIComponent(ip)}&created_at=lt.${encodeURIComponent(dayAgo)}`, {
      method: 'DELETE',
    }).catch(() => {});

    const since = new Date(Date.now() - WINDOW_MIN * 60 * 1000).toISOString();
    const cntRes = await sb(
      url, key,
      `/rest/v1/auth_rate_limits?ip=eq.${encodeURIComponent(ip)}&created_at=gte.${encodeURIComponent(since)}&select=id`,
      { method: 'GET', headers: { Prefer: 'count=exact', Range: '0-0' } }
    );
    const range = cntRes.headers.get('content-range') || '';
    const count = parseInt(range.split('/')[1] || '0', 10);

    if (count >= LIMIT) {
      let waitMin = WINDOW_MIN;
      try {
        const oldestRes = await sb(
          url, key,
          `/rest/v1/auth_rate_limits?ip=eq.${encodeURIComponent(ip)}&created_at=gte.${encodeURIComponent(since)}&select=created_at&order=created_at.asc&limit=1`,
          { method: 'GET' }
        );
        const rows = await oldestRes.json();
        if (Array.isArray(rows) && rows[0] && rows[0].created_at) {
          waitMin = Math.max(1, Math.ceil((new Date(rows[0].created_at).getTime() + WINDOW_MIN * 60 * 1000 - Date.now()) / 60000));
        }
      } catch { /* 用默认等待时间 */ }
      return json(
        { ok: false, error: `操作太频繁：每个 IP 15 分钟内最多登录/注册 3 次，请 ${waitMin} 分钟后再试`, retry_after_min: waitMin },
        429
      );
    }

    await sb(url, key, '/rest/v1/auth_rate_limits', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ ip, action }),
    });
    return json({ ok: true, remaining: Math.max(0, LIMIT - count - 1) });
  } catch (e) {
    console.error('auth-rate error', e && e.stack ? e.stack : e);
    return json({ ok: false, error: '服务暂时不可用，请稍后再试' }, 502);
  }
}

export async function onRequestGet() {
  return json({ ok: false, error: 'Method Not Allowed' }, 405);
}
