// 论坛板块列表
import { sb, boot, qs, esc, emptyHtml, loadingHtml, boardIcon, fmtTime } from './core.js';

boot('forum', async () => {
  const el = qs('#boards');
  el.innerHTML = loadingHtml();
  const { data, error } = await sb.rpc('get_board_overview');
  if (error) { el.innerHTML = emptyHtml('板块加载失败', error.message || '请稍后再试'); return; }

  const boards = (data || []).filter((b) => b.kind === 'forum');
  if (!boards.length) { el.innerHTML = emptyHtml('还没有板块', '管理员可以在后台添加板块'); return; }

  el.innerHTML = boards.map((b) => `
    <a class="card board-card" href="/board.html?slug=${encodeURIComponent(b.slug)}">
      <span class="board-icon">${esc(boardIcon(b))}</span>
      <div class="board-info">
        <div class="board-name">${esc(b.name)}</div>
        <div class="board-desc">${esc(b.description || '')}</div>
        <div class="board-foot">
          <span><b>${b.post_count ?? 0}</b> 帖子</span>
          ${b.last_post_at ? `<span>最后更新 ${esc(fmtTime(b.last_post_at))}</span>` : ''}
        </div>
      </div>
    </a>`).join('');
});
