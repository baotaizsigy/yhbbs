// 帖子详情：正文、图片、投票、点赞、评论、举报、管理操作
import {
  sb, boot, qs, esc, param, fmtTime, fmtDateTime, avatarHtml, icon, toast,
  emptyHtml, loadingHtml, anonAlias, isStaff, canPost, accountNoticeHtml, ownerBadge,
  bindPostCardEvents, openReportModal, confirmDialog, loginUrl, heartBurst,
} from './core.js';
import { openShareModal } from './share.js';

boot('home', async (ctx) => {
  const id = param('id');
  const root = qs('#post-root');
  const commentsSection = qs('#comments-section');
  const noticeEl = qs('#post-notice');

  // 返回按钮：站内跳转来的就退回上一页，直接打开（无来源）就回广场
  // （原来用 javascript: 链接，被 CSP 拦掉了，所以点了没反应）
  const backBtn = qs('#post-back-btn');
  if (backBtn) {
    backBtn.addEventListener('click', (e) => {
      e.preventDefault();
      let sameOriginRef = false;
      try {
        sameOriginRef = !!document.referrer && new URL(document.referrer).origin === location.origin;
      } catch { /* ignore */ }
      if (sameOriginRef && history.length > 1) history.back();
      else location.href = '/';
    });
  }
  if (!id) {
    root.innerHTML = emptyHtml('帖子不存在', '回广场看看别的吧');
    commentsSection.hidden = true;
    return;
  }

  root.innerHTML = loadingHtml();
  const { data, error } = await sb.from('post_feed').select('*').eq('id', id).maybeSingle();
  if (error || !data) {
    root.innerHTML = emptyHtml('帖子不存在或已被删除', '回广场看看别的吧');
    commentsSection.hidden = true;
    return;
  }

  const post = data;
  document.title = (post.title || '帖子') + ' · 英华小论坛';
  let comments = [];
  let replyTo = null;
  let pollData = [];

  bindPostCardEvents(root, ctx);

  /* ---------- 投票 ---------- */
  async function loadPoll() {
    if (!post.has_poll) { pollData = []; return; }
    const { data, error: e } = await sb.rpc('get_poll', { p_post_id: post.id });
    if (e) return;
    pollData = data || [];
    renderPoll();
  }

  function renderPoll() {
    const box = qs('#poll-box');
    if (!box) return;
    if (!pollData.length) { box.innerHTML = ''; return; }
    const total = pollData.reduce((a, o) => a + (o.votes || 0), 0);
    const voted = pollData.some((o) => o.mine);
    const canVote = canPost(ctx) && post.status === 'published';
    const reveal = voted || !ctx.user || !canVote;
    box.innerHTML = `<div class="poll">
      <div class="poll-meta">
        <span>投票 · 单选</span>
        <span>共 ${total} 票${voted && canVote ? ' · 点其他选项可改票' : ''}</span>
      </div>
      ${pollData.map((o) => {
        const pct = total ? Math.round(((o.votes || 0) / total) * 100) : 0;
        return `<button class="poll-option${o.mine ? ' is-voted' : ''}" type="button" data-vote="${esc(o.option_id)}" ${canVote ? '' : 'disabled'}>
          ${reveal ? `<span class="poll-bar" style="width:${pct}%"></span>` : ''}
          <span class="poll-text">${esc(o.label)}</span>
          ${reveal ? `<span class="poll-pct">${pct}%</span><span class="poll-count">${o.votes || 0} 票</span>` : ''}
        </button>`;
      }).join('')}
    </div>`;
  }

  root.addEventListener('click', async (e) => {
    const voteBtn = e.target.closest('[data-vote]');
    if (!voteBtn || !root.contains(voteBtn)) return;
    if (!ctx.user) { toast('登录后才能投票', 'warn'); return; }
    if (!canPost(ctx)) { toast('账号暂不可用，无法投票', 'warn'); return; }
    voteBtn.disabled = true;
    const { error: ve } = await sb.rpc('vote_poll', { p_post_id: post.id, p_option_id: voteBtn.dataset.vote });
    if (ve) { toast(ve.message || '投票失败', 'error'); voteBtn.disabled = false; return; }
    toast('已记录你的选择', 'ok');
    await loadPoll();
  });

  /* ---------- 正文 ---------- */
  async function renderPost() {
    const p = post;
    const staff = isStaff(ctx);
    const own = !!(ctx.user && p.author_id && p.author_id === ctx.user.id);
    const displayName = p.is_anonymous ? anonAlias(p.id) : (p.author_name || '用户');
    const profileHref = !p.is_anonymous && p.author_username
      ? `/user.html?username=${encodeURIComponent(p.author_username)}` : '';
    const roleBadge = p.is_anonymous ? ''
      : (p.author_role === 'admin'
        ? '<span class="badge badge-accent">管理员</span>'
        : p.author_role === 'mod' ? '<span class="badge badge-accent">版主</span>' : '');
    const boardLink = p.board_kind === 'confession'
      ? '/confession.html'
      : `/board.html?slug=${encodeURIComponent(p.board_slug)}`;
    const imgs = (p.images || []).map((u) => `<img src="${esc(u)}" alt="" loading="lazy" data-lightbox="${esc(u)}">`).join('');
    const statusNote = p.status === 'removed'
      ? `<div class="banner banner-bad" style="margin-bottom:12px">${icon('lock')}<div>该帖子已被移除${staff ? '（管理视图，普通用户看不到）' : ''}。</div></div>`
      : '';
    const realAuthor = staff && p.is_anonymous && p.author_username
      ? `<span class="badge badge-warn">真实作者 @${esc(p.author_username)}</span>` : '';
    const detailAvatarObj = p.is_anonymous ? { display_name: displayName } : { display_name: displayName, avatar_url: p.author_avatar };
    const authorAvatar = profileHref
      ? `<a href="${profileHref}" aria-hidden="true" tabindex="-1">${avatarHtml(detailAvatarObj, 40)}</a>`
      : avatarHtml(detailAvatarObj, 40);
    const authorNameHtml = profileHref
      ? `<a class="post-author" href="${profileHref}">${esc(displayName)}</a>`
      : `<span class="post-author">${esc(displayName)}</span>`;
    const pendingBadge = p.status !== 'published' && !staff && own ? '<span class="badge badge-bad">已删除</span>' : '';

    root.innerHTML = `
      ${statusNote}
      <article class="card post-detail">
        <div class="post-head">
          ${authorAvatar}
          <div class="post-meta">
            ${authorNameHtml}${!p.is_anonymous && p.author_is_owner ? ownerBadge() : ''}${roleBadge}${realAuthor}${pendingBadge}
            <a class="badge" href="${boardLink}">${esc(p.board_name)}</a>
            <time datetime="${esc(p.created_at)}" title="${esc(fmtDateTime(p.created_at))}">${esc(fmtTime(p.created_at))}</time>
          </div>
          ${own ? `<a class="icon-btn" href="/compose.html?id=${esc(p.id)}" title="编辑帖子" aria-label="编辑帖子">${icon('edit')}</a>` : ''}
        </div>
        ${p.title ? `<h1 class="post-title">${esc(p.title)}</h1>` : ''}
        <div class="post-content">${esc(p.content)}</div>
        ${imgs ? `<div class="post-detail-images">${imgs}</div>` : ''}
        <div id="poll-box"></div>
        <div class="post-foot">
          <span class="small muted">${p.is_anonymous ? '匿名发布' : ''}</span>
          <span class="spacer"></span>
          <button class="fb-btn" type="button" data-like-post="${esc(p.id)}" id="detail-like" aria-label="点赞">${icon('heart')}<span class="fb-count">${p.like_count ?? 0}</span></button>
          <a class="fb-btn" href="#comments-section" aria-label="评论">${icon('comment')}<span>${p.comment_count ?? 0}</span></a>
          <button class="fb-btn" type="button" id="btn-share" aria-label="分享">${icon('share')}分享</button>
          ${ctx.user && !own ? `<button class="fb-btn" type="button" data-report-post="${esc(p.id)}" aria-label="举报">${icon('flag')}举报</button>` : ''}
        </div>
        ${(own || staff) ? `<div class="staff-bar">
          ${staff && p.status === 'published' ? `<button class="btn btn-danger btn-sm" type="button" id="btn-remove-post">${icon('trash')}移除帖子</button>` : ''}
          ${staff && p.status === 'removed' ? `<button class="btn btn-ghost btn-sm" type="button" id="btn-restore-post">${icon('check')}恢复帖子</button>` : ''}
          ${staff ? `<button class="btn btn-ghost btn-sm" type="button" id="btn-pin-post">${icon('pin')}${p.is_pinned ? '取消置顶' : '置顶'}</button>` : ''}
          ${own && !staff && p.status === 'published' ? `<button class="btn btn-danger btn-sm" type="button" id="btn-delete-post">${icon('trash')}删除帖子</button>` : ''}
        </div>` : ''}
      </article>`;

    if (ctx.user) {
      const { data: liked } = await sb.from('post_likes').select('post_id')
        .eq('post_id', p.id).eq('user_id', ctx.user.id).maybeSingle();
      if (liked) qs('#detail-like')?.classList.add('is-liked');
    }

    qs('#btn-share')?.addEventListener('click', () => openShareModal(post, ctx));

    qs('#btn-delete-post')?.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: '删除帖子', message: '删除后其他同学将看不到这篇帖子。', confirmText: '删除', danger: true }))) return;
      const { error: de } = await sb.from('posts').update({ status: 'removed' }).eq('id', p.id);
      if (de) return toast(de.message, 'error');
      toast('帖子已删除', 'ok');
      setTimeout(() => { location.href = '/'; }, 500);
    });
    qs('#btn-remove-post')?.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: '移除帖子', message: '移除后普通用户将看不到这篇帖子。', confirmText: '移除', danger: true }))) return;
      const { error: de } = await sb.from('posts').update({ status: 'removed' }).eq('id', p.id);
      if (de) return toast(de.message, 'error');
      post.status = 'removed';
      toast('已移除', 'ok');
      await renderPost();
    });
    qs('#btn-restore-post')?.addEventListener('click', async () => {
      const { error: de } = await sb.from('posts').update({ status: 'published' }).eq('id', p.id);
      if (de) return toast(de.message, 'error');
      post.status = 'published';
      toast('已恢复', 'ok');
      await renderPost();
    });
    qs('#btn-pin-post')?.addEventListener('click', async () => {
      const { error: de } = await sb.from('posts').update({ is_pinned: !post.is_pinned }).eq('id', p.id);
      if (de) return toast(de.message, 'error');
      post.is_pinned = !post.is_pinned;
      toast(post.is_pinned ? '已置顶' : '已取消置顶', 'ok');
      await renderPost();
    });

    await loadPoll();
  }

  /* ---------- 评论 ---------- */
  function commentHtml(c) {
    const isAnonC = !!c.is_anonymous;
    const displayName = isAnonC ? anonAlias(c.id) : (c.author_name || '用户');
    const href = !isAnonC && c.author_username
      ? `/user.html?username=${encodeURIComponent(c.author_username)}` : '';
    const roleBadge = isAnonC ? '' : (c.author_role === 'admin'
      ? ' <span class="badge badge-accent">管理员</span>'
      : c.author_role === 'mod' ? ' <span class="badge badge-accent">版主</span>' : '');
    const ownerTagC = !isAnonC && c.author_is_owner ? ownerBadge() : '';
    const realAuthorTagC = isAnonC && c.author_username && isStaff(ctx)
      ? ` <span class="badge badge-warn" title="仅管理员可见">真实作者 @${esc(c.author_username)}</span>` : '';
    const avatarObjC = isAnonC ? { display_name: displayName } : { display_name: displayName, avatar_url: c.author_avatar };
    const parent = c.reply_to_id ? comments.find((x) => x.id === c.reply_to_id) : null;
    const parentName = parent
      ? (parent.is_anonymous ? anonAlias(parent.id) : (parent.author_name || '用户')) : '';
    const own = !!(ctx.user && c.author_id === ctx.user.id);
    const nameHtml = href
      ? `<a class="comment-author" href="${href}">${esc(displayName)}</a>`
      : `<span class="comment-author">${esc(displayName)}</span>`;

    return `<div class="comment" data-comment-id="${esc(c.id)}">
      ${href
        ? `<a href="${href}" aria-hidden="true" tabindex="-1">${avatarHtml(avatarObjC, 32)}</a>`
        : avatarHtml(avatarObjC, 32)}
      <div class="comment-body">
        <div class="comment-head">${nameHtml}${ownerTagC}${roleBadge}${realAuthorTagC}<time datetime="${esc(c.created_at)}" title="${esc(fmtDateTime(c.created_at))}">${esc(fmtTime(c.created_at))}</time></div>
        ${parent ? `<div class="comment-reply-quote">回复 ${esc(parentName)}：${esc(String(parent.content || '').slice(0, 120))}</div>` : ''}
        <div class="comment-content">${esc(c.content)}</div>
        <div class="comment-actions">
          <button class="fb-btn${c._liked ? ' is-liked' : ''}" type="button" data-like-comment="${esc(c.id)}" aria-label="点赞">${icon('heart')}<span class="fb-count">${c.like_count ?? 0}</span></button>
          ${ctx.user ? `<button class="fb-btn" type="button" data-reply="${esc(c.id)}">${icon('reply')}回复</button>` : ''}
          ${ctx.user && !own ? `<button class="fb-btn" type="button" data-report-comment="${esc(c.id)}">${icon('flag')}举报</button>` : ''}
          ${(own || isStaff(ctx)) ? `<button class="fb-btn" type="button" data-delete-comment="${esc(c.id)}">${icon('trash')}删除</button>` : ''}
        </div>
      </div>
    </div>`;
  }

  async function renderComments() {
    const listEl = qs('#comment-list');
    const countEl = qs('#comment-count');
    const { data, error: ce } = await sb.from('comment_feed').select('*')
      .eq('post_id', post.id).eq('status', 'published')
      .order('created_at', { ascending: true }).limit(500);
    if (ce) { listEl.innerHTML = emptyHtml('评论加载失败', ce.message); return; }

    comments = data || [];
    if (ctx.user && comments.length) {
      const ids = comments.map((c) => c.id);
      const { data: likes } = await sb.from('comment_likes').select('comment_id')
        .eq('user_id', ctx.user.id).in('comment_id', ids);
      const set = new Set((likes || []).map((r) => r.comment_id));
      comments.forEach((c) => { c._liked = set.has(c.id); });
    }

    countEl.textContent = comments.length ? `（${comments.length}）` : '';
    listEl.innerHTML = comments.length
      ? comments.map(commentHtml).join('')
      : '<div class="empty" style="padding:26px 0"><b>还没有评论</b><span>来说两句吧</span></div>';
  }

  function replyChipHtml() {
    if (!replyTo) return '';
    return `<span class="reply-chip">回复 ${esc(replyTo.name)}<button type="button" data-cancel-reply aria-label="取消回复">${icon('close', 12)}</button></span>`;
  }

  function renderCommentForm() {
    const wrap = qs('#comment-form-wrap');
    if (post.status !== 'published') {
      wrap.innerHTML = `<div class="form-note" style="margin-top:14px">帖子已移除，不能再评论。</div>`;
      return;
    }
    if (!ctx.user) {
      wrap.innerHTML = `<div class="form-note" style="margin-top:14px">想评论？<a href="${loginUrl()}">登录</a> 或 <a href="/register.html">注册</a> 后参与讨论。</div>`;
      return;
    }
    if (!canPost(ctx)) {
      wrap.innerHTML = `<div style="margin-top:14px">${accountNoticeHtml(ctx)}</div>`;
      return;
    }
    wrap.innerHTML = `<form class="comment-form" id="comment-form">
      <div class="comment-form-foot">
        <span id="reply-chip-slot">${replyChipHtml()}</span>
        <label class="check"><input type="checkbox" id="comment-anon" ${post.board_kind === 'confession' ? 'checked' : ''}> 匿名评论</label>
      </div>
      <textarea class="textarea" id="comment-content" maxlength="2000" placeholder="友善评论，理性发言…"></textarea>
      <div class="comment-form-foot">
        <span class="form-error" id="comment-error"></span>
        <span style="flex:1"></span>
        <button class="btn btn-primary" type="submit" id="comment-submit">发表评论</button>
      </div>
    </form>`;
  }

  commentsSection.addEventListener('click', async (e) => {
    const replyBtn = e.target.closest('[data-reply]');
    if (replyBtn) {
      if (!ctx.user) { toast('登录后才能回复', 'warn'); return; }
      const c = comments.find((x) => x.id === replyBtn.dataset.reply);
      if (!c) return;
      replyTo = { id: c.id, name: c.is_anonymous ? anonAlias(c.id) : (c.author_name || '用户') };
      const slot = qs('#reply-chip-slot');
      if (slot) slot.innerHTML = replyChipHtml();
      qs('#comment-content')?.focus();
      return;
    }

    const cancelReply = e.target.closest('[data-cancel-reply]');
    if (cancelReply) {
      replyTo = null;
      const slot = qs('#reply-chip-slot');
      if (slot) slot.innerHTML = '';
      return;
    }

    const likeBtn = e.target.closest('[data-like-comment]');
    if (likeBtn) {
      if (!ctx.user) { toast('登录后才能点赞', 'warn'); return; }
      if (!canPost(ctx)) { toast('账号暂不可用，无法点赞', 'warn'); return; }
      const cid = likeBtn.dataset.likeComment;
      likeBtn.disabled = true;
      const { data: existing } = await sb.from('comment_likes').select('comment_id')
        .eq('comment_id', cid).eq('user_id', ctx.user.id).maybeSingle();
      let le;
      if (existing) {
        ({ error: le } = await sb.from('comment_likes').delete().eq('comment_id', cid).eq('user_id', ctx.user.id));
      } else {
        ({ error: le } = await sb.from('comment_likes').insert({ comment_id: cid, user_id: ctx.user.id }));
      }
      likeBtn.disabled = false;
      if (le) { toast(le.message, 'error'); return; }
      const { data: row } = await sb.from('comment_feed').select('like_count').eq('id', cid).maybeSingle();
      likeBtn.classList.toggle('is-liked', !existing);
      if (!existing) heartBurst(likeBtn);
      const cnt = likeBtn.querySelector('.fb-count');
      if (cnt && row) cnt.textContent = row.like_count;
      return;
    }

    const delBtn = e.target.closest('[data-delete-comment]');
    if (delBtn) {
      if (!(await confirmDialog({ title: '删除评论', message: '确定删除这条评论吗？', confirmText: '删除', danger: true }))) return;
      const cid = delBtn.dataset.deleteComment;
      const { error: de } = await sb.from('comments').delete().eq('id', cid);
      if (de) { toast(de.message, 'error'); return; }
      toast('评论已删除', 'ok');
      if (replyTo && replyTo.id === cid) replyTo = null;
      await renderComments();
      const slot = qs('#reply-chip-slot');
      if (slot) slot.innerHTML = replyChipHtml();
      return;
    }

    const repBtn = e.target.closest('[data-report-comment]');
    if (repBtn) {
      openReportModal('comment', repBtn.dataset.reportComment, ctx);
    }
  });

  commentsSection.addEventListener('submit', async (e) => {
    if (e.target.id !== 'comment-form') return;
    e.preventDefault();
    if (!canPost(ctx)) { toast('账号暂不可用', 'warn'); return; }
    const ta = qs('#comment-content');
    const content = ta.value.trim();
    const errEl = qs('#comment-error');
    if (!content) { errEl.textContent = '写点内容吧'; ta.focus(); return; }
    const anonEl = qs('#comment-anon');
    const btn = qs('#comment-submit');
    btn.disabled = true;
    btn.textContent = '发表中…';
    errEl.textContent = '';
    const { error: ce } = await sb.from('comments').insert({
      post_id: post.id,
      author_id: ctx.user.id,
      content,
      is_anonymous: anonEl ? anonEl.checked : false,
      reply_to_id: replyTo ? replyTo.id : null,
    });
    btn.disabled = false;
    btn.textContent = '发表评论';
    if (ce) { errEl.textContent = ce.message || '评论失败'; return; }
    replyTo = null;
    ta.value = '';
    toast('评论成功', 'ok');
    await renderComments();
    renderCommentForm();
    const { data: row } = await sb.from('post_feed').select('comment_count').eq('id', post.id).maybeSingle();
    if (row) post.comment_count = row.comment_count;
  });

  await renderPost();
  await renderComments();
  renderCommentForm();
});
