// 公共前端模块：Supabase 客户端、登录态、顶栏、主题切换、弹层、上传、发帖卡片
import { CONFIG } from './config.js';
import { initFx } from './fx.js';
export { CONFIG };

export const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);

/* ---------------- 基础工具 ---------------- */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];
export const param = (name) => new URLSearchParams(location.search).get(name);

export function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`;
  return fmtDate(iso);
}
export function fmtDate(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function fmtDateTime(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export const fmtCount = (n) => (n >= 10000 ? `${(n / 10000).toFixed(1)}w` : String(n ?? 0));

export function safeNext(fallback = '/') {
  const n = param('next');
  if (n && n.startsWith('/') && !n.startsWith('//')) return n;
  return fallback;
}
export function loginUrl(next = location.pathname + location.search) {
  return `/login.html?next=${encodeURIComponent(next)}`;
}

/* ---------------- 头像 ---------------- */
const AV_COLORS = ['#2f5d50', '#b4552d', '#3f6a8a', '#7a4e8c', '#9c6b1c', '#4d7a5a', '#8a4e5c', '#3d6f7a'];
export function avatarHtml(p, size = 36, cls = '') {
  const name = p?.display_name || p?.author_name || p?.username || p?.author_username || '匿';
  const url = p?.avatar_url || p?.author_avatar;
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px`;
  if (url) return `<img class="avatar ${cls}" style="${style}" src="${esc(url)}" alt="" loading="lazy">`;
  const chars = [...String(name)];
  const idx = chars.reduce((a, c) => a + (c.codePointAt(0) || 0), 0) % AV_COLORS.length;
  return `<span class="avatar avatar-fallback ${cls}" style="${style};background:${AV_COLORS[idx]}" aria-hidden="true">${esc(chars[0] || '匿')}</span>`;
}

/* ---------------- 图标 ---------------- */
const ICON_PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
  heart: '<path d="M12 20.5s-7.4-4.6-9.3-9.4A5.1 5.1 0 0 1 12 6.6a5.1 5.1 0 0 1 9.3 4.5c-1.9 4.8-9.3 9.4-9.3 9.4z"/>',
  comment: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H8l-5 3 1.2-4.4A8.5 8.5 0 1 1 21 11.5z"/>',
  flag: '<path d="M5 21V4m0 0h13l-2.5 4L18 12H5"/>',
  send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  pin: '<path d="M9 4h6l-1 6 3 4H7l3-4z"/><path d="M12 14v7"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.6 8-8 9-4.4-1-8-4-8-9V6z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 15l-5-5-6 6-3-3-4 4"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  reply: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  board: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  mark: '<path d="M5 12l5 5 9-10"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  sparkle: '<path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M6 17h13"/>',
  alert: '<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  share: '<path d="M12 15V4"/><path d="m7 8 5-5 5 5"/><path d="M6 12H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1"/>',
};

export function icon(name, size = 16) {
  return `<svg class="icon" width="${size}" height="${size}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

let _spriteReady = false;
function injectSprite() {
  if (_spriteReady || document.getElementById('yh-sprite')) return;
  _spriteReady = true;
  const syms = Object.entries(ICON_PATHS)
    .map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`)
    .join('');
  const holder = document.createElement('div');
  holder.id = 'yh-sprite';
  holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  holder.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">${syms}</svg>`;
  document.body.appendChild(holder);
}

/* ---------------- toast / modal / lightbox ---------------- */
export function toast(msg, type = '') {
  injectSprite();
  let root = qs('#toast-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'toast-root';
    root.className = 'toast-root';
    document.body.appendChild(root);
  }
  const t = document.createElement('div');
  t.className = 'toast' + (type === 'ok' ? ' toast-ok' : type === 'error' ? ' toast-error' : '');
  t.textContent = msg;
  root.appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    t.style.transition = 'opacity .25s';
    setTimeout(() => t.remove(), 280);
  }, 2800);
}

export function openModal(html) {
  injectSprite();
  let root = qs('#modal-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'modal-root';
    document.body.appendChild(root);
  }
  root.innerHTML = `<div class="modal-backdrop" data-backdrop>${html}</div>`;
  document.body.style.overflow = 'hidden';
  const backdrop = root.firstElementChild;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-close]')) closeModal();
  });
  const focusable = root.querySelector('input, textarea, select, button[type=submit]');
  if (focusable) setTimeout(() => focusable.focus(), 40);
}

export function closeModal() {
  const root = qs('#modal-root');
  if (root) root.innerHTML = '';
  document.body.style.overflow = '';
}

export function confirmDialog({ title = '确认操作', message = '', confirmText = '确定', danger = false } = {}) {
  return new Promise((resolve) => {
    openModal(`
      <div class="modal" role="dialog" aria-modal="true">
        <h3 class="modal-title">${esc(title)}</h3>
        <div class="modal-body"><p>${esc(message)}</p></div>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-close>取消</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmText)}</button>
        </div>
      </div>`);
    const root = qs('#modal-root');
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey);
      resolve(val);
    };
    const onKey = (e) => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', onKey);
    root.querySelector('[data-confirm]').addEventListener('click', () => { closeModal(); done(true); });
    const backdrop = root.querySelector('.modal-backdrop');
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close]')) done(false);
    });
  });
}

export function openLightbox(src) {
  const div = document.createElement('div');
  div.className = 'lightbox';
  div.innerHTML = `<img src="${esc(src)}" alt="">`;
  div.addEventListener('click', () => div.remove());
  document.body.appendChild(div);
}

export function bindLightbox(root = document) {
  if (root.__lbBound) return;
  root.__lbBound = true;
  root.addEventListener('click', (e) => {
    const img = e.target.closest('[data-lightbox]');
    if (!img) return;
    e.preventDefault();
    openLightbox(img.dataset.lightbox || img.getAttribute('src'));
  });
}

/* ---------------- 登录态 ---------------- */
let _ctx = null;
let _authPromise = null;

export async function getAuth(force = false) {
  if (force) { _ctx = null; _authPromise = null; }
  if (_ctx) return _ctx;
  if (!_authPromise) {
    _authPromise = (async () => {
      try {
        const { data } = await sb.auth.getSession();
        const session = data?.session || null;
        const user = session?.user || null;
        let profile = null;
        if (user) {
          // profiles 表做了列级收紧，自己的完整资料（含封禁/审核状态）走 get_my_profile RPC
          const { data: p } = await sb.rpc('get_my_profile');
          profile = p || null;
        }
        _ctx = { user, profile, session };
      } catch (e) {
        console.error('getAuth failed', e);
        _ctx = { user: null, profile: null, session: null };
      }
      _authPromise = null;
      return _ctx;
    })();
  }
  return _authPromise;
}
export const refreshAuth = () => getAuth(true);

export function isStaff(ctx) {
  return !!(ctx?.profile && (ctx.profile.role === 'admin' || ctx.profile.role === 'mod'));
}
export function isAdmin(ctx) {
  return ctx?.profile?.role === 'admin';
}
export function isBanned(profile) {
  return !!(profile?.banned_until && new Date(profile.banned_until) > new Date());
}
export function canPost(ctx) {
  return !!(ctx?.user && ctx?.profile?.approved && !isBanned(ctx.profile));
}

export function accountNoticeHtml(ctx) {
  if (!ctx?.user || !ctx?.profile) return '';
  if (!ctx.profile.approved) {
    return `<div class="banner banner-warn">${icon('alert')}<div>账号正在等待管理员审核。审核通过后就可以发帖、评论和私信了，请耐心等等。</div></div>`;
  }
  if (isBanned(ctx.profile)) {
    const until = new Date(ctx.profile.banned_until).getFullYear() > 2500
      ? '永久'
      : `至 ${fmtDate(ctx.profile.banned_until)}`;
    const reason = ctx.profile.ban_reason ? `原因：${esc(ctx.profile.ban_reason)}` : '';
    return `<div class="banner banner-bad">${icon('lock')}<div>账号已被限制（${until}）。${reason}</div></div>`;
  }
  return '';
}

/* ---------------- 主题 ---------------- */
export const THEMES = [
  { id: 'snow', label: '云端雪林', icon: 'sparkle', color: '#eef1f9' },
  { id: 'paper', label: '英华纸张', icon: 'book', color: '#f6f1e6' },
  { id: 'glass', label: '深色玻璃', icon: 'moon', color: '#050507' },
];
export function currentTheme() {
  const t = document.documentElement.getAttribute('data-theme');
  return THEMES.some((x) => x.id === t) ? t : THEMES[0].id;
}
export function applyTheme(id, persist = true) {
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  document.documentElement.setAttribute('data-theme', t.id);
  if (persist) { try { localStorage.setItem('yh-theme', t.id); } catch { /* ignore */ } }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t.color);
  return t;
}

/* ---------------- 顶栏 ---------------- */
const NAV_ITEMS = [
  ['home', '广场', '/'],
  ['confession', '表白墙', '/confession.html'],
  ['forum', '论坛', '/forum.html'],
  ['messages', '私信', '/messages.html'],
];

export function renderHeader(active, ctx) {
  const host = document.getElementById('site-header');
  if (!host) return;
  injectSprite();

  const user = ctx?.user;
  const profile = ctx?.profile;
  const theme = THEMES.find((x) => x.id === currentTheme()) || THEMES[0];

  const navHtml = NAV_ITEMS.map(([key, label, href]) => {
    const dot = key === 'messages' && profile?.approved ? '<span class="nav-dot" id="nav-unread" hidden></span>' : '';
    return `<a class="topnav-link${active === key ? ' is-active' : ''}" href="${href}">${label}${dot}</a>`;
  }).join('') + (isStaff(ctx)
    ? `<a class="topnav-link${active === 'admin' ? ' is-active' : ''}" href="/admin.html">管理</a>`
    : '');

  const MOBILE_ICONS = { home: 'home', confession: 'heart', forum: 'board', messages: 'mail', admin: 'shield' };
  const mobileItems = [...NAV_ITEMS, ...(isStaff(ctx) ? [['admin', '管理', '/admin.html']] : [])];
  const mobileHtml = mobileItems.map(([key, label, href]) => {
    const dot = key === 'messages' && profile?.approved ? '<span class="nav-dot" id="nav-unread-m" hidden></span>' : '';
    return `<a class="mobilenav-link${active === key ? ' is-active' : ''}" href="${href}"><span class="mn-ico">${icon(MOBILE_ICONS[key] || 'home', 20)}${dot}</span><span class="mn-label">${label}</span></a>`;
  }).join('');

  let rightHtml;
  if (user && profile) {
    const name = profile.display_name || profile.username;
    const pending = !profile.approved ? '<span class="badge badge-warn">待审</span>' : '';
    const ownerTag = profile.is_owner ? '<span class="badge badge-owner">站长</span>' : '';
    rightHtml = `
      <div class="user-area" id="user-area">
        <button class="user-chip" type="button" id="user-chip" aria-haspopup="true" aria-expanded="false" aria-controls="user-menu" title="${esc(name)}">
          ${avatarHtml(profile, 28)}<span class="user-chip-name">${esc(name)}</span>${ownerTag}${pending}
        </button>
        <div class="user-menu" id="user-menu" hidden>
          <div class="user-menu-band">
            <div class="user-menu-id">
              <b class="user-menu-name">${esc(name)}</b>
              <span class="user-menu-handle">@${esc(profile.username)}</span>
            </div>
          </div>
          <div class="user-menu-list">
            <a class="user-menu-item" style="--i:0" href="/user.html?username=${encodeURIComponent(profile.username)}">${icon('user')}<span>个人资料</span></a>
            <button class="user-menu-item" style="--i:1" type="button" id="menu-logout">${icon('logout')}<span>退出登录</span></button>
          </div>
        </div>
      </div>`;
  } else if (user) {
    rightHtml = `<button class="icon-btn" id="logout-btn" title="退出登录" aria-label="退出登录">${icon('logout')}</button>`;
  } else {
    rightHtml = `<a class="btn btn-ghost btn-sm" href="/login.html">登录</a><a class="btn btn-primary btn-sm" href="/register.html">注册</a>`;
  }

  host.innerHTML = `
    <div class="topbar">
      <div class="topbar-inner">
        <div class="topbar-row">
          <a class="brand" href="/" aria-label="${esc(CONFIG.SITE_NAME)} 首页">
            <span class="brand-seal"><img src="/assets/img/crest.png" alt=""></span><span class="brand-name">${esc(CONFIG.SITE_NAME)}</span>
          </a>
          <nav class="topnav" aria-label="主导航">${navHtml}</nav>
          <div class="topbar-right">
            <button class="icon-btn" id="theme-toggle" title="主题：${theme.label}（点击切换）" aria-label="切换主题">${icon(theme.icon)}</button>
            ${rightHtml}
          </div>
        </div>
      </div>
    </div>`;

  // 移动端底部导航直接挂到 body 上：不参与 header/main 的层级与 transform，始终浮在所有内容之上
  let mobilenav = document.getElementById('mobilenav');
  if (!mobilenav) {
    mobilenav = document.createElement('nav');
    mobilenav.id = 'mobilenav';
    mobilenav.className = 'mobilenav';
    mobilenav.setAttribute('aria-label', '底部导航');
    document.body.appendChild(mobilenav);
  }
  mobilenav.innerHTML = mobileHtml;

  qs('#theme-toggle', host)?.addEventListener('click', () => {
    const idx = THEMES.findIndex((x) => x.id === currentTheme());
    const next = THEMES[(idx + 1) % THEMES.length];
    const btn = qs('#theme-toggle', host);
    const swap = () => {
      applyTheme(next.id);
      if (btn) {
        btn.innerHTML = icon(next.icon);
        btn.title = `主题：${next.label}（点击切换）`;
      }
      toast(`主题：${next.label}`, 'ok');
    };
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !reduce) {
      try { document.startViewTransition(swap); return; } catch { /* fallback */ }
    }
    swap();
  });

  qs('#logout-btn', host)?.addEventListener('click', async () => {
    try { await sb.auth.signOut(); } catch { /* ignore */ }
    location.href = '/';
  });

  // 头像菜单：点一下头像 → 头像下移、左边主题按钮右移补位，展开「个人资料 / 退出登录」
  const topbarInner = qs('.topbar-inner', host);
  const chip = qs('#user-chip', host);
  const menu = qs('#user-menu', host);
  const userArea = qs('#user-area', host);
  const closeUserMenu = () => {
    if (!topbarInner || !topbarInner.classList.contains('is-user-open')) return;
    topbarInner.classList.remove('is-user-open');
    if (menu) menu.hidden = true;
    if (chip) chip.setAttribute('aria-expanded', 'false');
    window.__userMenuOpen = false;
  };
  if (chip && menu && userArea && topbarInner) {
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      if (topbarInner.classList.contains('is-user-open')) { closeUserMenu(); return; }
      const w = userArea.getBoundingClientRect().width;
      topbarInner.style.setProperty('--chip-w', Math.round(w) + 'px');
      menu.hidden = false;
      topbarInner.classList.add('is-user-open');
      chip.setAttribute('aria-expanded', 'true');
      window.__userMenuOpen = true;
    });
    menu.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => closeUserMenu());
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeUserMenu(); });
    qs('#menu-logout', host)?.addEventListener('click', async () => {
      closeUserMenu();
      try { await sb.auth.signOut(); } catch { /* ignore */ }
      location.href = '/';
    });
  }

  bindTopbarAutoHide();
  if (user && profile?.approved) syncUnreadBadge();
}

// 往下滑隐藏顶栏（从上方滑出），往上拉回来时重新显示
export function bindTopbarAutoHide() {
  if (window.__topbarAutoHide) return;
  window.__topbarAutoHide = true;
  let lastY = window.scrollY;
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const topbar = document.querySelector('.topbar');
      const y = window.scrollY;
      if (!topbar || window.__userMenuOpen) { lastY = y; return; }
      if (y > lastY + 4 && y > 140) topbar.classList.add('is-hidden');
      else if (y < lastY - 4 || y <= 60) topbar.classList.remove('is-hidden');
      lastY = y;
    });
  }, { passive: true });
}

export async function syncUnreadBadge() {
  const dots = [document.getElementById('nav-unread'), document.getElementById('nav-unread-m')].filter(Boolean);
  if (!dots.length) return;
  try {
    const { data } = await sb.rpc('get_unread_count');
    dots.forEach((dot) => {
      if (data > 0) {
        dot.textContent = data > 99 ? '99+' : String(data);
        dot.hidden = false;
      } else {
        dot.hidden = true;
      }
    });
  } catch { /* ignore */ }
}

export async function boot(active, onReady) {
  const ctx = await getAuth();
  renderHeader(active, ctx);
  renderFooter();
  maybeShowNotice();
  if (onReady) {
    try {
      await onReady(ctx);
    } catch (e) {
      console.error(e);
      toast(e?.message || '页面加载出错', 'error');
    }
  }
  return ctx;
}

export function renderFooter() {
  const f = document.querySelector('.site-footer .footer-inner');
  if (!f || f.__yhDone) return;
  f.__yhDone = true;
  f.innerHTML = `
    <div class="footer-brand">
      <img class="footer-logo" src="/assets/img/crest.png" alt="">
      <div><b>${esc(CONFIG.SITE_NAME)}</b><span>佛山英华学校 · 同学之间自愿交流信息的平台</span></div>
    </div>
    <div class="footer-links">
      <a href="/about.html">规则与免责声明</a>
      <a href="/forum.html">板块</a>
      <a href="/confession.html">表白墙</a>
      <a href="/register.html">注册</a>
    </div>`;
}


/* ---------------- 开屏公告弹窗（每个浏览器会话一次，读满倒计时才能关） ---------------- */
let _noticeChecked = false;
// 开屏公告「一天只弹一次」：localStorage + sessionStorage + cookie 三处都记当天日期，
// 隐私/无痕模式或某些浏览器单清某一种存储时，同一天内也不会重复弹
function noticeDayKey() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function noticeSeenToday() {
  const day = noticeDayKey();
  try { if (localStorage.getItem('yh-notice-day') === day) return true; } catch { /* ignore */ }
  try { if (sessionStorage.getItem('yh-notice-day') === day) return true; } catch { /* ignore */ }
  try { if (document.cookie.split(';').some((c) => c.trim() === `yh-notice-day=${day}`)) return true; } catch { /* ignore */ }
  return false;
}
function markNoticeSeen() {
  const day = noticeDayKey();
  try { localStorage.setItem('yh-notice-day', day); } catch { /* ignore */ }
  try { sessionStorage.setItem('yh-notice-day', day); } catch { /* ignore */ }
  try { document.cookie = `yh-notice-day=${day}; max-age=86400; path=/; SameSite=Lax`; } catch { /* ignore */ }
}

function showNoticeModal(cfg) {
  const wait = Math.max(0, Math.min(120, Math.round(Number(cfg.wait_seconds) || 0)));
  const overlay = document.createElement('div');
  overlay.className = 'notice-overlay';
  overlay.id = 'notice-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'notice-title');
  overlay.innerHTML = `
    <div class="notice-card">
      <div class="notice-badge">${icon('alert', 14)}<span>站内公告</span></div>
      <h2 class="notice-title" id="notice-title">${esc(cfg.title || '公告')}</h2>
      ${cfg.image_url ? `<div class="notice-img"><img src="${esc(cfg.image_url)}" alt=""></div>` : ''}
      ${cfg.content ? `<div class="notice-content">${esc(cfg.content)}</div>` : ''}
      <div class="notice-foot">
        <div class="notice-track"><span class="notice-bar" id="notice-bar"></span></div>
        <button class="btn btn-primary notice-ok" id="notice-ok" type="button" ${wait > 0 ? 'disabled' : ''}>
          ${wait > 0 ? `请阅读公告（<b id="notice-sec">${wait}</b> 秒）` : '我已阅读'}
        </button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  document.body.style.overflow = 'hidden';

  const btn = overlay.querySelector('#notice-ok');
  const bar = overlay.querySelector('#notice-bar');
  let timer = 0;
  if (wait > 0) {
    if (bar) {
      bar.style.transition = `width ${wait}s linear`;
      requestAnimationFrame(() => { bar.style.width = '100%'; });
    }
    let left = wait;
    timer = setInterval(() => {
      left -= 1;
      const sec = overlay.querySelector('#notice-sec');
      if (sec) sec.textContent = String(Math.max(0, left));
      if (left <= 0) {
        clearInterval(timer);
        if (btn) { btn.disabled = false; btn.textContent = '我已阅读'; }
      }
    }, 1000);
  } else if (btn) {
    btn.disabled = false;
  }

  const close = () => {
    clearInterval(timer);
    markNoticeSeen();
    overlay.classList.add('is-leaving');
    setTimeout(() => {
      overlay.remove();
      document.body.style.overflow = '';
    }, 240);
  };
  if (btn) btn.addEventListener('click', () => { if (!btn.disabled) close(); });
}

export async function maybeShowNotice() {
  if (_noticeChecked) return;
  _noticeChecked = true;
  if (noticeSeenToday()) return;
  try {
    const { data } = await sb.from('site_settings').select('key,value').eq('key', 'notice').maybeSingle();
    if (!data) return;
    let cfg = data.value;
    if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg); } catch { return; } }
    if (!cfg || typeof cfg !== 'object' || !cfg.enabled) return;
    if (!String(cfg.title || '').trim() && !String(cfg.content || '').trim() && !cfg.image_url) return;
    showNoticeModal(cfg);
  } catch { /* 公告读取失败不影响页面 */ }
}

/* ---------------- 加载 / 空态 ---------------- */
export const loadingHtml = (text = '加载中…') => `
  <div class="skeleton-card" aria-label="${esc(text)}" aria-busy="true">
    <div class="sk-row"><span class="sk sk-avatar"></span><span class="sk sk-line w35"></span></div>
    <span class="sk sk-line w90"></span><span class="sk sk-line w70"></span><span class="sk sk-line w55"></span>
  </div>
  <div class="skeleton-card" aria-hidden="true">
    <div class="sk-row"><span class="sk sk-avatar"></span><span class="sk sk-line w35"></span></div>
    <span class="sk sk-line w90"></span><span class="sk sk-line w55"></span>
  </div>`;
export const emptyHtml = (title, sub = '') => `<div class="empty"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;

/* ---------------- Turnstile 人机验证 ---------------- */
let _tsPromise = null;
export function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!CONFIG.TURNSTILE_SITE_KEY) return Promise.resolve(null);
  if (!_tsPromise) {
    _tsPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve(window.turnstile || null);
      s.onerror = () => reject(new Error('人机验证脚本加载失败，请检查网络后刷新'));
      document.head.appendChild(s);
    });
  }
  return _tsPromise;
}
export async function renderTurnstile(container, { onToken, onExpire } = {}) {
  if (!container) return null;
  if (!CONFIG.TURNSTILE_SITE_KEY) { container.innerHTML = ''; container.hidden = true; return null; }
  const ts = await loadTurnstileScript();
  if (!ts) return null;
  container.innerHTML = '';
  container.hidden = false;
  const dark = document.documentElement.getAttribute('data-theme') === 'glass';
  return ts.render(container, {
    sitekey: CONFIG.TURNSTILE_SITE_KEY,
    theme: dark ? 'dark' : 'light',
    language: 'zh-cn',
    callback: (token) => { if (onToken) onToken(token); },
    'expired-callback': () => { if (onExpire) onExpire(); },
    'error-callback': () => { if (onExpire) onExpire(); },
  });
}
export function resetTurnstile(widgetId) {
  if (widgetId != null && window.turnstile) {
    try { window.turnstile.reset(widgetId); } catch { /* ignore */ }
  }
}

/* ---------------- 上传 ---------------- */
export async function compressImage(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  if (file.size < 350 * 1024) return file;
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const maxSide = 1800;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(url);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.webp', { type: 'image/webp' });
  } catch {
    return file;
  }
}

export async function uploadMedia(file, ctx) {
  if (!ctx?.user) throw new Error('请先登录');
  if (!/^image\//.test(file.type)) throw new Error('只能上传图片');
  if (file.size > CONFIG.MAX_IMAGE_MB * 1024 * 1024) throw new Error(`图片不能超过 ${CONFIG.MAX_IMAGE_MB}MB`);
  const f = await compressImage(file);
  const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${ctx.user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from('media').upload(path, f, { contentType: f.type, upsert: false });
  if (error) throw new Error(error.message || '上传失败');
  return sb.storage.from('media').getPublicUrl(path).data.publicUrl;
}

/* ---------------- 举报 ---------------- */
export function openReportModal(targetType, targetId, ctx) {
  if (!ctx?.user) { toast('登录后才能举报', 'warn'); return; }
  if (!ctx.profile?.approved) { toast('账号审核通过后才能举报', 'warn'); return; }
  const reasons = ['垃圾广告', '辱骂 / 人身攻击', '色情低俗', '违法违规', '虚假信息', '其他'];
  openModal(`
    <div class="modal" role="dialog" aria-modal="true" aria-label="举报">
      <button class="icon-btn modal-close" data-close aria-label="关闭">${icon('close')}</button>
      <h3 class="modal-title">举报内容</h3>
      <form id="report-form" class="modal-body">
        <div class="field">
          <label for="report-reason">举报原因</label>
          <select class="select" id="report-reason" name="reason">${reasons.map((r) => `<option>${r}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label for="report-detail">补充说明（可选）</label>
          <textarea class="textarea" id="report-detail" name="detail" maxlength="300" rows="3" placeholder="简单说说问题出在哪"></textarea>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-close>取消</button>
          <button type="submit" class="btn btn-primary">提交举报</button>
        </div>
      </form>
    </div>`);
  const form = qs('#report-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    const { error } = await sb.from('reports').insert({
      target_type: targetType,
      target_id: targetId,
      reporter_id: ctx.user.id,
      reason: String(fd.get('reason') || '其他'),
      detail: String(fd.get('detail') || '').trim(),
    });
    btn.disabled = false;
    if (error) { toast(error.message || '提交失败', 'error'); return; }
    closeModal();
    toast('举报已提交，管理员会尽快处理', 'ok');
  });
}

/* ---------------- 点赞 ---------------- */
export async function togglePostLike(postId, ctx) {
  if (!ctx?.user) { toast('登录后才能点赞', 'warn'); return null; }
  if (!canPost(ctx)) { toast('账号暂不可用，无法点赞', 'warn'); return null; }
  const { data: existing, error } = await sb.from('post_likes').select('post_id')
    .eq('post_id', postId).eq('user_id', ctx.user.id).maybeSingle();
  if (error) { toast(error.message, 'error'); return null; }
  if (existing) {
    const { error: e2 } = await sb.from('post_likes').delete().eq('post_id', postId).eq('user_id', ctx.user.id);
    if (e2) { toast(e2.message, 'error'); return null; }
  } else {
    const { error: e2 } = await sb.from('post_likes').insert({ post_id: postId, user_id: ctx.user.id });
    if (e2) { toast(e2.message, 'error'); return null; }
  }
  const { data: row } = await sb.from('post_feed').select('like_count').eq('id', postId).maybeSingle();
  return { liked: !existing, count: row?.like_count ?? null };
}

export function refreshLikeButtons(root, postId, res) {
  qsa(`[data-like-post="${CSS.escape(postId)}"]`, root).forEach((btn) => {
    btn.classList.toggle('is-liked', !!res.liked);
    const c = btn.querySelector('.fb-count');
    if (c && res.count != null) c.textContent = res.count;
    if (res.liked) heartBurst(btn);
  });
}

// 点赞时飞出一串小爱心
export function heartBurst(anchor) {
  if (!anchor) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = anchor.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const colors = ['#ff6b9d', '#d7698d', '#ff9fbc', '#f4a259', '#7fe0cf'];
  for (let i = 0; i < 6; i++) {
    const el = document.createElement('span');
    el.className = 'heart-fly';
    el.textContent = i % 2 ? '♥' : '♡';
    el.style.left = `${r.left + r.width / 2 + (Math.random() - 0.5) * 14}px`;
    el.style.top = `${r.top + 4 + (Math.random() - 0.5) * 6}px`;
    el.style.color = colors[i % colors.length];
    el.style.setProperty('--dx', `${(Math.random() - 0.5) * 70}px`);
    el.style.setProperty('--rot', `${(Math.random() - 0.5) * 50}deg`);
    el.style.fontSize = `${11 + Math.random() * 8}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 900);
  }
}

// 数字滚动递增
export function countUp(el, target, duration = 700) {
  if (!el) return;
  const final = Number(target) || 0;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || final <= 0 || final > 100000) { el.textContent = String(final); return; }
  const t0 = performance.now();
  const tick = (t) => {
    const p = Math.min(1, (t - t0) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = String(Math.round(final * eased));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// 回到顶部悬浮按钮
let _backTopBound = false;
export function initBackTop() {
  if (_backTopBound) return;
  _backTopBound = true;
  const btn = document.createElement('button');
  btn.id = 'back-top';
  btn.type = 'button';
  btn.className = 'back-top';
  btn.setAttribute('aria-label', '回到顶部');
  btn.title = '回到顶部';
  btn.innerHTML = icon('up');
  document.body.appendChild(btn);
  btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      btn.classList.toggle('is-show', window.scrollY > 420);
    });
  }, { passive: true });
}

export async function markLikedPosts(posts, ctx) {
  if (!ctx?.user || !posts?.length) return posts;
  const ids = posts.map((p) => p.id);
  try {
    const { data } = await sb.from('post_likes').select('post_id')
      .eq('user_id', ctx.user.id).in('post_id', ids);
    const set = new Set((data || []).map((r) => r.post_id));
    posts.forEach((p) => { p._liked = set.has(p.id); });
  } catch { /* ignore */ }
  return posts;
}

/* ---------------- 动态卡片 ---------------- */
export function anonAlias(id) {
  return '匿名同学 #' + String(id || '').replace(/-/g, '').slice(0, 4);
}

export function ownerBadge() {
  return '<span class="badge badge-owner" title="站长">站长</span>';
}

export function postCardHtml(p, ctx, index = 0) {
  const delay = Math.min(index || 0, 9) * 45;
  const isAnon = !!p.is_anonymous;
  const displayName = isAnon ? anonAlias(p.id) : (p.author_name || '用户');
  const profileHref = !isAnon && p.author_username
    ? `/user.html?username=${encodeURIComponent(p.author_username)}`
    : '';
  // 匿名帖不显示真实头像 / 管理员 / 站长徽章；staff 仅额外看到一条「真实作者」提示便于管理
  const roleBadge = isAnon ? '' : (p.author_role === 'admin'
    ? '<span class="badge badge-accent">管理员</span>'
    : p.author_role === 'mod' ? '<span class="badge badge-accent">版主</span>' : '');
  const ownerTag = !isAnon && p.author_is_owner ? ownerBadge() : '';
  const realAuthorTag = isAnon && p.author_username && isStaff(ctx)
    ? `<span class="badge badge-warn" title="仅管理员可见">真实作者 @${esc(p.author_username)}</span>` : '';
  const avatarObj = isAnon ? { display_name: displayName } : { display_name: displayName, avatar_url: p.author_avatar };
  const boardBadge = p.board_kind === 'confession' ? '' : `<span class="badge">${esc(p.board_name || '')}</span>`;
  const pinned = p.is_pinned ? '<span class="badge badge-warm">置顶</span>' : '';
  const own = ctx?.user && p.author_id && p.author_id === ctx.user.id;
  const imgs = Array.isArray(p.images) ? p.images : [];
  const thumbs = imgs.slice(0, 3).map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join('');
  const more = imgs.length > 3 ? `<span class="badge">+${imgs.length - 3}</span>` : '';
  const title = p.title ? `<h3 class="post-title">${esc(p.title)}</h3>` : '';
  const pollChip = p.has_poll ? `<div class="poll-chip">${icon('check')}投票</div>` : '';
  const authorInner = profileHref
    ? `<a class="post-author" href="${profileHref}">${esc(displayName)}</a>`
    : `<span class="post-author">${esc(displayName)}</span>`;
  const authorAvatar = profileHref
    ? `<a href="${profileHref}" aria-hidden="true" tabindex="-1">${avatarHtml(avatarObj, 34)}</a>`
    : avatarHtml(avatarObj, 34);

  return `
  <article class="post-card" data-post-id="${esc(p.id)}" style="--d:${delay}ms">
    <div class="post-head">
      ${authorAvatar}
      <div class="post-meta">
        ${authorInner}${ownerTag}${roleBadge}${realAuthorTag}${boardBadge}${pinned}
        <time datetime="${esc(p.created_at)}" title="${esc(fmtDateTime(p.created_at))}">${esc(fmtTime(p.created_at))}</time>
      </div>
    </div>
    <a class="post-body" href="/post.html?id=${esc(p.id)}">
      ${title}
      <div class="post-excerpt clamp-4">${esc(p.content || '')}</div>
      ${thumbs ? `<div class="post-images">${thumbs}${more}</div>` : ''}
      ${pollChip}
    </a>
    <div class="post-foot">
      <span class="small muted">${p.is_anonymous ? '匿名发布' : ''}</span>
      <span class="spacer"></span>
      <button class="fb-btn${p._liked ? ' is-liked' : ''}" data-like-post="${esc(p.id)}" aria-label="点赞">${icon('heart')}<span class="fb-count">${p.like_count ?? 0}</span></button>
      <a class="fb-btn" href="/post.html?id=${esc(p.id)}#comments" aria-label="评论">${icon('comment')}<span>${p.comment_count ?? 0}</span></a>
      <button class="fb-btn" type="button" data-share-post="${esc(p.id)}" aria-label="分享">${icon('share')}</button>
      ${ctx?.user && !own ? `<button class="fb-btn" data-report-post="${esc(p.id)}" aria-label="举报">${icon('flag')}</button>` : ''}
    </div>
  </article>`;
}

export function bindPostCardEvents(root, ctx) {
  if (!root || root.__cardBound) return;
  root.__cardBound = true;
  root.addEventListener('click', async (e) => {
    const shareBtn = e.target.closest('[data-share-post]');
    if (shareBtn) {
      e.preventDefault();
      // 动态加载分享模块（core 与 share 互相引用会造成循环依赖，点击时再加载）
      const { sharePostById } = await import('./share.js');
      sharePostById(shareBtn.dataset.sharePost, ctx);
      return;
    }
    const likeBtn = e.target.closest('[data-like-post]');
    if (likeBtn) {
      e.preventDefault();
      likeBtn.disabled = true;
      const res = await togglePostLike(likeBtn.dataset.likePost, ctx);
      likeBtn.disabled = false;
      if (res) refreshLikeButtons(document, likeBtn.dataset.likePost, res);
      return;
    }
    const rep = e.target.closest('[data-report-post]');
    if (rep) {
      e.preventDefault();
      openReportModal('post', rep.dataset.reportPost, ctx);
    }
  });
}

/* ---------------- 其他 ---------------- */
export async function getProfileByUsername(username) {
  const { data } = await sb.from('profiles')
    .select('id,username,display_name,avatar_url,bio,role,approved,is_owner,created_at')
    .eq('username', username).maybeSingle();
  return data || null;
}

export function boardIcon(b) {
  return b?.icon || [...String(b?.name || '板')][0];
}

/* 模块加载时补一次图钉（页面脚本执行时 body 已存在） */
injectSprite();
initFx();
initBackTop();
import './glass.js';
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const root = qs('#modal-root');
    if (root && root.innerHTML) closeModal();
  }
});
