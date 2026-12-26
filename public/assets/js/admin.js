// 管理后台：概览 / 举报 / 帖子 / 免邮箱申请 / 用户 / 敏感词 / 板块
import {
  sb, boot, qs, esc, icon, toast, emptyHtml, loadingHtml,
  fmtTime, fmtDateTime, fmtDate, isStaff, isAdmin, openModal, closeModal, confirmDialog,
} from './core.js';

boot('admin', async (ctx) => {
  const root = qs('#admin-root');
  if (!isStaff(ctx)) {
    root.innerHTML = emptyHtml('没有权限', '只有管理员和版主可以进入管理后台');
    return;
  }
  const admin = isAdmin(ctx);
  const TABS = [
    ['overview', '概览'],
    ['reports', '举报'],
    ['posts', '帖子'],
    ['apps', '免邮箱申请'],
    ...(admin ? [['users', '用户'], ['words', '敏感词'], ['boards', '板块']] : []),
  ];
  let current = 'overview';

  root.innerHTML = `
    <div class="admin-tabs" id="admin-tabs">
      ${TABS.map(([k, label]) => `<button class="admin-tab${k === current ? ' is-active' : ''}" type="button" data-tab="${k}">${label}</button>`).join('')}
    </div>
    <div class="card admin-panel" id="admin-panel">${loadingHtml()}</div>`;
  const panel = qs('#admin-panel');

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
    apps: renderApps,
    users: renderUsers,
    words: renderWords,
    boards: renderBoards,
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
    ];
    panel.innerHTML = `<h2 class="card-title">数据概览</h2>
      <div class="kv-grid">
        ${items.map(([k, v]) => `<div class="kv"><b>${v ?? 0}</b><span>${esc(k)}</span></div>`).join('')}
      </div>
      <div class="banner" style="margin-top:16px">${icon('shield')}<div>版主可以处理举报和帖子；管理员还能管理用户、敏感词和板块，并审批「免邮箱申请」。匿名帖在后台会显示真实作者，仅用于管理，不要外传。</div></div>`;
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
      renderTab();
    }));
    panel.querySelectorAll('[data-remove-comment]').forEach((btn) => btn.addEventListener('click', async () => {
      btn.disabled = true;
      const { error: e } = await sb.from('comments').update({ status: 'removed' }).eq('id', btn.dataset.removeComment);
      btn.disabled = false;
      if (e) return toast(e.message, 'error');
      toast('评论已删除', 'ok');
      renderTab();
    }));
    panel.querySelectorAll('[data-resolve]').forEach((btn) => btn.addEventListener('click', async () => {
      const { error: e } = await sb.from('reports')
        .update({ status: 'resolved', handled_by: ctx.user.id, handled_at: new Date().toISOString() })
        .eq('id', btn.dataset.resolve);
      if (e) return toast(e.message, 'error');
      toast('已标记处理', 'ok');
      renderTab();
    }));
    panel.querySelectorAll('[data-dismiss]').forEach((btn) => btn.addEventListener('click', async () => {
      const { error: e } = await sb.from('reports')
        .update({ status: 'dismissed', handled_by: ctx.user.id, handled_at: new Date().toISOString() })
        .eq('id', btn.dataset.dismiss);
      if (e) return toast(e.message, 'error');
      toast('已忽略', 'ok');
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
        renderTab();
      }));
      tbody.querySelectorAll('[data-pin]').forEach((btn) => btn.addEventListener('click', async () => {
        btn.disabled = true;
        const { error: e } = await sb.from('posts').update({ is_pinned: btn.dataset.val === 'true' }).eq('id', btn.dataset.pin);
        if (e) { btn.disabled = false; return toast(e.message, 'error'); }
        toast('已更新置顶', 'ok');
        renderTab();
      }));
    }

    draw('');
    qs('#post-filter').addEventListener('input', (e) => draw(e.target.value));
  }

  /* ---------------- 免邮箱申请 ---------------- */
  async function renderApps() {
    const { data: apps, error } = await sb.from('profiles')
      .select('id,username,display_name,apply_note,created_at')
      .eq('approved', false).order('created_at', { ascending: true });
    if (error) { panel.innerHTML = emptyHtml('加载失败', error.message); return; }

    panel.innerHTML = `<h2 class="card-title">免邮箱注册申请</h2>
      ${apps && apps.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>用户名</th><th>昵称</th><th>申请理由</th><th>申请时间</th><th>操作</th></tr></thead>
        <tbody>
          ${apps.map((a) => `<tr>
            <td class="nowrap"><b>@${esc(a.username)}</b></td>
            <td class="nowrap">${esc(a.display_name || '')}</td>
            <td style="max-width:320px">${esc(a.apply_note || '（没填）')}</td>
            <td class="nowrap">${esc(fmtDateTime(a.created_at))}</td>
            <td><div class="actions">
              <button class="btn btn-primary btn-sm" type="button" data-review="approve" data-id="${esc(a.id)}">通过</button>
              <button class="btn btn-danger btn-sm" type="button" data-review="reject" data-id="${esc(a.id)}">拒绝并删除</button>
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
        <thead><tr><th>用户</th><th>角色</th><th>状态</th><th>注册时间</th><th>操作</th></tr></thead>
        <tbody id="user-rows"><tr><td colspan="5">${loadingHtml()}</td></tr></tbody>
      </table></div>`;
    const tbody = qs('#user-rows');
    let search = '';
    let seq = 0;

    async function load() {
      const mySeq = ++seq;
      let q = sb.from('profiles')
        .select('id,username,display_name,role,approved,banned_until,ban_reason,created_at')
        .order('created_at', { ascending: false }).limit(200);
      if (search) {
        const s = search.replace(/[,()%*]/g, ' ').trim();
        if (s) q = q.or(`username.ilike.%${s}%,display_name.ilike.%${s}%`);
      }
      const { data: users, error } = await q;
      if (mySeq !== seq) return;
      if (error) { tbody.innerHTML = `<tr><td colspan="5" class="muted">${esc(error.message)}</td></tr>`; return; }

      tbody.innerHTML = (users || []).map((u) => {
        const banned = u.banned_until && new Date(u.banned_until) > new Date();
        const isSelf = u.id === ctx.user.id;
        const roleBadge = u.role === 'admin'
          ? '<span class="badge badge-accent">管理员</span>'
          : u.role === 'mod' ? '<span class="badge badge-accent">版主</span>' : '<span class="badge">用户</span>';
        return `<tr>
          <td>
            <a href="/user.html?username=${encodeURIComponent(u.username)}" target="_blank" rel="noopener"><b>${esc(u.display_name || u.username)}</b></a>
            <span class="muted small">@${esc(u.username)}</span>
            ${!u.approved ? ' <span class="badge badge-warn">待审核</span>' : ''}
          </td>
          <td>${roleBadge}</td>
          <td>${banned
            ? `<span class="badge badge-bad">已封禁</span>${u.ban_reason ? `<div class="small muted">${esc(u.ban_reason)}</div>` : ''}`
            : '<span class="badge badge-ok">正常</span>'}</td>
          <td class="nowrap">${esc(fmtDate(u.created_at))}</td>
          <td><div class="actions">
            ${isSelf ? '<span class="small muted">这是你自己</span>' : `
              ${banned
                ? `<button class="btn btn-ghost btn-sm" type="button" data-unban="${esc(u.id)}">解封</button>`
                : `<button class="btn btn-danger btn-sm" type="button" data-ban="${esc(u.id)}" data-name="${esc(u.display_name || u.username)}">封禁</button>`}
              <select class="select input-sm" data-role="${esc(u.id)}" aria-label="修改角色" style="width:auto;padding:5px 28px 5px 10px">
                <option value="user" ${u.role === 'user' ? 'selected' : ''}>普通用户</option>
                <option value="mod" ${u.role === 'mod' ? 'selected' : ''}>版主</option>
                <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>管理员</option>
              </select>`}
          </div></td>
        </tr>`;
      }).join('') || '<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">没有匹配的用户</td></tr>';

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
          load();
        });
      }));

      tbody.querySelectorAll('[data-unban]').forEach((btn) => btn.addEventListener('click', async () => {
        const { error: ue } = await sb.from('profiles').update({ banned_until: null, ban_reason: null }).eq('id', btn.dataset.unban);
        if (ue) return toast(ue.message, 'error');
        toast('已解封', 'ok');
        load();
      }));

      tbody.querySelectorAll('[data-role]').forEach((sel) => sel.addEventListener('change', async () => {
        const { error: re } = await sb.from('profiles').update({ role: sel.value }).eq('id', sel.dataset.role);
        if (re) { toast(re.message, 'error'); load(); return; }
        toast('角色已更新', 'ok');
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
      toast('已添加', 'ok');
      renderTab();
    }
    qs('#word-add').addEventListener('click', addWord);
    qs('#word-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addWord(); }
    });
    panel.querySelectorAll('[data-del-word]').forEach((btn) => btn.addEventListener('click', async () => {
      const { error: de } = await sb.from('sensitive_words').delete().eq('id', btn.dataset.delWord);
      if (de) return toast(de.message, 'error');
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
            <td>${b.kind === 'confession'
              ? '<span class="small muted">不可停用</span>'
              : `<button class="btn btn-ghost btn-sm" type="button" data-toggle-board="${esc(b.id)}" data-active="${b.is_active ? 'false' : 'true'}">${b.is_active ? '停用' : '启用'}</button>`}</td>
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
      toast('已更新', 'ok');
      renderTab();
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
      toast('板块已添加', 'ok');
      renderTab();
    });
  }

  await renderTab();
});