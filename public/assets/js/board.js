// 单个板块页
import { sb, boot, qs, esc, param, emptyHtml, loadingHtml, boardIcon, icon } from './core.js';
import { createFeed } from './feed.js';

boot('forum', async (ctx) => {
  const slug = param('slug');
  const head = qs('#board-head');
  if (!slug) {
    head.innerHTML = emptyHtml('板块不存在', '回论坛看看其他板块');
    qs('#feed').innerHTML = '';
    return;
  }

  head.innerHTML = loadingHtml();
  const { data, error } = await sb.rpc('get_board_overview');
  const board = (data || []).find((b) => b.slug === slug);
  if (error || !board) {
    head.innerHTML = emptyHtml('板块不存在', '回论坛看看其他板块');
    qs('#feed').innerHTML = '';
    return;
  }

  document.title = `${board.name} · 英华小论坛`;
  head.innerHTML = `
    <section class="card board-head">
      <span class="board-icon">${esc(boardIcon(board))}</span>
      <div class="grow">
        <h1>${esc(board.name)}</h1>
        <p>${esc(board.description || '')} · <b>${board.post_count ?? 0}</b> 帖子</p>
      </div>
      <a class="btn btn-primary" href="/compose.html?board=${encodeURIComponent(board.slug)}">${icon('plus')}发帖</a>
    </section>`;

  const feed = createFeed({
    feedEl: qs('#feed'),
    moreEl: qs('#feed-more'),
    ctx,
    filters: { board_slug: slug },
    orderPinned: true,
    search: true,
    emptyTitle: '这个板块还没有帖子',
    emptySub: '来发第一帖吧',
  });
  feed.load(true);

  qs('#feed-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    qs('#feed-tabs').querySelectorAll('.tab').forEach((t) => {
      const on = t === tab;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-current', on ? 'true' : 'false');
    });
    feed.setSort(tab.dataset.sort || 'new');
  });

  qs('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    feed.setQuery(qs('#search-input').value.trim());
  });
});
