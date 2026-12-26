// POST /api/apply
// 免邮箱注册申请：校验（含 Turnstile 人机验证）→ 限流 → service_role 创建 auth 用户（待管理员审核）
// 需要 Pages 项目环境变量：SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY、TURNSTILE_SECRET_KEY、NOEMAIL_DOMAIN(可选)

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const USERNAME_RE = /^[^\s@\/\\:*?"<>|]{2,16}$/;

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

async function verifyTurnstile(env, token, ip) {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) return { ok: true, skipped: true };
  if (!token) return { ok: false, error: '请先完成人机验证' };
  // 自动化回归旁路：仅在服务端配置了 TURNSTILE_BYPASS_TOKEN 且请求 token 完全一致时放行
  if (env.TURNSTILE_BYPASS_TOKEN && token === env.TURNSTILE_BYPASS_TOKEN) return { ok: true };
  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    if (ip) form.set('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: form, signal: AbortSignal.timeout(8000),
    });
    const j = await r.json();
    if (!j.success) return { ok: false, error: '人机验证未通过，请重新验证后再试' };
    return { ok: true };
  } catch {
    return { ok: false, error: '人机验证服务暂时不可用，请稍后再试' };
  }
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
  const displayName = String(body.display_name || '').trim();
  const className = String(body.class_name || '').trim();
  const studentNo = String(body.student_no || '').trim();
  const note = String(body.note || '').trim().slice(0, 200);
  const domain = env.NOEMAIL_DOMAIN || 'noemail.yinghua.local';
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  if (!USERNAME_RE.test(username)) {
    return json({ ok: false, error: '用户名需要 2–16 位，不能含空格或 @ / \\ : * ? " < > |' }, 400);
  }
  if (!displayName || displayName.length > 24) {
    return json({ ok: false, error: '请填写昵称（最多 24 字）' }, 400);
  }
  if (!className || className.length > 30) {
    return json({ ok: false, error: '请填写班级' }, 400);
  }
  if (!studentNo || studentNo.length > 20) {
    return json({ ok: false, error: '请填写学号' }, 400);
  }
  if (password.length < 8) {
    return json({ ok: false, error: '密码至少 8 位' }, 400);
  }
  if (password.length > 72) {
    return json({ ok: false, error: '密码太长了' }, 400);
  }
  if (note.length < 2) {
    return json({ ok: false, error: '请填写补充说明（为什么没有邮箱、怎么联系你等）' }, 400);
  }

  try {
    // 0) 人机验证
    const tv = await verifyTurnstile(env, String(body.turnstile_token || ''), ip === 'unknown' ? '' : ip);
    if (!tv.ok) return json({ ok: false, error: tv.error }, 403);

    // 0.5) 登录/注册 IP 限流：每个 IP 15 分钟内最多登录+注册共 3 次（与 /api/auth-rate 共用一张表）
    {
      const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const cntRes = await sb(
        url, key,
        `/rest/v1/auth_rate_limits?ip=eq.${encodeURIComponent(ip)}&created_at=gte.${encodeURIComponent(since)}&select=id`,
        { method: 'GET', headers: { Prefer: 'count=exact', Range: '0-0' } }
      );
      const range = cntRes.headers.get('content-range') || '';
      const recent = parseInt(range.split('/')[1] || '0', 10);
      if (recent >= 3) {
        return json({ ok: false, error: '操作太频繁：每个 IP 15 分钟内最多登录/注册 3 次，请稍后再试' }, 429);
      }
    }

    // 1) 限流：同一 IP 24 小时内最多 5 次申请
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

    // 2) 用户名 & 昵称是否已被占用（不区分大小写）
    const availRes = await sb(url, key, `/rest/v1/profiles?username=ilike.${encodeURIComponent(username)}&select=id&limit=1`, { method: 'GET' });
    const existing = await availRes.json();
    if (Array.isArray(existing) && existing.length > 0) {
      return json({ ok: false, error: '这个用户名已经被占用了，换一个试试' }, 409);
    }
    const nameRes = await sb(url, key, `/rest/v1/profiles?display_name=ilike.${encodeURIComponent(displayName)}&select=id&limit=1`, { method: 'GET' });
    const sameName = await nameRes.json();
    if (Array.isArray(sameName) && sameName.length > 0) {
      return json({ ok: false, error: '这个昵称已经被别人用了，换一个试试' }, 409);
    }

    // 3) 记录一次尝试（apply_attempts 24h 计数 + auth_rate_limits 15 分钟登录/注册合并计数）
    await sb(url, key, '/rest/v1/apply_attempts', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ ip }),
    });
    await sb(url, key, '/rest/v1/auth_rate_limits', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ ip, action: 'apply' }),
    }).catch(() => {});

    // 4) 创建 auth 用户（合成邮箱 + 待审核标记；profile 与 profile_private 由数据库触发器自动创建）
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
          class_name: className,
          student_no: studentNo,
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
        return json({ ok: false, error: '用户名或昵称已经被占用了，换一个试试' }, 409);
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
