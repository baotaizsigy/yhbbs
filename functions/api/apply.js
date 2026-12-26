// POST /api/apply
// 免邮箱注册申请：校验 → 限流 → 用 service_role 创建 auth 用户（待管理员审核）
// 需要 Pages 项目环境变量：SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY、NOEMAIL_DOMAIN(可选)

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const USERNAME_RE = /^[^\s@/\\:*?"<>|]{2,16}$/;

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

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '请求格式错误' }, 400);
  }

  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const displayName = (String(body.display_name || '').trim() || username).slice(0, 24);
  const note = String(body.note || '').trim().slice(0, 200);
  const domain = env.NOEMAIL_DOMAIN || 'noemail.yinghua.local';

  if (!USERNAME_RE.test(username)) {
    return json({ ok: false, error: '用户名需要 2–16 位，不能含空格或 @ / \\ : * ? " < > |' }, 400);
  }
  if (password.length < 6) {
    return json({ ok: false, error: '密码至少 6 位' }, 400);
  }
  if (password.length > 72) {
    return json({ ok: false, error: '密码太长了' }, 400);
  }
  if (note.length < 2) {
    return json({ ok: false, error: '请填写申请理由（班级 + 姓名 + 用途），方便管理员核对' }, 400);
  }

  try {
    // 1) 限流：同一 IP 24 小时内最多 5 次申请
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const cntRes = await sb(
      url, key,
      `/rest/v1/apply_attempts?ip=eq.${encodeURIComponent(ip)}&created_at=gte.${encodeURIComponent(since)}&select=id`,
      { method: 'GET', headers: { Prefer: 'count=exact', Range: '0-0' } }
    );
    const range = cntRes.headers.get('content-range') || '';
    const count = parseInt(range.split('/')[1] || '0', 10);
    if (count >= 5) {
      return json({ ok: false, error: '今天提交次数太多了，明天再试或联系管理员' }, 429);
    }

    // 2) 用户名是否已被占用（不区分大小写）
    const availRes = await sb(
      url, key,
      `/rest/v1/profiles?username=ilike.${encodeURIComponent(username)}&select=id&limit=1`,
      { method: 'GET' }
    );
    const existing = await availRes.json();
    if (Array.isArray(existing) && existing.length > 0) {
      return json({ ok: false, error: '这个用户名已经被占用了，换一个试试' }, 409);
    }

    // 3) 记录一次尝试
    await sb(url, key, '/rest/v1/apply_attempts', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ ip }),
    });

    // 4) 创建 auth 用户（合成邮箱 + 待审核标记；profile 由数据库触发器自动创建）
    const email = `${username.toLowerCase()}@${domain}`;
    const createRes = await sb(url, key, '/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          username,
          display_name: displayName,
          approved: false,
          apply_note: note,
        },
      }),
    });

    if (!createRes.ok) {
      let msg = '';
      try {
        const j = await createRes.json();
        msg = String(j.msg || j.error_description || j.message || j.error || '');
      } catch { /* ignore */ }
      if (/already|exists|registered|duplicate/i.test(msg)) {
        return json({ ok: false, error: '这个用户名已经被占用了，换一个试试' }, 409);
      }
      console.error('apply createUser failed', createRes.status, msg);
      return json({ ok: false, error: '创建账号失败，请稍后再试或联系管理员' }, 502);
    }

    return json({ ok: true });
  } catch (e) {
    console.error('apply error', e && e.stack ? e.stack : e);
    return json({ ok: false, error: '服务暂时不可用，请稍后再试' }, 502);
  }
}

export async function onRequestGet() {
  return json({ ok: false, error: 'Method Not Allowed' }, 405);
}
