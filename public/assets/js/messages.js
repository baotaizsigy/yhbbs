// 私信：会话列表 + 聊天窗口 + 轮询新消息 + 搜索找人 + 引用消息 + 发送图片
import {
  sb, boot, qs, esc, param, fmtTime, avatarHtml, icon, toast, accountNoticeHtml,
  canPost, syncUnreadBadge, loginUrl, getProfileByUsername, uploadMedia, bindLightbox,
} from './core.js';

boot('messages', async (ctx) => {
  if (!ctx.user) { location.href = loginUrl(); return; }

  const layout = qs('#msg-layout');
  const listEl = qs('#msg-list');
  const emptyEl = qs('#msg-empty');
  const chatEl = qs('#msg-chat');
  const noticeEl = qs('#msg-notice');
  const an = accountNoticeHtml(ctx);
  if (an) noticeEl.innerHTML = `<div style="margin-bottom:14px">${an}</div>`;

  let convs = [];
  let peer = null;
  let lastAt = null;
  let seen = new Set();
  let msgMap = new Map();   // id → 消息对象（引用按钮用）
  let quoteMsg = null;      // 待引用的消息
  let pendingImage = null;  // 已上传待发送的图片 URL
  let sending = false;

  const quoteSnapshot = (m) => {
    const text = (m.content || '').trim();
    if (text) return text.slice(0, 80) + (text.length > 80 ? '…' : '');
    return m.image_url ? '[图片]' : '[消息]';
  };

  function bubbleHtml(m, idx = 0) {
    const mine = m.sender_id === ctx.user.id;
    const quote = m.reply_quote
      ? `<div class="bubble-quote">${icon('reply', 12)}<span title="${esc(m.reply_quote)}">${esc(m.reply_quote)}</span></div>` : '';
    const img = m.image_url
      ? `<img class="bubble-img" src="${esc(m.image_url)}" alt="图片" loading="lazy" data-lightbox="${esc(m.image_url)}">` : '';
    const text = m.content ? `<div class="bubble-text">${esc(m.content)}</div>` : '';
    const time = `<time datetime="${esc(m.created_at)}" title="${esc(m.created_at)}">${esc(fmtTime(m.created_at))}</time>`;
    return `<div class="bubble-row ${mine ? 'is-me' : 'is-peer'}" style="--i:${idx}"><div class="bubble ${mine ? 'is-me' : 'is-peer'}" data-mid="${esc(m.id)}">${quote}${img}${text}${time}</div><button class="bubble-quote-btn" type="button" data-quote="${esc(m.id)}" aria-label="引用这条消息">${icon('reply', 12)}引用</button></div>`;
  }
  function scrollBottom() {
    requestAnimationFrame(() => {
      const el = qs('#msg-thread');
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  let convsSig = '';
  function renderConvs() {
    const sig = JSON.stringify([peer && peer.id, convs.map((c) => [c.peer_id, c.peer_username, c.peer_display_name, c.peer_avatar_url, c.last_at, c.last_content, c.unread])]);
    if (sig === convsSig) return;
    convsSig = sig;
    if (!convs.length) {
      listEl.innerHTML = '<div class="empty" style="padding:28px 12px"><b>还没有私信</b><span>用上方搜索框找到同学，直接开聊</span></div>';
      return;
    }
    listEl.innerHTML = convs.map((c, i) => {
      const name = c.peer_display_name || c.peer_username;
      const active = peer && peer.id === c.peer_id;
      return `<button class="msg-item${active ? ' is-active' : ''}" type="button" data-peer="${esc(c.peer_username)}" style="--i:${i}">
        ${avatarHtml({ display_name: name, avatar_url: c.peer_avatar_url }, 38)}
        <span class="msg-item-main">
          <span class="msg-item-top"><span class="msg-item-name">${esc(name)}</span><time>${esc(fmtTime(c.last_at))}</time></span>
          <span class="msg-item-last">${esc(c.last_content || '')}</span>
        </span>
        ${c.unread ? `<span class="nav-dot">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}
      </button>`;
    }).join('');
  }

  async function loadConversations() {
    const { data, error } = await sb.rpc('get_my_conversations');
    if (error) return;
    convs = data || [];
    renderConvs();
  }

  async function markRead() {
    if (!peer) return;
    const { error } = await sb.from('messages').update({ read_at: new Date().toISOString() })
      .eq('receiver_id', ctx.user.id).eq('sender_id', peer.id).is('read_at', null);
    if (!error) {
      syncUnreadBadge();
      loadConversations();
    }
  }

  function rememberMsgs(list) {
    list.forEach((m) => msgMap.set(m.id, m));
  }

  async function loadMessages(replace) {
    if (!peer) return;
    const thread = qs('#msg-thread');
    if (!thread) return;
    const me = ctx.user.id;
    let q = sb.from('messages').select('*')
      .or(`and(sender_id.eq.${me},receiver_id.eq.${peer.id}),and(sender_id.eq.${peer.id},receiver_id.eq.${me})`)
      .order('created_at', { ascending: true });
    if (replace) {
      q = q.limit(300);
    } else if (lastAt) {
      q = q.gt('created_at', lastAt);
    } else {
      return;
    }
    const { data, error } = await q;
    if (error) return;
    const msgs = data || [];

    if (replace) {
      seen = new Set(msgs.map((m) => m.id));
      msgMap = new Map();
      rememberMsgs(msgs);
      thread.innerHTML = msgs.length
        ? msgs.map((m, i) => bubbleHtml(m, i)).join('')
        : '<div class="msg-empty" style="min-height:200px"><div>还没有消息，打个招呼吧 👋</div></div>';
      if (msgs.length) lastAt = msgs[msgs.length - 1].created_at;
      scrollBottom();
      return;
    }

    const fresh = msgs.filter((m) => !seen.has(m.id));
    if (!fresh.length) return;
    fresh.forEach((m) => seen.add(m.id));
    rememberMsgs(fresh);
    const emptyTip = thread.querySelector('.msg-empty');
    if (emptyTip) emptyTip.remove();
    thread.insertAdjacentHTML('beforeend', fresh.map((m, i) => bubbleHtml(m, i)).join(''));
    lastAt = fresh[fresh.length - 1].created_at;
    scrollBottom();
    if (fresh.some((m) => m.receiver_id === me)) markRead();
  }

  function renderQuoteBar() {
    const bar = qs('#quote-bar');
    if (!bar) return;
    if (!quoteMsg) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = `${icon('reply', 13)}<span class="quote-bar-text">${esc(quoteSnapshot(quoteMsg))}</span><button type="button" id="quote-cancel" aria-label="取消引用">${icon('close', 12)}</button>`;
    qs('#quote-cancel')?.addEventListener('click', () => { quoteMsg = null; renderQuoteBar(); });
  }

  function renderAttachBar() {
    const bar = qs('#attach-bar');
    if (!bar) return;
    if (!pendingImage) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = `<img src="${esc(pendingImage)}" alt="待发送图片预览"><button type="button" id="attach-cancel" aria-label="移除图片">${icon('close', 12)}</button>`;
    qs('#attach-cancel')?.addEventListener('click', () => { pendingImage = null; renderAttachBar(); });
  }

  async function sendMessage() {
    const input = qs('#msg-input');
    if (!input || !peer || sending) return;
    const content = input.value.trim();
    if (!content && !pendingImage) return;
    if (!canPost(ctx)) { toast('账号暂不可用，无法发送', 'warn'); return; }
    const btn = qs('#msg-send');
    if (btn) btn.disabled = true;
    sending = true;
    const payload = {
      sender_id: ctx.user.id,
      receiver_id: peer.id,
      content,
      ...(quoteMsg ? { reply_to_id: quoteMsg.id, reply_quote: quoteSnapshot(quoteMsg) } : {}),
      ...(pendingImage ? { image_url: pendingImage } : {}),
    };
    const { data: msg, error } = await sb.from('messages').insert(payload).select('*').single();
    sending = false;
    if (btn) btn.disabled = false;
    if (error) { toast(error.message || '发送失败', 'error'); return; }

    input.value = '';
    input.style.height = '42px';
    quoteMsg = null;
    pendingImage = null;
    renderQuoteBar();
    renderAttachBar();
    const thread = qs('#msg-thread');
    const emptyTip = thread.querySelector('.msg-empty');
    if (emptyTip) emptyTip.remove();
    seen.add(msg.id);
    rememberMsgs([msg]);
    thread.insertAdjacentHTML('beforeend', bubbleHtml(msg));
    lastAt = msg.created_at;
    scrollBottom();
    loadConversations();
  }

  async function pickImage() {
    const fileEl = qs('#msg-file');
    if (!fileEl) return;
    fileEl.value = '';
    fileEl.click();
    fileEl.onchange = async () => {
      const file = fileEl.files && fileEl.files[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) { toast('只能发送图片', 'warn'); return; }
      if (file.size > 25 * 1024 * 1024) { toast('图片不能超过 25MB', 'warn'); return; }
      const attachBtn = qs('#msg-attach');
      const oldHtml = attachBtn ? attachBtn.innerHTML : '';
      if (attachBtn) { attachBtn.disabled = true; attachBtn.innerHTML = '<span class="spinner" style="width:16px;height:16px;border-width:2px;margin:0"></span>'; }
      try {
        pendingImage = await uploadMedia(file, ctx);
        renderAttachBar();
      } catch (e) {
        toast(e?.message || '图片上传失败', 'error');
      } finally {
        if (attachBtn) { attachBtn.disabled = false; attachBtn.innerHTML = oldHtml; }
      }
    };
  }

  function bindForm() {
    const form = qs('#msg-form');
    const input = qs('#msg-input');
    if (!form || !input) return;
    input.addEventListener('input', () => {
      input.style.height = '42px';
      input.style.height = Math.min(120, Math.max(42, input.scrollHeight)) + 'px';
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendMessage();
      }
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      sendMessage();
    });
    qs('#msg-attach')?.addEventListener('click', pickImage);
    // 引用交互：手机长按气泡在右侧弹引用按钮，电脑右键气泡直接引用
    const thread = qs('#msg-thread');
    let lpTimer = null;
    let lastTouchAt = 0;
    const hideQuoteBtns = () => thread.querySelectorAll('.bubble-row.open-quote').forEach((r) => r.classList.remove('open-quote'));
    const quoteById = (id) => {
      const m = msgMap.get(id);
      if (m) { quoteMsg = m; renderQuoteBar(); qs('#msg-input')?.focus(); }
    };
    thread.addEventListener('touchstart', (e) => {
      lastTouchAt = Date.now();
      const bubble = e.target.closest('.bubble');
      if (!bubble) return;
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => {
        hideQuoteBtns();
        bubble.closest('.bubble-row')?.classList.add('open-quote');
        if (navigator.vibrate) navigator.vibrate(15);
      }, 450);
    }, { passive: true });
    thread.addEventListener('touchmove', () => { clearTimeout(lpTimer); hideQuoteBtns(); }, { passive: true });
    thread.addEventListener('touchend', () => { clearTimeout(lpTimer); }, { passive: true });
    thread.addEventListener('touchcancel', () => { clearTimeout(lpTimer); }, { passive: true });
    thread.addEventListener('contextmenu', (e) => {
      const bubble = e.target.closest('.bubble');
      if (!bubble) return;
      e.preventDefault();
      if (Date.now() - lastTouchAt < 800) return; // Android 长按也会触发 contextmenu，交给长按逻辑
      quoteById(bubble.dataset.mid);
    });
    thread.addEventListener('click', (e) => {
      const qBtn = e.target.closest('[data-quote]');
      if (qBtn) { hideQuoteBtns(); quoteById(qBtn.dataset.quote); return; }
      hideQuoteBtns();
    });
    bindLightbox(thread);
  }

  async function openPeer(p) {
    peer = p;
    lastAt = null;
    seen = new Set();
    msgMap = new Map();
    quoteMsg = null;
    pendingImage = null;
    renderConvs();
    layout.classList.add('is-chat-open');
    emptyEl.hidden = true;
    chatEl.hidden = false;
    const profileUrl = `/user.html?username=${encodeURIComponent(p.username)}`;
    chatEl.innerHTML = `
      <div class="msg-head">
        <button class="icon-btn msg-back" id="msg-back" type="button" aria-label="返回会话列表">${icon('back')}</button>
        <a href="${profileUrl}" tabindex="-1" aria-hidden="true">${avatarHtml(p, 34)}</a>
        <div class="grow">
          <div class="msg-head-name"><a href="${profileUrl}">${esc(p.display_name || p.username)}</a></div>
          <div class="small muted">@${esc(p.username)}</div>
        </div>
      </div>
      <div class="msg-hint">手机长按 / 电脑右键气泡可引用回复</div>
      <div class="msg-thread" id="msg-thread"></div>
      ${canPost(ctx) ? `<form class="msg-form" id="msg-form">
        <div class="quote-bar" id="quote-bar" hidden></div>
        <div class="attach-bar" id="attach-bar" hidden></div>
        <div class="msg-form-row">
          <button class="icon-btn msg-attach" type="button" id="msg-attach" aria-label="发送图片" title="发送图片">${icon('image')}</button>
          <textarea class="textarea" id="msg-input" maxlength="2000" rows="1" placeholder="写点消息…（Enter 发送，Shift+Enter 换行）"></textarea>
          <button class="btn btn-primary" type="submit" id="msg-send" aria-label="发送">${icon('send')}发送</button>
        </div>
        <input type="file" id="msg-file" accept="image/*" hidden>
      </form>` : ''}`;
    qs('#msg-back')?.addEventListener('click', () => {
      layout.classList.remove('is-chat-open');
    });
    bindForm();
    await loadMessages(true);
    markRead();
  }

  async function openByUsername(username) {
    if (!username) return;
    if (peer && peer.username === username) return;
    if (ctx.profile && ctx.profile.username === username) {
      toast('不能给自己发私信', 'warn');
      return;
    }
    let p = null;
    const conv = convs.find((c) => c.peer_username === username);
    if (conv) {
      p = { id: conv.peer_id, username: conv.peer_username, display_name: conv.peer_display_name, avatar_url: conv.peer_avatar_url };
    } else {
      p = await getProfileByUsername(username);
    }
    if (!p) { toast('用户不存在', 'error'); return; }
    await openPeer(p);
  }

  /* ---------- 侧栏搜索找人 ---------- */
  let searchTimer = null;
  const searchInput = qs('#msg-search');
  const searchResults = qs('#msg-search-results');
  function hideSearch() { if (searchResults) searchResults.hidden = true; }
  async function doSearch(kw) {
    const clean = kw.replace(/[,()'"%\\]/g, ' ').trim();
    if (!clean || !searchResults) { hideSearch(); return; }
    try {
      const { data, error } = await sb.from('profiles')
        .select('id,username,display_name,avatar_url')
        .or(`username.ilike.%${clean}%,display_name.ilike.%${clean}%`)
        .eq('approved', true)
        .neq('id', ctx.user.id)
        .limit(8);
      if (error) throw error;
      const users = data || [];
      searchResults.hidden = false;
      searchResults.innerHTML = users.length
        ? users.map((u, i) => `
          <button class="msg-search-item" type="button" data-open="${esc(u.username)}" style="--i:${i}">
            ${avatarHtml(u, 32)}
            <span class="msg-search-main">
              <span class="msg-search-name">${esc(u.display_name || u.username)}</span>
              <span class="msg-search-handle">@${esc(u.username)}</span>
            </span>
          </button>`).join('')
        : '<div class="msg-search-empty">没找到这位同学，换个关键词试试</div>';
    } catch { hideSearch(); }
  }
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      const kw = searchInput.value.trim();
      if (!kw) { hideSearch(); return; }
      searchTimer = setTimeout(() => doSearch(kw), 280);
    });
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.trim() && searchResults && !searchResults.hidden) return;
      if (searchInput.value.trim()) doSearch(searchInput.value.trim());
    });
    document.addEventListener('click', (e) => {
      if (searchResults && !searchResults.contains(e.target) && e.target !== searchInput) hideSearch();
    });
  }
  if (searchResults) {
    searchResults.addEventListener('click', (e) => {
      const item = e.target.closest('[data-open]');
      if (!item) return;
      hideSearch();
      if (searchInput) searchInput.value = '';
      openByUsername(item.dataset.open);
    });
  }

  listEl.addEventListener('click', (e) => {
    const item = e.target.closest('[data-peer]');
    if (item) openByUsername(item.dataset.peer);
  });

  await loadConversations();
  const to = param('to');
  if (to) await openByUsername(to);

  setInterval(() => {
    if (document.hidden) return;
    loadConversations();
    if (peer && !chatEl.hidden) loadMessages(false);
  }, 4000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && peer && !chatEl.hidden) loadMessages(false);
  });
});
