// 用户资料页：资料卡、帖子列表、编辑资料
import {
  sb, CONFIG, boot, qs, esc, param, fmtDate, avatarHtml, icon, toast, emptyHtml,
  loadingHtml, postCardHtml, markLikedPosts, bindPostCardEvents, getProfileByUsername,
  refreshAuth, renderHeader, accountNoticeHtml, isStaff, canPost, loginUrl,
  uploadMedia, openModal, closeModal, ownerBadge,
} from './core.js';

boot('', async (ctx) => {
  const username = param('username');
  const root = qs('#profile-root');
  const postsEl = qs('#user-posts');
  const moreEl = qs('#user-more');
  if (!username) { root.innerHTML = emptyHtml('用户不存在', '回广场逛逛吧'); return; }

  root.innerHTML = loadingHtml();
  const profile = await getProfileByUsername(username);
  if (!profile) { root.innerHTML = emptyHtml('没有找到这个用户', '回广场逛逛吧'); return; }

  document.title = `${profile.display_name || profile.username} · 英华小论坛`;
  const self = !!(ctx.user && ctx.user.id === profile.id);
  const staff = isStaff(ctx);

  const roleBadge = profile.role === 'admin'
    ? '<span class="badge badge-accent">管理员</span>'
    : profile.role === 'mod' ? '<span class="badge badge-accent">版主</span>' : '';

  root.innerHTML = `
    <section class="card profile-head">
      ${avatarHtml(profile, 78)}
      <div class="profile-info">
        <div class="profile-name">
          ${esc(profile.display_name || profile.username)}
          ${profile.is_owner ? ownerBadge() : ''}
          ${roleBadge}
          ${!profile.approved && (self || staff) ? '<span class="badge badge-warn">待审核</span>' : ''}
        </div>
        <div class="profile-handle">@${esc(profile.username)} · ${fmtDate(profile.created_at)} 加入</div>
        ${profile.bio ? `<div class="profile-bio">${esc(profile.bio)}</div>` : ''}
      </div>
    </section>
    <div class="profile-actions profile-actions-below">
      ${self ? `<button class="btn btn-ghost btn-sm" type="button" id="edit-profile-btn">${icon('edit')}编辑资料</button>` : ''}
      ${!self && ctx.user && canPost(ctx) ? `<a class="btn btn-primary btn-sm" href="/messages.html?to=${encodeURIComponent(profile.username)}">${icon('mail')}发私信</a>` : ''}
      ${!self && !ctx.user ? `<a class="btn btn-ghost btn-sm" href="${loginUrl()}">登录后发私信</a>` : ''}
    </div>
    ${self ? `<div style="margin-bottom:14px">${accountNoticeHtml(ctx)}</div>` : ''}`;

  qs('#edit-profile-btn')?.addEventListener('click', openEdit);

  const postsTitle = qs('#user-posts-title');
  if (postsTitle) postsTitle.textContent = self ? '我的帖子（含匿名帖）' : 'TA 的帖子';

  /* ---------- 帖子列表 ---------- */
  let page = 0;
  let done = false;
  let loading = false;
  let posts = [];

  async function load(reset) {
    if (loading) return;
    if (reset) {
      page = 0;
      done = false;
      posts = [];
      postsEl.innerHTML = loadingHtml();
      moreEl.innerHTML = '';
    }
    if (done) return;
    loading = true;
    try {
      let q = sb.from('post_feed').select('*', { count: 'exact' }).eq('status', 'published');
      if (self) q = q.eq('author_id', profile.id);
      else q = q.eq('author_username', profile.username).eq('is_anonymous', false);
      q = q.order('created_at', { ascending: false })
        .range(page * CONFIG.PAGE_SIZE, page * CONFIG.PAGE_SIZE + CONFIG.PAGE_SIZE - 1);
      const { data, error, count } = await q;
      if (error) { postsEl.innerHTML = emptyHtml('加载失败', error.message); return; }
      const fresh = data || [];
      await markLikedPosts(fresh, ctx);
      posts = reset ? fresh : posts.concat(fresh);
      page += 1;
      done = fresh.length < CONFIG.PAGE_SIZE || (count != null && posts.length >= count);
      postsEl.innerHTML = posts.length
        ? posts.map((p, i) => postCardHtml(p, ctx, i)).join('')
        : emptyHtml(self ? '你还没有发过帖子' : 'TA 还没有发过帖子', self ? '去广场写第一帖吧' : '');
      moreEl.innerHTML = posts.length && !done
        ? '<div class="more-wrap"><button class="btn btn-ghost" id="more-btn" type="button">加载更多</button></div>'
        : '';
      bindPostCardEvents(postsEl, ctx);
    } finally {
      loading = false;
    }
  }
  moreEl.addEventListener('click', (e) => {
    if (e.target.closest('#more-btn')) load(false);
  });
  load(true);

  /* ---------- 编辑资料 ---------- */
  async function openEdit() {
    let priv = null;
    try {
      const r = await sb.from('profile_private').select('class_name,student_no').eq('id', ctx.user.id).maybeSingle();
      priv = r.data || null;
    } catch { priv = null; }
    const curClass = (priv && priv.class_name) || '';
    const curNo = (priv && priv.student_no) || '';

    openModal(`
      <div class="modal" role="dialog" aria-modal="true" aria-label="编辑资料">
        <button class="icon-btn modal-close" type="button" data-close aria-label="关闭">${icon('close')}</button>
        <h3 class="modal-title">编辑资料</h3>
        <form id="profile-form" class="modal-body">
          <div class="field">
            <span class="field-label">头像</span>
            <div class="row">
              <span id="avatar-preview">${avatarHtml(profile, 56)}</span>
              <label class="btn btn-ghost btn-sm" style="cursor:pointer">更换头像<input type="file" id="avatar-input" accept="image/*" hidden></label>
            </div>
          </div>
          <div class="field">
            <label for="pf-name">昵称 <span class="field-hint">（不可与他人重复）</span></label>
            <input class="input" id="pf-name" maxlength="24" value="${esc(profile.display_name || '')}">
          </div>
          <div class="field-row">
            <div class="field">
              <label for="pf-class">班级</label>
              <input class="input" id="pf-class" maxlength="30" value="${esc(curClass)}" placeholder="如：高一(3)班">
            </div>
            <div class="field">
              <label for="pf-student">学号</label>
              <input class="input" id="pf-student" maxlength="20" value="${esc(curNo)}" placeholder="如：20260301">
            </div>
            <div class="field-hint" style="grid-column: 1 / -1">班级和学号仅自己和管理员可见，不会公开展示；登录时也会用到</div>
          </div>
          <div class="field">
            <label for="pf-bio">简介 <span class="field-hint">（最多 200 字）</span></label>
            <textarea class="textarea" id="pf-bio" rows="3" maxlength="200" style="min-height:80px">${esc(profile.bio || '')}</textarea>
          </div>
          <div class="form-error" id="pf-error"></div>
          <div class="modal-actions">
            <button type="button" class="btn btn-ghost" data-close>取消</button>
            <button type="submit" class="btn btn-primary" id="pf-save">保存</button>
          </div>
        </form>
      </div>`);

    let avatarUrl = profile.avatar_url || '';
    qs('#avatar-input').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const prev = qs('#avatar-preview').innerHTML;
      qs('#avatar-preview').innerHTML = '<span class="spinner" style="margin:0"></span>';
      try {
        avatarUrl = await uploadMedia(f, ctx);
        qs('#avatar-preview').innerHTML = avatarHtml({ display_name: profile.display_name, avatar_url: avatarUrl }, 56);
        toast('头像已上传，记得点保存', 'ok');
      } catch (err) {
        qs('#avatar-preview').innerHTML = prev;
        toast(err.message || '上传失败', 'error');
      }
    });

    qs('#profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const display_name = qs('#pf-name').value.trim();
      const bio = qs('#pf-bio').value.trim();
      const className = qs('#pf-class').value.trim();
      const studentNo = qs('#pf-student').value.trim();
      const errEl = qs('#pf-error');
      if (!display_name) { errEl.textContent = '昵称不能为空'; return; }
      if (!className) { errEl.textContent = '请填写班级'; return; }
      if (!studentNo) { errEl.textContent = '请填写学号'; return; }
      const btn = qs('#pf-save');
      btn.disabled = true;
      try {
        const { data: nameOk, error: nErr } = await sb.rpc('is_display_name_available', { p_name: display_name });
        if (nErr) throw nErr;
        if (!nameOk) { errEl.textContent = '这个昵称已经被别人用了，换一个试试'; return; }

        const { error } = await sb.from('profiles')
          .update({ display_name, bio, avatar_url: avatarUrl || null }).eq('id', ctx.user.id);
        if (error) {
          errEl.textContent = /duplicate|unique/i.test(error.message || '') ? '这个昵称已经被别人用了，换一个试试' : error.message;
          return;
        }
        const { error: pe } = await sb.from('profile_private').upsert(
          { id: ctx.user.id, class_name: className, student_no: studentNo, updated_at: new Date().toISOString() },
          { onConflict: 'id' }
        );
        if (pe) { errEl.textContent = pe.message || '保存班级学号失败'; return; }

        closeModal();
        toast('资料已保存', 'ok');
        const fresh = await refreshAuth();
        renderHeader('', fresh);
        setTimeout(() => location.reload(), 350);
      } catch (err) {
        errEl.textContent = err?.message || '保存失败，请重试';
      } finally {
        btn.disabled = false;
      }
    });
  }
});
