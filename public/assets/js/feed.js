// 动态列表通用逻辑：筛选 / 排序 / 搜索 / 翻页 / 点赞 / 举报
import {
  sb, CONFIG, loadingHtml, emptyHtml, postCardHtml, markLikedPosts,
  bindPostCardEvents,
} from './core.js';

function sanitizeSearch(q) {
  return String(q || '').replace(/[,()%*_"'\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function createFeed({ feedEl, moreEl, ctx, filters = {}, orderPinned = false, search = false, emptyTitle = '这里还没有帖子', emptySub = '来发第一帖吧' }) {
  const state = { page: 0, done: false, loading: false, posts: [], sort: 'new', query: '' };

  async function load(reset = false) {
    if (state.loading) return;
    if (reset) {
      state.page = 0;
      state.done = false;
      state.posts = [];
      feedEl.innerHTML = loadingHtml();
      moreEl.innerHTML = '';
    }
    if (state.done) return;
    state.loading = true;
    try {
      let q = sb.from('post_feed').select('*', { count: 'exact' }).eq('status', 'published');
      Object.entries(filters).forEach(([k, v]) => { if (v != null && v !== '') q = q.eq(k, v); });

      if (search && state.query) {
        const s = sanitizeSearch(state.query);
        if (s) q = q.or(`title.ilike.%${s}%,content.ilike.%${s}%`);
      }

      if (state.sort === 'hot') {
        q = q.order('like_count', { ascending: false })
             .order('comment_count', { ascending: false })
             .order('created_at', { ascending: false });
      } else {
        if (orderPinned) q = q.order('is_pinned', { ascending: false });
        q = q.order('created_at', { ascending: false });
      }

      const from = state.page * CONFIG.PAGE_SIZE;
      q = q.range(from, from + CONFIG.PAGE_SIZE - 1);
      const { data, error, count } = await q;

      if (error) {
        feedEl.innerHTML = emptyHtml('加载失败', error.message || '请稍后再试');
        return;
      }
      const fresh = data || [];
      await markLikedPosts(fresh, ctx);
      state.posts = reset ? fresh : state.posts.concat(fresh);
      state.page += 1;
      state.done = fresh.length < CONFIG.PAGE_SIZE || (count != null && state.posts.length >= count);

      feedEl.innerHTML = state.posts.length
        ? state.posts.map((p, i) => postCardHtml(p, ctx, i)).join('')
        : emptyHtml(emptyTitle, state.query ? '换个关键词试试' : emptySub);

      if (state.posts.length && !state.done) {
        moreEl.innerHTML = '<div class="more-wrap"><button class="btn btn-ghost" id="more-btn" type="button">加载更多</button></div>';
      } else if (state.posts.length) {
        moreEl.innerHTML = '<div class="more-wrap small muted">没有更多了</div>';
      } else {
        moreEl.innerHTML = '';
      }
      bindPostCardEvents(feedEl, ctx);
    } finally {
      state.loading = false;
    }
  }

  moreEl.addEventListener('click', (e) => {
    if (e.target.closest('#more-btn')) load(false);
  });

  return {
    state,
    load,
    setSort(sort) {
      if (state.sort === sort) return;
      state.sort = sort;
      load(true);
    },
    setQuery(q) {
      state.query = String(q || '').trim();
      load(true);
    },
  };
}
