// 线上回归：对真实 Supabase + CF Pages 走一遍注册/发帖/匿名/投票/评论/点赞/敏感词/私信/举报/上传/免邮箱申请与审批，最后清理测试数据。
// 用法：set -a; source .dev.vars; set +a; SITE_URL=https://yhbbs.pages.dev node scripts/live-smoke.mjs
// 注意：会创建以 smk_ 开头的测试账号并在结束时删除；不要在生产已有人使用时跑。

const SB = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const ANON = process.env.SUPABASE_ANON_KEY || '';
const SVC = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SITE = (process.env.SITE_URL || 'https://yhbbs.pages.dev').replace(/\/$/, '');
const SB_PAT = process.env.SB_PAT || '';
const SB_REF = process.env.SB_REF || '';
const TS_TOKEN = process.env.TURNSTILE_BYPASS_TOKEN || '';
if (!SB || !ANON || !SVC) { console.error('缺少 SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }

// 启用 Supabase Auth 人机验证后，脚本自己用 Management API 临时关/开（需要 SB_PAT + SB_REF）
async function setAuthCaptcha(enabled) {
  if (!SB_PAT || !SB_REF) return false;
  try {
    const r = await fetch(`https://api.supabase.com/v1/projects/${SB_REF}/config/auth`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + SB_PAT, 'Content-Type': 'application/json' },
      body: JSON.stringify({ security_captcha_enabled: enabled }),
    });
    return r.ok;
  } catch { return false; }
}

const suffix = Date.now().toString(36).slice(-4);
const U = { admin: `smk${suffix}a`, user: `smk${suffix}b`, apply: `smk${suffix}c`, reject: `smk${suffix}d` };
const PW = 'smoke-pass-123456';
const created = [];
const results = [];
let failed = 0;

function check(name, cond, detail) {
  if (cond) { results.push(`PASS  ${name}`); return true; }
  failed += 1;
  results.push(`FAIL  ${name}${detail ? ' :: ' + String(detail).slice(0, 300) : ''}`);
  return false;
}

async function req(method, url, { token, apikey = ANON, body, headers = {}, raw = false } = {}) {
  const h = { apikey, ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers: h, body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)) });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, json, text };
}

const rest = (path, opts = {}) => req(opts.method || 'GET', `${SB}/rest/v1/${path}`, opts);
const auth = (path, opts = {}) => req(opts.method || 'GET', `${SB}/auth/v1/${path}`, opts);

async function signUp(username, email) {
  const r = await auth('signup', {
    method: 'POST',
    body: { email, password: PW, data: { username, display_name: username } },
  });
  const token = r.json?.access_token;
  const id = r.json?.user?.id;
  if (id) created.push(id);
  return { token, id, status: r.status, text: r.text };
}

async function deleteUser(id) {
  if (!id) return;
  const r = await req('DELETE', `${SB}/auth/v1/admin/users/${id}`, { token: SVC, apikey: SVC });
  if (![200, 204, 404].includes(r.status)) console.error('deleteUser failed', id, r.status, r.text.slice(0, 200));
}

let captchaToggled = false;
let addedWord = false;
try {
  /* 0. site + functions basics */
  captchaToggled = await setAuthCaptcha(false); // 登录/注册的人机验证由 Supabase 校验，脚本测试期间临时关闭
  await rest('auth_rate_limits?id=gt.0', { method: 'DELETE', token: SVC, apikey: SVC }); // 清空登录/注册限流记录
  // 站长可能在后台改过敏感词：测试前确保 '代考' 在列表里（用 service_role 临时加，结束时删掉）
  {
    const ex = await rest('sensitive_words?word=eq.' + encodeURIComponent('代考') + '&select=id', { token: SVC, apikey: SVC });
    if (!(ex.json || []).length) {
      const r = await rest('sensitive_words', { method: 'POST', token: SVC, apikey: SVC, headers: { Prefer: 'return=minimal' }, body: { word: '代考' } });
      addedWord = r.status < 300;
    }
  }
  if (!captchaToggled && (SB_PAT || SB_REF)) console.log('note: could not toggle auth captcha; signup/login may be blocked');
  {
    const r = await req('GET', `${SITE}/`, { apikey: '' });
    check('site / returns 200 with title', r.status === 200 && r.text.includes('英华小论坛'), `HTTP ${r.status}`);
    const f = await req('POST', `${SITE}/api/apply`, { apikey: '', body: {} });
    check('/api/apply rejects empty body with 400', f.status === 400 && f.json && f.json.ok === false, `HTTP ${f.status} ${f.text.slice(0, 120)}`);
    const rv = await req('POST', `${SITE}/api/review`, { apikey: '', body: {} });
    check('/api/review requires auth (401)', rv.status === 401, `HTTP ${rv.status}`);
    const vt = await req('POST', `${SITE}/api/verify-turnstile`, { apikey: '', body: { token: 'fake-token-123' } });
    check('/api/verify-turnstile rejects fake token', vt.status === 403 || vt.status === 400, `HTTP ${vt.status} ${vt.text.slice(0, 100)}`);
    if (TS_TOKEN) {
      const vok = await req('POST', `${SITE}/api/verify-turnstile`, { apikey: '', body: { token: TS_TOKEN } });
      check('/api/verify-turnstile accepts smoke bypass token', vok.status === 200 && vok.json?.ok === true, `HTTP ${vok.status} ${vok.text.slice(0, 100)}`);
    }
  }

  /* 1. signup admin (first user → admin) + regular user */
  const A = await signUp(U.admin, `${U.admin}@example.com`);
  check('signup admin returns session', !!A.token && !!A.id, `status ${A.status} ${A.text.slice(0, 200)}`);
  if (!A.token) throw new Error('cannot continue without admin session');
  const B = await signUp(U.user, `${U.user}@example.com`);
  check('signup user returns session', !!B.token && !!B.id, `status ${B.status} ${B.text.slice(0, 200)}`);
  if (!B.token) throw new Error('cannot continue without user session');

  {
    const pa = await rest(`profiles?username=eq.${U.admin}&select=username,role,approved`);
    if (pa.json?.[0]?.role === 'admin') {
      check('first signup is admin & approved', pa.json?.[0]?.approved === true, JSON.stringify(pa.json));
    } else {
      // 站点已经有别的管理员（真实站长）时，用 service_role 把本次测试账号临时提成 admin，结束时随账号一起删除
      await rest(`profiles?id=eq.${A.id}`, {
        method: 'PATCH', token: SVC, apikey: SVC,
        headers: { Prefer: 'return=minimal' }, body: { role: 'admin' },
      });
      const again = await rest(`profiles?username=eq.${U.admin}&select=role,approved`);
      check('smoke admin ready (promoted via service_role; site already has an admin)', again.json?.[0]?.role === 'admin' && again.json?.[0]?.approved === true, JSON.stringify(again.json));
    }
    const pb = await rest(`profiles?username=eq.${U.user}&select=username,role,approved`);
    check('second signup is regular user', pb.json?.[0]?.role === 'user' && pb.json?.[0]?.approved === true, JSON.stringify(pb.json));
  }

  /* 2. boards */
  const boards = (await rest('boards?select=id,slug,kind')).json || [];
  const campus = boards.find((b) => b.slug === 'campus-life');
  const confession = boards.find((b) => b.slug === 'confession');
  check('seed boards present on live', !!campus && !!confession, JSON.stringify(boards));

  /* 3. user creates post; anon reads feed */
  const postCreate = await rest('posts', {
    method: 'POST', token: B.token,
    headers: { Prefer: 'return=representation' },
    body: { board_id: campus.id, author_id: B.id, title: 'Smoke 帖子', content: '线上回归测试内容', images: [] },
  });
  const post = postCreate.json?.[0];
  check('user can create post', postCreate.status === 201 && !!post?.id, `${postCreate.status} ${postCreate.text.slice(0, 200)}`);

  {
    const feed = await rest(`post_feed?id=eq.${post.id}&select=id,author_name,author_username,status`);
    check('anon reads post from feed with author_name', feed.json?.[0]?.author_username === U.user, JSON.stringify(feed.json));
  }

  /* 4. anonymous confession post masking */
  const anonCreate = await rest('posts', {
    method: 'POST', token: B.token, headers: { Prefer: 'return=representation' },
    body: { board_id: confession.id, author_id: B.id, content: '匿名表白测试', is_anonymous: true },
  });
  const anonPost = anonCreate.json?.[0];
  {
    const asAnon = await rest(`post_feed?id=eq.${anonPost.id}&select=author_id,author_username,author_name`);
    const asOwner = await rest(`post_feed?id=eq.${anonPost.id}&select=author_id,author_username`, { token: B.token });
    const asAdmin = await rest(`post_feed?id=eq.${anonPost.id}&select=author_username`, { token: A.token });
    const row = asAnon.json?.[0] || {};
    check('anonymous post masked for anon (null author + alias)',
      row.author_id === null && row.author_username === null && /^匿名同学 #/.test(row.author_name || ''), JSON.stringify(row));
    check('anonymous post visible to owner and admin', asOwner.json?.[0]?.author_username === U.user && asAdmin.json?.[0]?.author_username === U.user,
      JSON.stringify({ owner: asOwner.json, admin: asAdmin.json }));
  }

  /* 5. poll create + vote + change + aggregate */
  const pollPost = (await rest('posts', {
    method: 'POST', token: B.token, headers: { Prefer: 'return=representation' },
    body: { board_id: campus.id, author_id: B.id, content: '投票测试' },
  })).json?.[0];
  const opt1 = (await rest('poll_options', { method: 'POST', token: B.token, headers: { Prefer: 'return=representation' }, body: { post_id: pollPost.id, text: '选项A', ord: 0 } })).json?.[0];
  const opt2 = (await rest('poll_options', { method: 'POST', token: B.token, headers: { Prefer: 'return=representation' }, body: { post_id: pollPost.id, text: '选项B', ord: 1 } })).json?.[0];
  await rest('rpc/vote_poll', { method: 'POST', token: A.token, body: { p_post_id: pollPost.id, p_option_id: opt1.id } });
  await rest('rpc/vote_poll', { method: 'POST', token: B.token, body: { p_post_id: pollPost.id, p_option_id: opt2.id } });
  {
    const p = await rest('rpc/get_poll', { method: 'POST', token: A.token, body: { p_post_id: pollPost.id } });
    const rows = p.json || [];
    check('poll: two options, 1 vote each, mine flags correct',
      rows.length === 2 && rows[0].votes === 1 && rows[1].votes === 1 && rows[0].mine === true && rows[1].mine === false,
      JSON.stringify(rows));
  }

  /* 6. comment + like + counters */
  const comment = (await rest('comments', {
    method: 'POST', token: A.token, headers: { Prefer: 'return=representation' },
    body: { post_id: post.id, author_id: A.id, content: '沙发' },
  })).json?.[0];
  await rest('post_likes', { method: 'POST', token: A.token, headers: { Prefer: 'return=minimal' }, body: { post_id: post.id, user_id: A.id } });
  {
    const row = (await rest(`post_feed?id=eq.${post.id}&select=like_count,comment_count`)).json?.[0];
    check('counters synced after comment + like', row?.like_count === 1 && row?.comment_count === 1, JSON.stringify(row));
    const cfeed = (await rest(`comment_feed?post_id=eq.${post.id}&select=content,author_name`)).json?.[0];
    check('comment visible in comment_feed', cfeed?.content === '沙发', JSON.stringify(cfeed));
  }

  /* 7. sensitive word block */
  {
    const bad = await rest('posts', { method: 'POST', token: B.token, body: { board_id: campus.id, author_id: B.id, content: '有人代考吗' } });
    const msg = bad.json?.message || bad.text || '';
    check('sensitive word rejected by trigger', bad.status >= 400 && msg.includes('敏感词'), `${bad.status} ${msg.slice(0, 120)}`);
  }

  /* 8. messages + unread */
  await rest('messages', { method: 'POST', token: B.token, headers: { Prefer: 'return=minimal' }, body: { sender_id: B.id, receiver_id: A.id, content: '你好，这是私信测试' } });
  {
    const conv = await rest('rpc/get_my_conversations', { method: 'POST', token: A.token, body: {} });
    const unread = await rest('rpc/get_unread_count', { method: 'POST', token: A.token, body: {} });
    const c = conv.json?.[0] || {};
    check('conversation list + unread for receiver', c.peer_username === U.user && c.unread >= 1 && c.last_content === '你好，这是私信测试' && (unread.json ?? 0) >= 1,
      JSON.stringify({ conv: conv.json, unread: unread.json }));
  }

  /* 9. report + admin resolve */
  const rep = (await rest('reports', {
    method: 'POST', token: B.token, headers: { Prefer: 'return=representation' },
    body: { target_type: 'comment', target_id: comment.id, reporter_id: B.id, reason: '辱骂 / 人身攻击', detail: '测试举报' },
  })).json?.[0];
  {
    const seenB = await rest(`reports?id=eq.${rep.id}&select=id`, { token: B.token });
    const seenA = await rest(`reports?id=eq.${rep.id}&select=id,status`, { token: A.token });
    check('reporter sees own report, admin sees all', seenB.json?.length === 1 && seenA.json?.length === 1, JSON.stringify({ b: seenB.json, a: seenA.json }));
    await rest(`reports?id=eq.${rep.id}`, { method: 'PATCH', token: A.token, headers: { Prefer: 'return=minimal' }, body: { status: 'resolved', handled_by: A.id, handled_at: new Date().toISOString() } });
    const stats = await rest('rpc/admin_stats', { method: 'POST', token: A.token, body: {} });
    check('admin_stats returns json', typeof stats.json?.users === 'number' && typeof stats.json?.posts === 'number', JSON.stringify(stats.json));
  }

  /* 10. storage upload + public read + delete */
  {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const path = `${B.id}/smoke.png`;
    const up = await req('POST', `${SB}/storage/v1/object/media/${path}`, {
      token: B.token, raw: true, body: png,
      headers: { 'Content-Type': 'image/png', 'x-upsert': 'true' },
    });
    const pub = await req('GET', `${SB}/storage/v1/object/public/media/${path}`, { apikey: '' });
    check('storage upload + public read', up.status === 200 && pub.status === 200, `up ${up.status} ${up.text.slice(0, 120)} pub ${pub.status}`);
    await req('DELETE', `${SB}/storage/v1/object/media/${path}`, { token: B.token, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [path] }) });
  }

  /* 11. noemail apply → pending blocked → non-admin review denied → admin approve → can post */
  // 清掉历史限流记录，避免重复跑脚本触发「同一 IP 24h 限 5 次」（仅 service_role 可做）
  await rest('apply_attempts?id=gt.0', { method: 'DELETE', token: SVC, apikey: SVC });
  const ap = await req('POST', `${SITE}/api/apply`, { apikey: '', body: { username: U.apply, password: PW, display_name: '申请测试', class_name: '高二(1)班', student_no: '20260901', note: '测试申请', turnstile_token: TS_TOKEN } });
  check('/api/apply creates pending application', ap.status === 200 && ap.json?.ok === true, `${ap.status} ${ap.text.slice(0, 200)}`);
  {
    const tokenResp = await auth('token?grant_type=password', { method: 'POST', body: { email: `${U.apply}@noemail.yinghua.local`, password: PW } });
    const applyToken = tokenResp.json?.access_token;
    const applyId = tokenResp.json?.user?.id;
    if (applyId) created.push(applyId);
    check('pending noemail account can sign in', !!applyToken, `${tokenResp.status} ${tokenResp.text.slice(0, 160)}`);
    if (applyToken) {
      const blocked = await rest('posts', { method: 'POST', token: applyToken, body: { board_id: campus.id, author_id: applyId, content: '待审核发帖' } });
      check('pending account blocked from posting (RLS)', blocked.status >= 400, `${blocked.status} ${blocked.text.slice(0, 120)}`);

      const denied = await req('POST', `${SITE}/api/review`, { apikey: '', token: B.token, body: { user_id: applyId, action: 'approve' } });
      check('non-admin /api/review denied (403)', denied.status === 403, `${denied.status} ${denied.text.slice(0, 120)}`);

      const approved = await req('POST', `${SITE}/api/review`, { apikey: '', token: A.token, body: { user_id: applyId, action: 'approve' } });
      check('admin /api/review approve ok', approved.status === 200 && approved.json?.ok === true, `${approved.status} ${approved.text.slice(0, 160)}`);
      const after = await rest('posts', { method: 'POST', token: applyToken, body: { board_id: campus.id, author_id: applyId, content: '审核通过后发帖' } });
      check('approved noemail account can post', after.status === 201, `${after.status} ${after.text.slice(0, 160)}`);
      const pv = await rest(`profile_private?id=eq.${applyId}&select=class_name,student_no`, { token: applyToken });
      check('apply saved class/student privately', pv.json?.[0]?.class_name === '高二(1)班' && pv.json?.[0]?.student_no === '20260901', JSON.stringify(pv.json));
    }
  }

  /* 12. reject flow deletes the user */
  {
    const ap2 = await req('POST', `${SITE}/api/apply`, { apikey: '', body: { username: U.reject, password: PW, display_name: '拒绝测试', class_name: '高二(2)班', student_no: '20260902', note: '拒绝测试', turnstile_token: TS_TOKEN } });
    check('second apply ok', ap2.status === 200 && ap2.json?.ok === true, `${ap2.status} ${ap2.text.slice(0, 160)}`);
    const prof = (await rest(`profiles?username=eq.${U.reject}&select=id,approved`)).json?.[0];
    if (prof) {
      created.push(prof.id);
      const rej = await req('POST', `${SITE}/api/review`, { apikey: '', token: A.token, body: { user_id: prof.id, action: 'reject' } });
      check('admin reject deletes user', rej.status === 200 && rej.json?.ok === true, `${rej.status} ${rej.text.slice(0, 160)}`);
      const login2 = await auth('token?grant_type=password', { method: 'POST', body: { email: `${U.reject}@noemail.yinghua.local`, password: PW } });
      check('rejected user can no longer log in', login2.status >= 400, `HTTP ${login2.status}`);
    } else {
      check('rejected user profile exists before reject', false, 'profile not found after apply');
    }
  }
  /* 14. security hardening: profiles column whitelist / admin_profiles / anon surface */
  {
    const priv = await rest('profiles?select=apply_note&limit=1');
    check('anon cannot read profiles.apply_note (column revoked)', priv.status === 401 || priv.status === 403, `HTTP ${priv.status} ${priv.text.slice(0, 80)}`);
    const pubp = await rest('profiles?select=username,display_name,role,is_owner&limit=1');
    check('anon can read public profile columns', pubp.status === 200, `HTTP ${pubp.status}`);
    const mine = await rest('rpc/get_my_profile', { method: 'POST', token: B.token, body: {} });
    check('get_my_profile returns own full profile', mine.status === 200 && mine.json?.username === U.user, `HTTP ${mine.status} ${mine.text.slice(0, 80)}`);
    const apBob = await rest('admin_profiles?select=id', { token: B.token });
    check('admin_profiles hidden from regular user', apBob.status === 200 && Array.isArray(apBob.json) && apBob.json.length === 0, `${apBob.status} ${apBob.text.slice(0, 80)}`);
    const apAdmin = await rest('admin_profiles?select=id,class_name&limit=5', { token: A.token });
    check('admin_profiles visible to admin', apAdmin.status === 200 && Array.isArray(apAdmin.json) && apAdmin.json.length >= 1, `${apAdmin.status} ${apAdmin.text.slice(0, 80)}`);
    const sw = await rest('sensitive_words?select=word&limit=1');
    check('anon cannot read sensitive_words', sw.status === 401 || sw.status === 403, `HTTP ${sw.status}`);
    const su = await rest('site_settings?select=updated_by&limit=1');
    check('anon cannot read site_settings.updated_by', su.status === 401 || su.status === 403, `HTTP ${su.status}`);
    const sv = await rest('site_settings?select=key,value');
    check('anon can read site_settings key/value', sv.status === 200 && Array.isArray(sv.json), `HTTP ${sv.status}`);
    const nt = await rest('site_settings?key=eq.notice&select=value');
    check('notice popup setting readable & object', nt.status === 200 && nt.json?.[0]?.value && typeof nt.json[0].value === 'object', `${nt.status} ${nt.text.slice(0, 80)}`);
    const ns = await rest('rpc/admin_save_settings', { method: 'POST', token: B.token, body: { p_rows: [{ key: 'home_tagline', value: 'hack' }] } });
    check('non-admin cannot save site settings (RPC)', ns.status >= 400, `HTTP ${ns.status} ${ns.text.slice(0, 80)}`);
    const list = await req('POST', `${SB}/storage/v1/object/list/media`, { apikey: ANON, token: ANON, body: { prefix: '', limit: 10 } });
    check('anon storage list returns nothing', (list.status === 200 && Array.isArray(list.json) && list.json.length === 0) || list.status === 403, `${list.status} ${list.text.slice(0, 80)}`);
  }

  /* 13. IP 限流：15 分钟内登录/注册合计最多 3 次，第 4 次 429 */
  {
    await rest('auth_rate_limits?id=gt.0', { method: 'DELETE', token: SVC, apikey: SVC });
    const codes = [];
    for (let i = 0; i < 4; i++) {
      const r = await req('POST', `${SITE}/api/auth-rate`, { apikey: '', body: { action: i % 2 ? 'register' : 'login' } });
      codes.push(r.status);
    }
    check('auth-rate allows 3 then 429 on 4th', JSON.stringify(codes) === '[200,200,200,429]', JSON.stringify(codes));
    await rest('auth_rate_limits?id=gt.0', { method: 'DELETE', token: SVC, apikey: SVC });
  }
} catch (e) {
  failed += 1;
  results.push(`FATAL ${e.stack || e}`);
} finally {
  if (captchaToggled) await setAuthCaptcha(true); // 恢复 Supabase Auth 人机验证
  if (addedWord) await rest('sensitive_words?word=eq.' + encodeURIComponent('代考'), { method: 'DELETE', token: SVC, apikey: SVC });
  await rest('auth_rate_limits?id=gt.0', { method: 'DELETE', token: SVC, apikey: SVC }).catch(() => {});
  // 清理测试数据：删除创建的 auth 用户（profile/帖子/评论/私信/点赞随之级联删除）
  for (const id of [...new Set(created)]) await deleteUser(id);
  const leftover = await rest('profiles?username=like.smk*&select=username');
  const posts = await rest('posts?select=id');
  results.push(`cleanup: remaining smoke profiles=${leftover.json?.length ?? '?'}, remaining posts=${posts.json?.length ?? '?'}`);
  console.log(results.join('\n'));
  console.log(`\n${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}