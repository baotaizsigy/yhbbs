// 表白墙
import { boot, qs } from './core.js';
import { createFeed } from './feed.js';

boot('confession', async (ctx) => {
  const feed = createFeed({
    feedEl: qs('#feed'),
    moreEl: qs('#feed-more'),
    ctx,
    filters: { board_kind: 'confession' },
    search: true,
    emptyTitle: '表白墙还空着',
    emptySub: '把第一句想说的话放上去吧',
  });
  feed.load(true);

  const tabs = qs('#feed-tabs');
  if (tabs) {
    tabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.tab');
      if (!tab) return;
      tabs.querySelectorAll('.tab').forEach((t) => {
        const on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-current', on ? 'true' : 'false');
      });
      feed.setSort(tab.dataset.sort || 'new');
    });
  }

  const form = qs('#search-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      feed.setQuery(qs('#search-input').value.trim());
    });
  }
});
