// 管理后台（仅管理员）：概览 / 举报 / 帖子 / 评论 / 免邮箱申请 / 用户 / 敏感词 / 板块 / 站点设置 / 操作记录
import {
  sb, CONFIG, boot, qs, esc, icon, toast, emptyHtml, loadingHtml,
  fmtTime, fmtDateTime, fmtDate, isAdmin, openModal, closeModal, confirmDialog,
  renderTurnstile, resetTurnstile, countUp, uploadMedia,
} from './core.js';

boot('admin', async (ctx) => {
  const root = qs('#admin-root');
  // 未登录 / 非管理员：不显示任何后台内容，直接回广场
  if (!isAdmin(ctx)) { location.replace('/'); return; }

  // 人机验证门禁：每次进入后台都要通过一次 Cloudflare Turnstile
  if (CONFIG.TURNSTILE_SITE_KEY) {
    root.innerHTML = `
      <div class="card card-pad gate-card" id="admin-gate">
        <div class="gate-crest"><img src="/assets/img/crest.png" alt=""></div>
        <h2 class="card-title" style="text-align:center">进入管理后台前请完成人机验证</h2>
        <div class="turnstile-box" id="admin-turnstile"></div>
        <div class="form-error" id="admin-gate-error" style="text-align:center;min-height:20px"></div>
        <div class="row" style="justify-content:center;margin-top:4px">
          <a class="btn btn-ghost btn-sm" href="/">回广场</a>
        </div>
      </div>`;
    let gateWidget = null;
    try {
      gateWidget = await renderTurnstile(qs('#admin-turnstile'), {
        onToken: async (token) => {
          const errEl = qs('#admin-gate-error');
          if (errEl) errEl.textContent = '';
          try {
            const res = await fetch('/api/verify-turnstile', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token }),
            });
            let data = null;
            try { data = await res.json(); } catch { /* ignore */ }
            if (!res.ok || !data || !data.ok) {
              if (errEl) errEl.textContent = (data && data.error) || '人机验证未通过，请重试';
              resetTurnstile(gateWidget);
              return;
            }
            await startPanel();
          } catch {
            if (errEl) errEl.textContent = '验证服务暂时不可用，请稍后再试';
            resetTurnstile(gateWidget);
          }
        },
        onExpire: () => {
          const errEl = qs('#admin-gate-error');
          if (errEl) errEl.textContent = '';
        },
      });
    } catch (e) {
      const errEl = qs('#admin-gate-error');
      if (errEl) errEl.textContent = e.message || '人机验证加载失败，请刷新重试';
    }
    return;
  }

  await startPanel();

  async function startPanel() {
  const TABS = [
    ['overview', '概览'],
    ['reports', '举报'],
    ['posts', '帖子'],
    ['comments', '评论'],
    ['apps', '免邮箱申请'],
    ['users', '用户'],
    ['words', '敏感词'],
    ['boards', '板块'],
    ['settings', '站点设置'],
    ['logs', '操作记录'],
  ];
  let current = 'overview';

  root.innerHTML = `
    <div class="admin-tabs" id="admin-tabs">
      ${TABS.map(([k, label]) => `<button class="admin-tab${k === current ? ' is-active' : ''}" type="button" data-tab="${k}">${label}</button>`).join('')}
    </div>
    <div class="card admin-panel" id="admin-panel">${loadingHtml()}</div>`;
  const panel = qs('#admin-panel');

  async function adminLog(action, detail = '') {
    try {
      await sb.from('admin_logs').insert({ actor_id: ctx.user.id, action: String(action).slice(0, 40), detail: String(detail).slice(0, 300) });
    } catch { /* 记录失败不影响操作 */ }
  }

  qs('#admin-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    current = btn.dataset.tab;
    qs('#admin-tabs').querySelectorAll('.admin-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderTab();
  });

  const renderers = {
    overview: renderOverview,
    reports: renderReports,
    posts: renderPosts,
    comments: renderComments,
    apps: renderApps,
    users: renderUsers,
    words: renderWords,
    boards: renderBoards,
    settings: renderSettings,
    logs: renderLogs,
  };

  async function renderTab() {
    panel.innerHTML = loadingHtml();
    try {
      await renderers[current]();
    } catch (e) {
      console.error(e);
      panel.innerHTML = emptyHtml('加载失败', e?.message || '请稍后再试');
    }
  }

  /* ---------------- 概览 ---------------- */
  async function renderOverview() {
    const { data, error } = await sb.rpc('admin_stats');
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }
    const items = [
      ['用户总数', data.users],
      ['已发布帖子', data.posts],
      ['已发布评论', data.comments],
      ['待处理举报', data.open_reports],
      ['待审核申请', data.pending_apps],
      ['私信总数', data.messages],
      ['已移除帖子', data.removed_posts],
      ['已移除评论', data.removed_comments],
      ['封禁中的用户', data.banned_users],
      ['敏感词', data.sensitive_words],
    ];
    panel.innerHTML = `<h2 class="card-title">数据概览</h2>
      <div class="kv-grid">
        ${items.map(([k, v]) => `<div class="kv"><b>${v ?? 0}</b><span>${esc(k)}</span></div>`).join('')}
      </div>
      <div class="banner" style="margin-top:16px">${icon('shield')}<div>管理后台仅管理员可见：未登录或其他账号访问 /admin 会自动跳回广场。匿名帖在后台会显示真实作者，班级/学号只有管理员能看到，仅用于管理，不要外传。</div></div>`;
    panel.querySelectorAll('.kv b').forEach((b) => countUp(b, Number(b.textContent) || 0));
  }

  /* ---------------- 举报 ---------------- */
  async function renderReports() {
    const { data: reports, error } = await sb.from('reports')
      .select('*, reporter:profiles!reports_reporter_id_fkey(username, display_name)')
      .order('created_at', { ascending: false }).limit(100);
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }
    if (!reports || !reports.length) {
      panel.innerHTML = `<h2 class="card-title">举报</h2>${emptyHtml('暂时没有举报', '有同学举报时会出现在这里')}`;
      return;
    }

    const idsBy = (type) => [...new Set(reports.filter((r) => r.target_type === type).map((r) => r.target_id))];
    const postIds = idsBy('post');
    const commentIds = idsBy('comment');
    const userIds = idsBy('user');
    const msgIds = idsBy('message');
    const maps = { post: new Map(), comment: new Map(), user: new Map(), message: new Map() };

    if (postIds.length) {
      const { data } = await sb.from('posts').select('id,title,content,status').in('id', postIds);
      (data || []).forEach((p) => maps.post.set(p.id, p));
    }
    if (commentIds.length) {
      const { data } = await sb.from('comments').select('id,post_id,content,status').in('id', commentIds);
      (data || []).forEach((c) => maps.comment.set(c.id, c));
    }
    if (userIds.length) {
      const { data } = await sb.from('profiles').select('id,username,display_name,role').in('id', userIds);
      (data || []).forEach((u) => maps.user.set(u.id, u));
    }
    if (msgIds.length) {
      const { data } = await sb.from('messages').select('id,sender_id,receiver_id,content').in('id', msgIds);
      (data || []).forEach((m) => maps.message.set(m.id, m));
      const senderIds = [...new Set((data || []).map((m) => m.sender_id))];
      if (senderIds.length) {
        const { data: users } = await sb.from('profiles').select('id,username,display_name').in('id', senderIds);
        (users || []).forEach((u) => maps.user.set(u.id, u));
      }
    }

    function targetPreview(r) {
      if (r.target_type === 'post') {
        const p = maps.post.get(r.target_id);
        if (!p) return '<span class="muted">帖子已不存在</span>';
        return `<a href="/post.html?id=${esc(p.id)}" target="_blank" rel="noopener"><b>${esc(p.title || '（无标题）')}</b></a>
          <div class="small muted clip">${esc(String(p.content || '').slice(0, 60))}</div>
          ${p.status === 'removed' ? '<span class="badge badge-bad">已移除</span>' : ''}`;
      }
      if (r.target_type === 'comment') {
        const c = maps.comment.get(r.target_id);
        if (!c) return '<span class="muted">评论已不存在</span>';
        return `<a href="/post.html?id=${esc(c.post_id)}#comments" target="_blank" rel="noopener">${esc(String(c.content || '').slice(0, 60))}</a>
          ${c.status === 'removed' ? ' <span class="badge badge-bad">已删除</span>' : ''}`;
      }
      if (r.target_type === 'user') {
        const u = maps.user.get(r.target_id);
        if (!u) return '<span class="muted">用户不存在</span>';
        return `<a href="/user.html?username=${encodeURIComponent(u.username)}" target="_blank" rel="noopener">@${esc(u.username)}</a>`;
      }
      const m = maps.message.get(r.target_id);
      if (!m) return '<span class="muted">私信已不存在</span>';
      const sender = maps.user.get(m.sender_id);
      return `私信：${esc(String(m.content || '').slice(0, 80))}${sender ? ` <span class="small muted">（来自 @${esc(sender.username)}）</span>` : ''}`;
    }

    function targetAction(r) {
      if (r.status !== 'open') return '';
      if (r.target_type === 'post') return `<button class="btn btn-danger btn-sm" type="button" data-remove-post="${esc(r.target_id)}">删除帖子</button>`;
      if (r.target_type === 'comment') return `<button class="btn btn-danger btn-sm" type="button" data-remove-comment="${esc(r.target_id)}">删除评论</button>`;
      if (r.target_type === 'user') {
        const u = maps.user.get(r.target_id);
        return u ? `<a class="btn btn-ghost btn-sm" href="/user.html?username=${encodeURIComponent(u.username)}" target="_blank" rel="noopener">查看用户</a>` : '';
      }
      return '';
    }

    const statusLabel = {
      open: '<span class="badge badge-warn">待处理</span>',
      resolved: '<span class="badge badge-ok">已处理</span>',
      dismissed: '<span class="badge">已忽略</span>',
    };

    panel.innerHTML = `<h2 class="card-title">举报 <span class="muted small">（最近 100 条）</span></h2>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>内容</th><th>原因</th><th>举报人</th><th>时间</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>
          ${reports.map((r) => `<tr>
            <td style="max-width:320px">${targetPreview(r)}</td>
            <td>${esc(r.reason)}${r.detail ? `<div class="small muted">${esc(r.detail)}</div>` : ''}</td>
            <td class="nowrap">${r.reporter ? `@${esc(r.reporter.username)}` : '-'}</td>
            <td class="nowrap">${esc(fmtTime(r.created_at))}</td>
            <td>${statusLabel[r.status] || esc(r.status)}</td>
            <td><div class="actions">
              ${targetAction(r)}
              ${r.status === 'open' ? `<button class="btn btn-ghost btn-sm" type="button" data-resolve="${esc(r.id)}">标记已处理</button>
                <button class="btn btn-ghost btn-sm" type="button" data-dismiss="${esc(r.id)}">忽略</button>` : ''}
            </div></td>
          </tr>`).join('')}
        </tbody>
      </table></div>`;

    panel.querySelectorAll('[data-remove-post]').forEach((btn) => btn.addEventListener('click', async () => {
      btn.disabled = true;
      const { error: e } = await sb.from('posts').update({ status: 'removed' }).eq('id', btn.dataset.removePost);
      btn.disabled = false;
      if (e) return toast(e.message, 'error');
      toast('帖子已删除', 'ok');
      await adminLog('删除帖子', '举报处理 · 帖子 ' + String(btn.dataset.removePost).slice(0, 8));
      renderTab();
    }));
    panel.querySelectorAll('[data-remove-comment]').forEach((btn) => btn.addEventListener('click', async () => {
      btn.disabled = true;
      const { error: e } = await sb.from('comments').update({ status: 'removed' }).eq('id', btn.dataset.removeComment);
      btn.disabled = false;
      if (e) return toast(e.message, 'error');
      toast('评论已删除', 'ok');
      await adminLog('删除评论', '举报处理 · 评论 ' + String(btn.dataset.removeComment).slice(0, 8));
      renderTab();
    }));
    panel.querySelectorAll('[data-resolve]').forEach((btn) => btn.addEventListener('click', async () => {
      const { error: e } = await sb.from('reports')
        .update({ status: 'resolved', handled_by: ctx.user.id, handled_at: new Date().toISOString() })
        .eq('id', btn.dataset.resolve);
      if (e) return toast(e.message, 'error');
      toast('已标记处理', 'ok');
      await adminLog('处理举报', '标记已处理 · ' + String(btn.dataset.resolve).slice(0, 8));
      renderTab();
    }));
    panel.querySelectorAll('[data-dismiss]').forEach((btn) => btn.addEventListener('click', async () => {
      const { error: e } = await sb.from('reports')
        .update({ status: 'dismissed', handled_by: ctx.user.id, handled_at: new Date().toISOString() })
        .eq('id', btn.dataset.dismiss);
      if (e) return toast(e.message, 'error');
      toast('已忽略', 'ok');
      await adminLog('处理举报', '忽略 · ' + String(btn.dataset.dismiss).slice(0, 8));
      renderTab();
    }));
  }

  /* ---------------- 帖子 ---------------- */
  async function renderPosts() {
    const { data: posts, error } = await sb.from('posts')
      .select('id,title,content,status,is_pinned,is_anonymous,like_count,comment_count,created_at,board:boards(name),author:profiles!posts_author_id_fkey(username,display_name)')
      .order('created_at', { ascending: false }).limit(100);
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }

    panel.innerHTML = `<h2 class="card-title">帖子管理 <span class="muted small">（最近 100 条，含已移除）</span></h2>
      <div class="admin-toolbar"><input class="input input-sm" id="post-filter" placeholder="筛选：标题 / 作者 / 板块"></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>帖子</th><th>板块</th><th>作者</th><th>数据</th><th>状态</th><th>操作</th></tr></thead>
        <tbody id="post-rows"></tbody>
      </table></div>`;
    const tbody = qs('#post-rows');

    function draw(filter = '') {
      const f = filter.trim().toLowerCase();
      const list = (posts || []).filter((p) => !f || [p.title, p.content, p.author?.username, p.author?.display_name, p.board?.name]
        .join(' ').toLowerCase().includes(f));
      tbody.innerHTML = list.length ? list.map((p) => `<tr>
        <td style="max-width:320px">
          <a href="/post.html?id=${esc(p.id)}" target="_blank" rel="noopener"><b>${esc(p.title || '（无标题）')}</b></a>
          <div class="small muted clip">${esc(String(p.content || '').slice(0, 70))}</div>
          ${p.is_anonymous ? '<span class="badge badge-warn">匿名帖</span>' : ''}${p.is_pinned ? '<span class="badge badge-accent">置顶</span>' : ''}
        </td>
        <td class="nowrap">${esc(p.board?.name || '')}</td>
        <td class="nowrap">${p.author ? `<a href="/user.html?username=${encodeURIComponent(p.author.username)}" target="_blank" rel="noopener">@${esc(p.author.username)}</a>` : '-'}</td>
        <td class="nowrap small">${p.like_count} 赞 · ${p.comment_count} 评</td>
        <td>${p.status === 'published' ? '<span class="badge badge-ok">正常</span>' : '<span class="badge badge-bad">已移除</span>'}</td>
        <td><div class="actions">
          ${p.status === 'published'
            ? `<button class="btn btn-danger btn-sm" type="button" data-status="${esc(p.id)}" data-to="removed">移除</button>`
            : `<button class="btn btn-ghost btn-sm" type="button" data-status="${esc(p.id)}" data-to="published">恢复</button>`}
          <button class="btn btn-ghost btn-sm" type="button" data-pin="${esc(p.id)}" data-val="${p.is_pinned ? 'false' : 'true'}">${p.is_pinned ? '取消置顶' : '置顶'}</button>
          <a class="btn btn-ghost btn-sm" href="/post.html?id=${esc(p.id)}" target="_blank" rel="noopener">查看</a>
        </div></td>
      </tr>`).join('') : '<tr><td colspan="6" class="muted" style="text-align:center;padding:24px">没有匹配的帖子</td></tr>';

      tbody.querySelectorAll('[data-status]').forEach((btn) => btn.addEventListener('click', async () => {
        btn.disabled = true;
        const { error: e } = await sb.from('posts').update({ status: btn.dataset.to }).eq('id', btn.dataset.status);
        if (e) { btn.disabled = false; return toast(e.message, 'error'); }
        toast(btn.dataset.to === 'removed' ? '已移除' : '已恢复', 'ok');
        await adminLog(btn.dataset.to === 'removed' ? '移除帖子' : '恢复帖子', '帖子 ' + String(btn.dataset.status).slice(0, 8));
        renderTab();
      }));
      tbody.querySelectorAll('[data-pin]').forEach((btn) => btn.addEventListener('click', async () => {
        btn.disabled = true;
        const { error: e } = await sb.from('posts').update({ is_pinned: btn.dataset.val === 'true' }).eq('id', btn.dataset.pin);
        if (e) { btn.disabled = false; return toast(e.message, 'error'); }
        toast('已更新置顶', 'ok');
        await adminLog('修改置顶', '帖子 ' + String(btn.dataset.pin).slice(0, 8) + ' → ' + (btn.dataset.val === 'true' ? '置顶' : '取消置顶'));
        renderTab();
      }));
    }

    draw('');
    qs('#post-filter').addEventListener('input', (e) => draw(e.target.value));
  }

  /* ---------------- 免邮箱申请 ---------------- */
  async function renderApps() {
    const { data: apps, error } = await sb.from('admin_profiles')
      .select('id,username,display_name,apply_note,created_at,class_name,student_no')
      .eq('approved', false).order('created_at', { ascending: true });
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }

    panel.innerHTML = `<h2 class="card-title">免邮箱注册申请</h2>
      ${apps && apps.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>用户名</th><th>昵称</th><th>班级</th><th>学号</th><th>申请理由</th><th>申请时间</th><th>操作</th></tr></thead>
        <tbody>
          ${apps.map((a) => `<tr>
            <td class="nowrap"><b>@${esc(a.username)}</b></td>
            <td class="nowrap">${esc(a.display_name || '')}</td>
            <td class="nowrap">${esc(a.class_name || '—')}</td>
            <td class="nowrap">${esc(a.student_no || '—')}</td>
            <td style="max-width:320px">${esc(a.apply_note || '（没填）')}</td>
            <td class="nowrap">${esc(fmtDateTime(a.created_at))}</td>
            <td><div class="actions">
              <button class="btn btn-primary btn-sm" type="button" data-review="approve" data-id="${esc(a.id)}" data-username="${esc(a.username)}">通过</button>
              <button class="btn btn-danger btn-sm" type="button" data-review="reject" data-id="${esc(a.id)}" data-username="${esc(a.username)}">拒绝并删除</button>
            </div></td>
          </tr>`).join('')}
        </tbody>
      </table></div>` : emptyHtml('没有待审核的申请', '有同学申请免邮箱注册时会出现在这里')}`;

    panel.querySelectorAll('[data-review]').forEach((btn) => btn.addEventListener('click', async () => {
      const action = btn.dataset.review;
      const uid = btn.dataset.id;
      if (action === 'reject') {
        const ok = await confirmDialog({ title: '拒绝申请', message: '拒绝后会删除这个申请账号，对方将无法登录。确定吗？', confirmText: '拒绝并删除', danger: true });
        if (!ok) return;
      }
      btn.disabled = true;
      const okResp = await reviewApi(uid, action);
      if (!okResp) { btn.disabled = false; return; }
      toast(action === 'approve' ? '已通过审核' : '已拒绝并删除', 'ok');
      await adminLog(action === 'approve' ? '通过免邮箱申请' : '拒绝免邮箱申请', '@' + (btn.dataset.username || uid.slice(0, 8)));
      renderTab();
    }));
  }

  async function reviewApi(userId, action) {
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) { toast('登录状态已失效，请重新登录', 'error'); return false; }
      const res = await fetch('/api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ user_id: userId, action }),
      });
      let data = null;
      try { data = await res.json(); } catch { /* ignore */ }
      if (!res.ok || !data || !data.ok) {
        toast((data && data.error) || '操作失败', 'error');
        return false;
      }
      return true;
    } catch {
      toast('网络错误，请稍后再试', 'error');
      return false;
    }
  }

  /* ---------------- 用户（仅管理员） ---------------- */
  async function renderUsers() {
    panel.innerHTML = `<h2 class="card-title">用户管理</h2>
      <div class="admin-toolbar"><input class="input input-sm" id="user-search" placeholder="搜索用户名 / 昵称"></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>用户</th><th>角色</th><th>班级</th><th>学号</th><th>状态</th><th>注册时间</th><th>操作</th></tr></thead>
        <tbody id="user-rows"><tr><td colspan="7">${loadingHtml()}</td></tr></tbody>
      </table></div>`;
    const tbody = qs('#user-rows');
    let search = '';
    let seq = 0;

    async function load() {
      const mySeq = ++seq;
      let q = sb.from('admin_profiles')
        .select('id,username,display_name,role,approved,is_owner,banned_until,ban_reason,created_at,class_name,student_no')
        .order('created_at', { ascending: false }).limit(200);
      if (search) {
        const s = search.replace(/[,()%*]/g, ' ').trim();
        if (s) q = q.or(`username.ilike.%${s}%,display_name.ilike.%${s}%`);
      }
      const { data: users, error } = await q;
      if (mySeq !== seq) return;
      if (error) { tbody.innerHTML = `<tr><td colspan="7" class="muted">${esc(error.message)}</td></tr>`; return; }

      tbody.innerHTML = (users || []).map((u) => {
        const banned = u.banned_until && new Date(u.banned_until) > new Date();
        const isSelf = u.id === ctx.user.id;
        const roleBadge = u.role === 'admin'
          ? '<span class="badge badge-accent">管理员</span>'
          : u.role === 'mod' ? '<span class="badge badge-accent">版主</span>' : '<span class="badge">用户</span>';
        return `<tr>
          <td>
            <a href="/user.html?username=${encodeURIComponent(u.username)}" target="_blank" rel="noopener"><b>${esc(u.display_name || u.username)}</b></a>
            ${u.is_owner ? '<span class="badge badge-owner">站长</span>' : ''}
            <span class="muted small">@${esc(u.username)}</span>
            ${!u.approved ? ' <span class="badge badge-warn">待审核</span>' : ''}
          </td>
          <td>${roleBadge}</td>
          <td class="nowrap">${esc(u.class_name || '—')}</td>
          <td class="nowrap">${esc(u.student_no || '—')}</td>
          <td>${banned
            ? `<span class="badge badge-bad">已封禁</span>${u.ban_reason ? `<div class="small muted">${esc(u.ban_reason)}</div>` : ''}`
            : '<span class="badge badge-ok">正常</span>'}</td>
          <td class="nowrap">${esc(fmtDate(u.created_at))}</td>
          <td><div class="actions">
            ${isSelf ? '<span class="small muted">这是你自己</span>' : `
              ${banned
                ? `<button class="btn btn-ghost btn-sm" type="button" data-unban="${esc(u.id)}" data-username="${esc(u.username)}">解封</button>`
                : `<button class="btn btn-danger btn-sm" type="button" data-ban="${esc(u.id)}" data-name="${esc(u.display_name || u.username)}" data-username="${esc(u.username)}">封禁</button>`}
              <select class="select input-sm" data-role="${esc(u.id)}" data-username="${esc(u.username)}" aria-label="修改角色" style="width:auto;padding:5px 28px 5px 10px">
                <option value="user" ${u.role === 'user' ? 'selected' : ''}>普通用户</option>
                <option value="mod" ${u.role === 'mod' ? 'selected' : ''}>版主</option>
                <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>管理员</option>
              </select>`}
          </div></td>
        </tr>`;
      }).join('') || '<tr><td colspan="7" class="muted" style="text-align:center;padding:24px">没有匹配的用户</td></tr>';

      tbody.querySelectorAll('[data-ban]').forEach((btn) => btn.addEventListener('click', () => {
        const uid = btn.dataset.ban;
        const uname = btn.dataset.name;
        openModal(`<div class="modal" role="dialog" aria-modal="true">
          <button class="icon-btn modal-close" type="button" data-close aria-label="关闭">${icon('close')}</button>
          <h3 class="modal-title">封禁 ${esc(uname)}</h3>
          <form id="ban-form" class="modal-body">
            <div class="field">
              <label for="ban-days">封禁时长</label>
              <select class="select" id="ban-days">
                <option value="1">1 天</option>
                <option value="7" selected>7 天</option>
                <option value="30">30 天</option>
                <option value="0">永久</option>
              </select>
            </div>
            <div class="field">
              <label for="ban-reason">原因（对方能看到）</label>
              <input class="input" id="ban-reason" maxlength="60" placeholder="如：多次发布违规内容">
            </div>
            <div class="modal-actions">
              <button type="button" class="btn btn-ghost" data-close>取消</button>
              <button type="submit" class="btn btn-danger">封禁</button>
            </div>
          </form>
        </div>`);
        qs('#ban-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const days = Number(qs('#ban-days').value);
          const reason = qs('#ban-reason').value.trim() || null;
          const until = days === 0 ? '2999-12-31T23:59:59.000Z' : new Date(Date.now() + days * 86400000).toISOString();
          const { error: be } = await sb.from('profiles').update({ banned_until: until, ban_reason: reason }).eq('id', uid);
          if (be) return toast(be.message, 'error');
          closeModal();
          toast('已封禁', 'ok');
          await adminLog('封禁用户', '@' + btn.dataset.username + ' ' + (days === 0 ? '永久' : days + ' 天') + (reason ? '：' + reason : ''));
          load();
        });
      }));

      tbody.querySelectorAll('[data-unban]').forEach((btn) => btn.addEventListener('click', async () => {
        const { error: ue } = await sb.from('profiles').update({ banned_until: null, ban_reason: null }).eq('id', btn.dataset.unban);
        if (ue) return toast(ue.message, 'error');
        toast('已解封', 'ok');
        await adminLog('解封用户', '@' + btn.dataset.username);
        load();
      }));

      tbody.querySelectorAll('[data-role]').forEach((sel) => sel.addEventListener('change', async () => {
        const { error: re } = await sb.from('profiles').update({ role: sel.value }).eq('id', sel.dataset.role);
        if (re) { toast(re.message, 'error'); load(); return; }
        toast('角色已更新', 'ok');
        const roleName = { user: '普通用户', mod: '版主', admin: '管理员' }[sel.value] || sel.value;
        await adminLog('修改角色', '@' + sel.dataset.username + ' → ' + roleName);
        load();
      }));
    }

    let timer = null;
    qs('#user-search').addEventListener('input', (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => { search = e.target.value.trim(); load(); }, 350);
    });
    load();
  }

  /* ---------------- 敏感词（仅管理员） ---------------- */
  async function renderWords() {
    const { data: words, error } = await sb.from('sensitive_words').select('*').order('id');
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }

    panel.innerHTML = `<h2 class="card-title">敏感词</h2>
      <p class="small muted" style="margin-bottom:4px">帖子标题/正文、评论、私信命中敏感词会被自动拦截，无法发布。</p>
      <div class="admin-form-row">
        <input class="input input-sm" id="word-input" maxlength="30" placeholder="添加敏感词">
        <button class="btn btn-primary btn-sm" type="button" id="word-add">添加</button>
      </div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>敏感词</th><th>添加时间</th><th></th></tr></thead>
        <tbody>
          ${(words || []).map((w) => `<tr>
            <td><b>${esc(w.word)}</b></td>
            <td class="nowrap">${esc(fmtDate(w.created_at))}</td>
            <td><button class="btn btn-danger btn-sm" type="button" data-del-word="${esc(w.id)}">删除</button></td>
          </tr>`).join('') || '<tr><td colspan="3" class="muted" style="text-align:center;padding:20px">还没有敏感词</td></tr>'}
        </tbody>
      </table></div>`;

    async function addWord() {
      const input = qs('#word-input');
      const word = input.value.trim();
      if (!word) return;
      const { error: we } = await sb.from('sensitive_words').insert({ word });
      if (we) {
        toast(/duplicate/i.test(we.message || '') ? '这个词已经在列表里了' : we.message, 'error');
        return;
      }
      await adminLog('添加敏感词', word);
      toast('已添加', 'ok');
      renderTab();
    }
    qs('#word-add').addEventListener('click', addWord);
    qs('#word-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addWord(); }
    });
    panel.querySelectorAll('[data-del-word]').forEach((btn) => btn.addEventListener('click', async () => {
      const wordText = btn.closest('tr')?.querySelector('b')?.textContent || '';
      const { error: de } = await sb.from('sensitive_words').delete().eq('id', btn.dataset.delWord);
      if (de) return toast(de.message, 'error');
      await adminLog('删除敏感词', wordText);
      toast('已删除', 'ok');
      renderTab();
    }));
  }

  /* ---------------- 板块（仅管理员） ---------------- */
  async function renderBoards() {
    const { data: boards, error } = await sb.from('boards').select('*').order('sort_order');
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }

    panel.innerHTML = `<h2 class="card-title">板块管理</h2>
      <p class="small muted">表白墙板块（confession）固定匿名，不能停用；新增板块默认是普通论坛板块。</p>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>板块</th><th>slug</th><th>类型</th><th>排序</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>
          ${(boards || []).map((b) => `<tr>
            <td><b>${esc(b.name)}</b><div class="small muted">${esc(b.description || '')}</div></td>
            <td class="mono small">${esc(b.slug)}</td>
            <td>${b.kind === 'confession' ? '<span class="badge badge-warm">表白墙</span>' : '<span class="badge">论坛</span>'}</td>
            <td>${b.sort_order}</td>
            <td>${b.is_active ? '<span class="badge badge-ok">启用</span>' : '<span class="badge">停用</span>'}</td>
            <td><div class="actions">
              <button class="btn btn-ghost btn-sm" type="button" data-edit-board="${esc(b.id)}">编辑</button>
              ${b.kind === 'confession'
                ? '<span class="small muted">表白墙不可停用</span>'
                : `<button class="btn btn-ghost btn-sm" type="button" data-toggle-board="${esc(b.id)}" data-active="${b.is_active ? 'false' : 'true'}">${b.is_active ? '停用' : '启用'}</button>`}
            </div></td>
          </tr>`).join('')}
        </tbody>
      </table></div>
      <h3 class="card-title" style="margin-top:18px">新增板块</h3>
      <div class="admin-form-row">
        <input class="input input-sm" id="nb-slug" placeholder="slug（小写字母/数字/-）" maxlength="32">
        <input class="input input-sm" id="nb-name" placeholder="名称（最多 20 字）" maxlength="20">
        <input class="input input-sm" id="nb-icon" placeholder="图标字" maxlength="4" style="max-width:110px">
        <input class="input input-sm" id="nb-sort" type="number" placeholder="排序" value="100" style="max-width:100px">
        <input class="input input-sm" id="nb-desc" placeholder="一句话描述" maxlength="120">
        <button class="btn btn-primary btn-sm" type="button" id="nb-add">添加板块</button>
      </div>`;

    panel.querySelectorAll('[data-toggle-board]').forEach((btn) => btn.addEventListener('click', async () => {
      btn.disabled = true;
      const { error: be } = await sb.from('boards').update({ is_active: btn.dataset.active === 'true' }).eq('id', btn.dataset.toggleBoard);
      if (be) { btn.disabled = false; return toast(be.message, 'error'); }
      const bName = btn.closest('tr')?.querySelector('b')?.textContent || '';
      await adminLog(btn.dataset.active === 'true' ? '启用板块' : '停用板块', bName);
      toast('已更新', 'ok');
      renderTab();
    }));

    panel.querySelectorAll('[data-edit-board]').forEach((btn) => btn.addEventListener('click', () => {
      const b = (boards || []).find((x) => String(x.id) === btn.dataset.editBoard);
      if (b) openBoardEdit(b);
    }));

    qs('#nb-add').addEventListener('click', async () => {
      const slug = qs('#nb-slug').value.trim().toLowerCase();
      const name = qs('#nb-name').value.trim();
      const icon = qs('#nb-icon').value.trim();
      const sort = Number(qs('#nb-sort').value || 100);
      const description = qs('#nb-desc').value.trim();
      if (!/^[a-z0-9-]{2,32}$/.test(slug)) return toast('slug 只能用小写字母、数字和 -，2–32 位', 'warn');
      if (!name) return toast('请填写板块名称', 'warn');
      const { error: ie } = await sb.from('boards').insert({ slug, name, icon, sort_order: sort, description });
      if (ie) return toast(/duplicate/i.test(ie.message || '') ? 'slug 已存在' : ie.message, 'error');
      await adminLog('添加板块', name + '（' + slug + '）');
      toast('板块已添加', 'ok');
      renderTab();
    });
  }

  /* ---------------- 评论管理 ---------------- */
  async function renderComments() {
    const { data: comments, error } = await sb.from('comments')
      .select('id,post_id,content,status,is_anonymous,like_count,created_at,author:profiles!comments_author_id_fkey(username,display_name),post:posts!comments_post_id_fkey(id,title)')
      .order('created_at', { ascending: false }).limit(100);
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }

    panel.innerHTML = `<h2 class="card-title">评论管理 <span class="muted small">（最近 100 条，含已删除）</span></h2>
      <div class="admin-toolbar"><input class="input input-sm" id="comment-filter" placeholder="筛选：内容 / 作者 / 帖子"></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>评论</th><th>所属帖子</th><th>作者</th><th>赞</th><th>状态</th><th>操作</th></tr></thead>
        <tbody id="comment-rows"></tbody>
      </table></div>`;
    const tbody = qs('#comment-rows');

    function draw(filter = '') {
      const f = filter.trim().toLowerCase();
      const list = (comments || []).filter((c) => !f || [c.content, c.author?.username, c.author?.display_name, c.post?.title]
        .join(' ').toLowerCase().includes(f));
      tbody.innerHTML = list.length ? list.map((c) => `<tr>
        <td style="max-width:300px">
          <div>${esc(String(c.content || '').slice(0, 90))}</div>
          ${c.is_anonymous ? '<span class="badge badge-warn">匿名</span>' : ''}
        </td>
        <td style="max-width:220px">${c.post ? `<a href="/post.html?id=${esc(c.post.id)}" target="_blank" rel="noopener">${esc(c.post.title || '（无标题）')}</a>` : '<span class="muted">已不存在</span>'}</td>
        <td class="nowrap">${c.author ? `@${esc(c.author.username)}` : '-'}</td>
        <td>${c.like_count ?? 0}</td>
        <td>${c.status === 'published' ? '<span class="badge badge-ok">正常</span>' : '<span class="badge badge-bad">已删除</span>'}</td>
        <td><div class="actions">
          ${c.status === 'published'
            ? `<button class="btn btn-danger btn-sm" type="button" data-cstatus="${esc(c.id)}" data-to="removed" data-text="${esc(String(c.content || '').slice(0, 30))}">删除</button>`
            : `<button class="btn btn-ghost btn-sm" type="button" data-cstatus="${esc(c.id)}" data-to="published" data-text="${esc(String(c.content || '').slice(0, 30))}">恢复</button>`}
          ${c.post ? `<a class="btn btn-ghost btn-sm" href="/post.html?id=${esc(c.post.id)}#comments" target="_blank" rel="noopener">查看</a>` : ''}
        </div></td>
      </tr>`).join('') : '<tr><td colspan="6" class="muted" style="text-align:center;padding:24px">没有匹配的评论</td></tr>';

      tbody.querySelectorAll('[data-cstatus]').forEach((btn) => btn.addEventListener('click', async () => {
        btn.disabled = true;
        const { error: e } = await sb.from('comments').update({ status: btn.dataset.to }).eq('id', btn.dataset.cstatus);
        if (e) { btn.disabled = false; return toast(e.message, 'error'); }
        await adminLog(btn.dataset.to === 'removed' ? '删除评论' : '恢复评论', '「' + (btn.dataset.text || '') + '」');
        toast(btn.dataset.to === 'removed' ? '评论已删除' : '评论已恢复', 'ok');
        renderTab();
      }));
    }
    draw('');
    qs('#comment-filter').addEventListener('input', (e) => draw(e.target.value));
  }

  /* ---------------- 站点设置（仅管理员） ---------------- */
  async function renderSettings() {
    const { data, error } = await sb.from('site_settings').select('key,value');
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }
    const map = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
    const tagline = typeof map.home_tagline === 'string' ? map.home_tagline : '';
    const announcement = typeof map.announcement === 'string' ? map.announcement : '';
    let notice = map.notice;
    if (typeof notice === 'string') { try { notice = JSON.parse(notice); } catch { notice = {}; } }
    if (!notice || typeof notice !== 'object') notice = {};
    const nEnabled = notice.enabled !== false;
    const nTitle = typeof notice.title === 'string' ? notice.title : '';
    const nContent = typeof notice.content === 'string' ? notice.content : '';
    const nWait = Number.isFinite(Number(notice.wait_seconds)) ? Number(notice.wait_seconds) : 3;
    let noticeImage = typeof notice.image_url === 'string' ? notice.image_url : '';

    panel.innerHTML = `<h2 class="card-title">站点设置</h2>
      <p class="small muted" style="margin-bottom:10px">保存后刷新页面生效。</p>
      <form id="settings-form" class="modal-body" style="max-width:680px">
        <div class="field">
          <label for="st-tagline">广场副标题</label>
          <input class="input" id="st-tagline" maxlength="60" value="${esc(tagline)}" placeholder="英华同学都在聊什么">
        </div>
        <div class="field">
          <label for="st-announcement">小站公告（首页右侧「小站公告」卡片）</label>
          <textarea class="textarea" id="st-announcement" rows="4" maxlength="300" style="min-height:100px">${esc(announcement)}</textarea>
        </div>

        <div class="settings-block">
          <h3 class="card-title" style="margin:0">开屏公告弹窗</h3>
          <label class="check"><input type="checkbox" id="st-n-enabled" ${nEnabled ? 'checked' : ''}> 启用开屏公告（每天首次打开网站时弹出，读满倒计时才能关闭；隐私/无痕模式同一天也不会重复弹）</label>
          <div class="field">
            <label for="st-n-title">公告标题</label>
            <input class="input" id="st-n-title" maxlength="40" value="${esc(nTitle)}" placeholder="如：欢迎来到英华小论坛">
          </div>
          <div class="field">
            <label for="st-n-content">公告内容（支持换行，最多 1000 字）</label>
            <textarea class="textarea" id="st-n-content" rows="5" maxlength="1000" style="min-height:120px">${esc(nContent)}</textarea>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="st-n-wait">必须阅读秒数（0–120，0 = 不用等）</label>
              <input class="input" id="st-n-wait" type="number" min="0" max="120" value="${Math.max(0, Math.min(120, nWait))}">
            </div>
            <div class="field">
              <label>公告图片（可选）</label>
              <div class="row" style="flex-wrap:wrap">
                <span id="st-n-img-prev"></span>
                <label class="btn btn-ghost btn-sm" style="cursor:pointer">上传图片<input type="file" id="st-n-img-file" accept="image/*" hidden></label>
                <button class="btn btn-ghost btn-sm" type="button" id="st-n-img-clear">移除</button>
              </div>
            </div>
          </div>
        </div>

        <div class="row" style="margin-top:6px">
          <button class="btn btn-primary" type="submit" id="st-save">保存设置</button>
          <span class="small muted">公告和副标题所有访客可见，请勿写敏感内容</span>
        </div>
      </form>`;

    const renderNoticeImg = () => {
      const el = qs('#st-n-img-prev');
      if (!el) return;
      el.innerHTML = noticeImage
        ? `<img src="${esc(noticeImage)}" alt="" style="height:46px;max-width:110px;object-fit:cover;border-radius:8px;border:1px solid var(--line)">`
        : '<span class="small muted">未设置</span>';
    };
    renderNoticeImg();

    qs('#st-n-img-file').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const el = qs('#st-n-img-prev');
      if (el) el.innerHTML = '<span class="spinner" style="margin:0"></span>';
      try {
        noticeImage = await uploadMedia(f, ctx);
        renderNoticeImg();
        toast('图片已上传，记得点保存', 'ok');
      } catch (err) {
        renderNoticeImg();
        toast(err.message || '上传失败', 'error');
      }
    });
    qs('#st-n-img-clear').addEventListener('click', () => { noticeImage = ''; renderNoticeImg(); });

    qs('#settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = qs('#st-save');
      btn.disabled = true;
      const now = new Date().toISOString();
      const waitSec = Math.max(0, Math.min(120, Math.round(Number(qs('#st-n-wait').value) || 0)));
      const noticeObj = {
        enabled: qs('#st-n-enabled').checked,
        title: qs('#st-n-title').value.trim() || '公告',
        content: qs('#st-n-content').value.trim(),
        wait_seconds: waitSec,
        image_url: noticeImage || '',
      };
      const rows = [
        { key: 'announcement', value: qs('#st-announcement').value.trim() },
        { key: 'home_tagline', value: qs('#st-tagline').value.trim() || '英华同学都在聊什么' },
        { key: 'notice', value: noticeObj },
      ];
      // 站点设置写操作走安全函数（仅管理员可调，避免列级权限限制）
      const { error: se } = await sb.rpc('admin_save_settings', { p_rows: rows });
      btn.disabled = false;
      if (se) return toast(se.message, 'error');
      await adminLog('更新站点设置', '副标题「' + rows[1].value + '」/ 公告弹窗「' + noticeObj.title + '」' + (noticeObj.enabled ? '（启用，' + waitSec + 's）' : '（关闭）'));
      toast('设置已保存', 'ok');
    });
  }

  /* ---------------- 操作记录（仅管理员） ---------------- */
  async function renderLogs() {
    const { data: logs, error } = await sb.from('admin_logs')
      .select('id,action,detail,created_at,actor:profiles!admin_logs_actor_id_fkey(username,display_name)')
      .order('created_at', { ascending: false }).limit(150);
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }
    panel.innerHTML = `<h2 class="card-title">操作记录 <span class="muted small">（最近 150 条）</span></h2>
      ${logs && logs.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>详情</th></tr></thead>
        <tbody>${logs.map((l) => `<tr>
          <td class="nowrap small">${esc(fmtDateTime(l.created_at))}</td>
          <td class="nowrap">${l.actor ? `@${esc(l.actor.username)}` : '<span class="muted">已注销</span>'}</td>
          <td class="nowrap"><span class="badge badge-accent">${esc(l.action)}</span></td>
          <td style="max-width:360px">${esc(l.detail || '')}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : emptyHtml('还没有操作记录', '删除帖子、封禁用户、修改设置等动作会记在这里')}`;
  }

  /* ---------------- 板块编辑弹窗 ---------------- */
  function openBoardEdit(b) {
    openModal(`<div class="modal" role="dialog" aria-modal="true">
      <button class="icon-btn modal-close" type="button" data-close aria-label="关闭">${icon('close')}</button>
      <h3 class="modal-title">编辑板块 <span class="muted small mono">#${esc(b.slug)}</span></h3>
      <form id="board-form" class="modal-body">
        <div class="field"><label for="be-name">名称</label><input class="input" id="be-name" maxlength="20" value="${esc(b.name)}"></div>
        <div class="field"><label for="be-desc">描述</label><input class="input" id="be-desc" maxlength="120" value="${esc(b.description || '')}"></div>
        <div class="field"><label for="be-icon">图标字</label><input class="input" id="be-icon" maxlength="4" value="${esc(b.icon || '')}"></div>
        <div class="field"><label for="be-sort">排序（小的在前）</label><input class="input" id="be-sort" type="number" value="${Number(b.sort_order) || 100}"></div>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-close>取消</button>
          <button type="submit" class="btn btn-primary">保存</button>
        </div>
      </form>
    </div>`);
    qs('#board-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = qs('#be-name').value.trim();
      if (!name) return toast('名称不能为空', 'warn');
      const { error } = await sb.from('boards').update({
        name,
        description: qs('#be-desc').value.trim(),
        icon: qs('#be-icon').value.trim(),
        sort_order: Number(qs('#be-sort').value || 100),
      }).eq('id', b.id);
      if (error) return toast(error.message, 'error');
      closeModal();
      await adminLog('编辑板块', '#' + b.slug + ' → ' + name);
      toast('板块已保存', 'ok');
      renderTab();
    });
  }

  await renderTab();
  }
});