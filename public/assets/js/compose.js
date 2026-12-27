// 发帖 / 编辑帖子
import {
  sb, CONFIG, boot, qs, esc, param, toast, canPost, accountNoticeHtml, isStaff,
  uploadMedia, icon, loginUrl,
} from './core.js';

boot('', async (ctx) => {
  const form = qs('#compose-form');
  if (!ctx.user) { location.href = loginUrl(); return; }

  const noticeEl = qs('#compose-notice');
  const notice = accountNoticeHtml(ctx);
  if (notice) noticeEl.innerHTML = `<div style="margin-bottom:14px">${notice}</div>`;
  if (!canPost(ctx)) { form.hidden = true; return; }

  const editId = param('id');
  const boardParam = param('board');
  const boardSelect = qs('#post-board');
  const titleEl = qs('#post-title');
  const contentEl = qs('#post-content');
  const anonEl = qs('#post-anon');
  const anonHint = qs('#anon-hint');
  const thumbsEl = qs('#img-thumbs');
  const imgInput = qs('#img-input');
  const pollEnable = qs('#poll-enable');
  const pollBuilder = qs('#poll-builder');
  const pollRowsEl = qs('#poll-rows');
  const pollToggleWrap = qs('#poll-toggle-wrap');
  const errorEl = qs('#compose-error');
  const submitBtn = qs('#submit-btn');
  const countEl = qs('#content-count');
  const cancelBtn = qs('#cancel-btn');

  let images = [];
  let uploading = 0;
  let editing = null;

  /* ---------- 板块 ---------- */
  const { data: boards, error: bErr } = await sb.from('boards')
    .select('id,slug,name,kind,sort_order').eq('is_active', true).order('sort_order');
  if (bErr || !boards || !boards.length) {
    errorEl.textContent = '板块加载失败，请稍后刷新重试';
    submitBtn.disabled = true;
    return;
  }

  function boardOptionHtml(b) {
    return `<option value="${b.id}">${esc(b.name)}${b.kind === 'confession' ? '（匿名）' : ''}</option>`;
  }
  function selectedBoard() {
    return boards.find((b) => String(b.id) === boardSelect.value) || null;
  }
  function syncAnon() {
    const b = selectedBoard();
    if (b && b.kind === 'confession') {
      anonEl.checked = true;
      anonEl.disabled = true;
      anonHint.textContent = '表白墙只能匿名发布，外面只显示随机代号';
    } else if (!editing) {
      anonEl.disabled = false;
      anonHint.textContent = '';
    }
  }

  if (editId) {
    const { data: p, error } = await sb.from('posts').select('*').eq('id', editId).maybeSingle();
    if (error || !p) {
      errorEl.textContent = '帖子不存在或已被删除';
      form.hidden = true;
      return;
    }
    if (p.author_id !== ctx.user.id && !isStaff(ctx)) {
      errorEl.textContent = '只能编辑自己的帖子';
      form.hidden = true;
      return;
    }
    editing = p;
    document.title = '编辑帖子 · 英华小论坛';
    qs('#compose-title').textContent = '编辑帖子';
    qs('#compose-sub').textContent = '可以修改标题、正文和图片；投票选项发布后不能改';
    titleEl.value = p.title || '';
    contentEl.value = p.content || '';
    anonEl.checked = !!p.is_anonymous;
    images = Array.isArray(p.images) ? p.images.slice(0, CONFIG.MAX_IMAGES) : [];
    boardSelect.innerHTML = boards.map(boardOptionHtml).join('');
    boardSelect.value = String(p.board_id);
    boardSelect.disabled = true;
    pollToggleWrap.hidden = true;
    pollBuilder.hidden = true;
    submitBtn.textContent = '保存修改';
    cancelBtn.href = `/post.html?id=${p.id}`;
  } else {
    const ordered = [...boards.filter((b) => b.kind === 'forum'), ...boards.filter((b) => b.kind === 'confession')];
    boardSelect.innerHTML = ordered.map(boardOptionHtml).join('');
    const pre = boardParam ? boards.find((b) => b.slug === boardParam) : boards.find((b) => b.slug === CONFIG.DEFAULT_BOARD);
    if (pre) boardSelect.value = String(pre.id);
  }
  boardSelect.addEventListener('change', syncAnon);
  syncAnon();

  /* ---------- 正文计数 ---------- */
  function updateCount() { countEl.textContent = `${contentEl.value.length} / 8000`; }
  contentEl.addEventListener('input', updateCount);
  updateCount();

  /* ---------- 图片 ---------- */
  function renderThumbs() {
    const addBtn = images.length < CONFIG.MAX_IMAGES
      ? `<button type="button" class="img-add" id="img-add" ${uploading > 0 ? 'disabled' : ''}>${uploading > 0 ? '上传中…' : `${icon('image')}<span>添加图片</span>`}</button>`
      : '';
    thumbsEl.innerHTML = images.map((u, i) => `
      <div class="img-thumb">
        <img src="${esc(u)}" alt="">
        <button type="button" data-remove-img="${i}" aria-label="移除图片">${icon('close', 12)}</button>
      </div>`).join('') + addBtn;
  }

  thumbsEl.addEventListener('click', (e) => {
    if (e.target.closest('#img-add')) { imgInput.click(); return; }
    const rm = e.target.closest('[data-remove-img]');
    if (rm) {
      images.splice(Number(rm.dataset.removeImg), 1);
      renderThumbs();
    }
  });

  imgInput.addEventListener('change', async () => {
    const files = [...(imgInput.files || [])];
    imgInput.value = '';
    if (!files.length) return;
    for (const f of files) {
      if (images.length >= CONFIG.MAX_IMAGES) {
        toast(`最多 ${CONFIG.MAX_IMAGES} 张图片`, 'warn');
        break;
      }
      uploading += 1;
      renderThumbs();
      try {
        const url = await uploadMedia(f, ctx);
        images.push(url);
      } catch (err) {
        toast(err.message || '上传失败', 'error');
      }
      uploading -= 1;
      renderThumbs();
    }
  });
  renderThumbs();

  /* ---------- 投票 ---------- */
  function addPollRow(text = '') {
    if (pollRowsEl.children.length >= 10) {
      toast('最多 10 个选项', 'warn');
      return;
    }
    const row = document.createElement('div');
    row.className = 'poll-row';
    row.innerHTML = `
      <input class="input" maxlength="80" placeholder="选项 ${pollRowsEl.children.length + 1}">
      <button type="button" class="icon-btn" aria-label="移除选项">${icon('close', 13)}</button>`;
    row.querySelector('input').value = text;
    pollRowsEl.appendChild(row);
  }

  pollEnable.addEventListener('change', () => {
    pollBuilder.hidden = !pollEnable.checked;
    if (pollEnable.checked && pollRowsEl.children.length === 0) {
      addPollRow();
      addPollRow();
    }
  });

  qs('#poll-add').addEventListener('click', () => addPollRow());
  pollRowsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button.icon-btn');
    if (btn) btn.closest('.poll-row').remove();
  });

  /* ---------- 提交 ---------- */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    if (uploading > 0) { errorEl.textContent = '图片还在上传，稍等一下再发布'; return; }

    const board = selectedBoard();
    if (!board) { errorEl.textContent = '请选择板块'; return; }

    const title = titleEl.value.trim();
    const content = contentEl.value.trim();
    if (!content) { errorEl.textContent = '写点正文再发布吧'; contentEl.focus(); return; }

    let pollOpts = [];
    if (!editing && pollEnable.checked) {
      pollOpts = [...pollRowsEl.querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean);
      if (pollOpts.length < 2) { errorEl.textContent = '投票至少需要 2 个选项'; return; }
    }

    submitBtn.disabled = true;
    submitBtn.textContent = editing ? '保存中…' : '发布中…';

    try {
      if (editing) {
        const { error } = await sb.from('posts').update({
          title,
          content,
          is_anonymous: anonEl.checked,
          images,
        }).eq('id', editing.id);
        if (error) throw error;
        toast('已保存修改', 'ok');
        location.href = `/post.html?id=${editing.id}`;
        return;
      }

      const { data: created, error } = await sb.from('posts').insert({
        board_id: board.id,
        author_id: ctx.user.id,
        title,
        content,
        is_anonymous: anonEl.checked,
        images,
      }).select('id').single();
      if (error) throw error;

      if (pollOpts.length) {
        const rows = pollOpts.map((text, i) => ({ post_id: created.id, text, ord: i }));
        const { error: pErr } = await sb.from('poll_options').insert(rows);
        if (pErr) toast('帖子已发布，但投票创建失败：' + pErr.message, 'error');
      }

      toast('发布成功', 'ok');
      location.href = `/post.html?id=${created.id}`;
    } catch (err) {
      errorEl.textContent = err?.message || '发布失败，请重试';
      submitBtn.disabled = false;
      submitBtn.textContent = editing ? '保存修改' : '发布';
    }
  });
});
