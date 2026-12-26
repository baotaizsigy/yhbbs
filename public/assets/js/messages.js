// 私信：会话列表 + 聊天窗口 + 轮询新消息
import {
  sb, boot, qs, esc, param, fmtTime, avatarHtml, icon, toast, accountNoticeHtml,
  canPost, syncUnreadBadge, loginUrl, getProfileByUsername,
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

  function bubbleHtml(m) {
    const mine = m.sender_id === ctx.user.id;
    return `<div class="bubble ${mine ? 'is-me' : 'is-peer'}">${esc(m.content)}<time datetime="${esc(m.created_at)}" title="${esc(m.created_at)}">${esc(fmtTime(m.created_at))}</time></div>`;
  }
  function scrollBottom() {
    requestAnimationFrame(() => {
      const el = qs('#msg-thread');
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  function renderConvs() {
    if (!convs.length) {
      listEl.innerHTML = '<div class="empty" style="padding:28px 12px"><b>还没有私信</b><span>去对方资料页点「发私信」</span></div>';
      return;
    }
    listEl.innerHTML = convs.map((c) => {
      const name = c.peer_display_name || c.peer_username;
      const active = peer && peer.id === c.peer_id;
      return `<button class="msg-item${active ? ' is-active' : ''}" type="button" data-peer="${esc(c.peer_username)}">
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
      thread.innerHTML = msgs.length
        ? msgs.map(bubbleHtml).join('')
        : '<div class="msg-empty" style="min-height:200px"><div>还没有消息，打个招呼吧 👋</div></div>';
      if (msgs.length) lastAt = msgs[msgs.length - 1].created_at;
      scrollBottom();
      return;
    }

    const fresh = msgs.filter((m) => !seen.has(m.id));
    if (!fresh.length) return;
    fresh.forEach((m) => seen.add(m.id));
    const emptyTip = thread.querySelector('.msg-empty');
    if (emptyTip) emptyTip.remove();
    thread.insertAdjacentHTML('beforeend', fresh.map(bubbleHtml).join(''));
    lastAt = fresh[fresh.length - 1].created_at;
    scrollBottom();
    if (fresh.some((m) => m.receiver_id === me)) markRead();
  }

  async function sendMessage() {
    const input = qs('#msg-input');
    if (!input || !peer) return;
    const content = input.value.trim();
    if (!content) return;
    if (!canPost(ctx)) { toast('账号暂不可用，无法发送', 'warn'); return; }
    const btn = qs('#msg-send');
    if (btn) btn.disabled = true;
    const { data: msg, error } = await sb.from('messages').insert({
      sender_id: ctx.user.id,
      receiver_id: peer.id,
      content,
    }).select('*').single();
    if (btn) btn.disabled = false;
    if (error) { toast(error.message || '发送失败', 'error'); return; }

    input.value = '';
    input.style.height = '42px';
    const thread = qs('#msg-thread');
    const emptyTip = thread.querySelector('.msg-empty');
    if (emptyTip) emptyTip.remove();
    seen.add(msg.id);
    thread.insertAdjacentHTML('beforeend', bubbleHtml(msg));
    lastAt = msg.created_at;
    scrollBottom();
    loadConversations();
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
  }

  async function openPeer(p) {
    peer = p;
    lastAt = null;
    seen = new Set();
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
      <div class="msg-thread" id="msg-thread"></div>
      ${canPost(ctx) ? `<form class="msg-form" id="msg-form">
        <textarea class="textarea" id="msg-input" maxlength="2000" rows="1" placeholder="写点消息…（Enter 发送，Shift+Enter 换行）"></textarea>
        <button class="btn btn-primary" type="submit" id="msg-send" aria-label="发送">${icon('send')}发送</button>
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
