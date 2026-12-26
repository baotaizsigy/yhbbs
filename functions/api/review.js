// POST /api/review
// 管理员审批免邮箱注册申请：approve → 放行；reject → 删除该 auth 用户
// 请求头：Authorization: Bearer <管理员登录后的 access_token>
// 环境变量：SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY、SUPABASE_ANON_KEY(可选，用于验票据)

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

async function sb(url, key, path, init = {}) {
  const res = await fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(8000),
  });
  return res;
}

export async function onRequestPost({ request, env }) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return json({ ok: false, error: '服务端未配置：缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY' }, 500);
  }

  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token) return json({ ok: false, error: '请先登录管理员账号' }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '请求格式错误' }, 400);
  }
  const userId = String(body.user_id || '');
  const action = String(body.action || '');
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !['approve', 'reject'].includes(action)) {
    return json({ ok: false, error: '参数错误' }, 400);
  }

  try {
    // 1) 验调用者身份
    const meRes = await fetch(`${url}/auth/v1/user`, {
      headers: {
        apikey: env.SUPABASE_ANON_KEY || key,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!meRes.ok) return json({ ok: false, error: '登录状态已失效，请重新登录' }, 401);
    const me = await meRes.json();
    if (!me || !me.id) return json({ ok: false, error: '登录状态已失效，请重新登录' }, 401);

    // 2) 调用者必须是 admin
    const roleRes = await sb(url, key, `/rest/v1/profiles?id=eq.${me.id}&select=role`, { method: 'GET' });
    const rows = await roleRes.json();
    if (!Array.isArray(rows) || rows[0]?.role !== 'admin') {
      return json({ ok: false, error: '只有管理员可以审批' }, 403);
    }

    if (action === 'approve') {
      const patchRes = await sb(url, key, `/rest/v1/profiles?id=eq.${userId}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ approved: true, apply_note: null }),
      });
      if (!patchRes.ok) {
        console.error('approve failed', patchRes.status, await patchRes.text());
        return json({ ok: false, error: '审批失败，请稍后再试' }, 502);
      }
      return json({ ok: true });
    }

    // reject：删除 auth 用户，profile 随之级联删除
    const delRes = await sb(url, key, `/auth/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
    if (!delRes.ok) {
      console.error('reject failed', delRes.status, await delRes.text());
      return json({ ok: false, error: '拒绝失败，请稍后再试' }, 502);
    }
    return json({ ok: true });
  } catch (e) {
    console.error('review error', e && e.stack ? e.stack : e);
    return json({ ok: false, error: '服务暂时不可用，请稍后再试' }, 502);
  }
}

export async function onRequestGet() {
  return json({ ok: false, error: 'Method Not Allowed' }, 405);
}
