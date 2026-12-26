// 广场
import { sb, boot, qs, esc, avatarHtml, emptyHtml, countUp } from './core.js';
import { createFeed } from './feed.js';

boot('home', async (ctx) => {
  const qc = qs('#quick-compose');
  if (qc) {
    qc.innerHTML = `
      ${ctx.user && ctx.profile ? avatarHtml(ctx.profile, 34) : ''}
      <a class="quick-prompt" href="/compose.html">${ctx.user ? '说点什么… 吐槽、提问、分享' : '登录后发帖，和同学聊聊'}</a>
      <a class="btn btn-primary btn-sm" href="/compose.html">写帖子</a>`;
  }

  const feed = createFeed({
    feedEl: qs('#feed'),
    moreEl: qs('#feed-more'),
    ctx,
    filters: { board_kind: 'forum' },
    search: true,
    emptyTitle: '广场还没有帖子',
    emptySub: '第一个帖子留给你了',
  });
  feed.load(true);

  qs('#feed-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    qs('#feed-tabs').querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    feed.setSort(tab.dataset.sort || 'new');
  });

  qs('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    feed.setQuery(qs('#search-input').value.trim());
  });

  loadSide();
  loadSettings();
});

async function loadSettings() {
  try {
    const { data } = await sb.from('site_settings').select('key,value').in('key', ['announcement', 'home_tagline']);
    const map = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
    const sub = qs('#home-sub');
    if (sub && typeof map.home_tagline === 'string' && map.home_tagline.trim()) sub.textContent = map.home_tagline.trim();
    const ann = qs('#side-announcement');
    if (ann && typeof map.announcement === 'string' && map.announcement.trim()) ann.textContent = map.announcement.trim();
  } catch { /* 设置读取失败不影响页面 */ }
}

async function loadSide() {
  const el = qs('#side-boards');
  if (!el) return;
  const { data, error } = await sb.rpc('get_board_overview');
  if (error || !data) { el.innerHTML = emptyHtml('板块加载失败'); return; }
  const boards = data.filter((b) => b.kind === 'forum');
  el.innerHTML = boards.map((b) => `
      <a class="side-board" href="/board.html?slug=${encodeURIComponent(b.slug)}">
        <span>${esc(b.icon || '板')}</span>
        <span class="grow">${esc(b.name)}</span>
        <span class="count">${b.post_count ?? 0}</span>
      </a>`).join('')
    + `<a class="side-board" href="/confession.html"><span>♡</span><span class="grow">表白墙</span></a>`;

  const stats = qs('#site-stats');
  if (!stats) return;
  const { data: st } = await sb.rpc('site_stats');
  if (st) {
    stats.innerHTML = `
      <div><b>${st.users ?? 0}</b><span>同学</span></div>
      <div><b>${st.posts ?? 0}</b><span>帖子</span></div>
      <div><b>${st.comments ?? 0}</b><span>评论</span></div>`;
    stats.querySelectorAll('b').forEach((b) => countUp(b, Number(b.textContent) || 0));
  }
}
