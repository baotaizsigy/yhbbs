// 分享图生成：3:4 竖屏（1080×1440）品牌卡片 + 二维码
// 配色固定为品牌暖色（米白纸 + 校徽红 + 松绿 + 金棕），不随站点主题变化
import { sb, esc, qs, icon, toast, fmtDate, anonAlias, openModal } from './core.js';
import { makeQR } from './qrcode.js';

const W = 1080;
const H = 1440;

// 品牌色板（与「英华纸张」主题同源：纸白 + 校徽红 + 松绿 + 金棕）
const C = {
  bg: '#fbf6ec',
  bgDot: 'rgba(124, 44, 52, .055)',
  washGreen: 'rgba(14, 108, 77, .07)',
  washRed: 'rgba(124, 44, 52, .06)',
  frameGold: '#b98a3e',
  frameRed: '#7c2c34',
  ink: '#322c22',
  inkDim: '#6b6252',
  inkMuted: '#9a8e78',
  red: '#7c2c34',
  green: '#0e6c4d',
  gold: '#b98a3e',
  panel: '#fffdf8',
  panelLine: '#e6dcc8',
  qrDark: '#2f2a22',
  white: '#fffdf8',
};
const FONT_SERIF = '"Songti SC", "Noto Serif SC", "Source Han Serif SC", "STSong", "SimSun", serif';
const FONT_SANS = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC", sans-serif';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImage(src, cors = false) {
  return new Promise((resolve) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// 按像素宽度断行；超过 maxLines 行时末行加省略号
function wrapText(ctx, text, maxWidth, maxLines) {
  const lines = [];
  let line = '';
  for (const ch of String(text || '')) {
    if (ch === '\n') { lines.push(line); line = ''; continue; }
    if (ctx.measureText(line + ch).width > maxWidth && line) { lines.push(line); line = ch; }
    else line += ch;
    if (lines.length >= maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length >= maxLines) {
    let last = lines[maxLines - 1] || '';
    while (ctx.measureText(last + '…').width > maxWidth && last) last = last.slice(0, -1);
    lines[maxLines - 1] = last + '…';
  }
  return lines;
}

function drawDivider(ctx, cx, y, width = 190) {
  ctx.save();
  ctx.strokeStyle = C.frameGold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - width / 2, y);
  ctx.lineTo(cx - 14, y);
  ctx.moveTo(cx + 14, y);
  ctx.lineTo(cx + width / 2, y);
  ctx.stroke();
  ctx.fillStyle = C.red;
  ctx.translate(cx, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-5, -5, 10, 10);
  ctx.restore();
}

function drawHeart(ctx, x, y, s, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 24, s / 24);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(12, 21);
  ctx.bezierCurveTo(4, 15, 1, 10.5, 3, 6.8);
  ctx.bezierCurveTo(5, 3.4, 9.4, 3, 12, 6);
  ctx.bezierCurveTo(14.6, 3, 19, 3.4, 21, 6.8);
  ctx.bezierCurveTo(23, 10.5, 20, 15, 12, 21);
  ctx.fill();
  ctx.restore();
}

function drawBubble(ctx, x, y, s, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 24, s / 24);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(4, 4);
  ctx.lineTo(20, 4);
  ctx.quadraticCurveTo(22, 4, 22, 6);
  ctx.lineTo(22, 14);
  ctx.quadraticCurveTo(22, 16, 20, 16);
  ctx.lineTo(12, 16);
  ctx.lineTo(7, 20.5);
  ctx.lineTo(7.5, 16);
  ctx.lineTo(4, 16);
  ctx.quadraticCurveTo(2, 16, 2, 14);
  ctx.lineTo(2, 6);
  ctx.quadraticCurveTo(2, 4, 4, 4);
  ctx.fill();
  ctx.restore();
}

/* 二维码：白卡 + 红框 + 中心小花（纠错 M，盖 ≤3% 面积安全） */
function drawQR(ctx, url, cx, top, box) {
  const qr = makeQR(url);
  const pad = Math.round(box * 0.075);
  const quiet = 4;
  const n = qr.size + quiet * 2;
  const cell = box / n;
  ctx.save();
  ctx.shadowColor = 'rgba(60, 44, 30, .18)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = C.white;
  rr(ctx, cx - box / 2 - pad, top - pad, box + pad * 2, box + pad * 2, 14);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = C.frameRed;
  ctx.lineWidth = 2.5;
  rr(ctx, cx - box / 2 - pad + 5, top - pad + 5, box + pad * 2 - 10, box + pad * 2 - 10, 10);
  ctx.stroke();
  ctx.fillStyle = C.qrDark;
  const ox = cx - box / 2;
  // 模块按整数像素边界绘制：既无缝隙（间隙会打断定位图形），也无亚像素接缝
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (!qr.dark(r, c)) continue;
      const x0 = Math.round(ox + (quiet + c) * cell);
      const x1 = Math.round(ox + (quiet + c + 1) * cell);
      const y0 = Math.round(top + (quiet + r) * cell);
      const y1 = Math.round(top + (quiet + r + 1) * cell);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }
  // 中心品牌小花：白底圆 + 松绿花瓣 + 金芯
  const cc = Math.floor(qr.size / 2);
  const px = ox + (quiet + cc) * cell + cell / 2;
  const py = top + (quiet + cc) * cell + cell / 2;
  ctx.fillStyle = C.white;
  ctx.beginPath();
  ctx.arc(px, py, cell * 3.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.green;
  for (let k = 0; k < 5; k++) {
    const a = -Math.PI / 2 + (k * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.arc(px + Math.cos(a) * cell * 1.3, py + Math.sin(a) * cell * 1.3, cell * 1.05, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = C.gold;
  ctx.beginPath();
  ctx.arc(px, py, cell * 0.85, 0, Math.PI * 2);
  ctx.fill();
}

/* 底部固定区锚点（从下往上倒排，保证互不重叠） */
const FOOT = {
  qrBox: 292,          // 二维码边长
  qrTop: 1012,         // 二维码顶
  captionY: 1352,      // 「扫码查看帖子全文」基线
  siteY: 1388,         // 站点行基线
  dividerY: 968,       // 花饰分隔线
  statsY: 900,        // 数据行（♥ 点赞 / 评论）中心
};

async function paint(post, withImage) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const cx = W / 2;

  // 底色 + 氛围晕染 + 纸点纹
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  let g = ctx.createRadialGradient(W * 0.9, 80, 0, W * 0.9, 80, 620);
  g.addColorStop(0, C.washGreen);
  g.addColorStop(1, 'rgba(14,108,77,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  g = ctx.createRadialGradient(60, H * 0.34, 0, 60, H * 0.34, 560);
  g.addColorStop(0, C.washRed);
  g.addColorStop(1, 'rgba(124,44,52,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = C.bgDot;
  for (let y = 30; y < H; y += 26) {
    for (let x = 30 + ((y / 26) % 2) * 13; x < W; x += 26) {
      ctx.beginPath();
      ctx.arc(x, y, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 双线描边（外金内红）
  ctx.strokeStyle = C.frameGold;
  ctx.lineWidth = 3;
  rr(ctx, 26, 26, W - 52, H - 52, 22);
  ctx.stroke();
  ctx.strokeStyle = C.frameRed;
  ctx.lineWidth = 1.6;
  rr(ctx, 40, 40, W - 80, H - 80, 16);
  ctx.stroke();

  // ---------- 页眉：校徽 + 站名 ----------
  const crest = await loadImage('/assets/img/crest.png');
  let y = 92;
  if (crest) {
    const ch = 106;
    const cw = ch * (crest.width / crest.height) || 106;
    ctx.save();
    ctx.shadowColor = 'rgba(60, 40, 40, .25)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.drawImage(crest, cx - cw / 2, y, cw, ch);
    ctx.restore();
    y += ch;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  try { ctx.letterSpacing = '10px'; } catch { /* 老浏览器忽略字距 */ }
  ctx.fillStyle = C.red;
  ctx.font = `700 56px ${FONT_SERIF}`;
  ctx.fillText('英华小论坛', cx + 5, y + 64);
  try { ctx.letterSpacing = '0px'; } catch { /* ignore */ }
  ctx.fillStyle = C.inkMuted;
  ctx.font = `400 24px ${FONT_SERIF}`;
  ctx.fillText('佛山英华学校 · 同学之间交流信息', cx, y + 102);
  drawDivider(ctx, cx, y + 138);

  // ---------- 帖子内容（区域：y ~ FOOT.statsY - 28） ----------
  const innerX = 108;
  const innerW = W - innerX * 2;
  const contentBottom = FOOT.statsY - 34;
  y += 180;

  // 板块胶囊
  ctx.font = `500 26px ${FONT_SANS}`;
  const boardText = post.board_kind === 'confession' ? '表白墙' : (post.board_name || '论坛');
  const bw = ctx.measureText(boardText).width + 56;
  ctx.fillStyle = C.red;
  rr(ctx, cx - bw / 2, y, bw, 46, 23);
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.fillText(boardText, cx, y + 32);
  y += 80;

  // 标题（最多两行，没有标题的帖子取正文开头当标题）
  const title = String(post.title || post.content || '').trim();
  ctx.fillStyle = C.ink;
  ctx.font = `700 46px ${FONT_SERIF}`;
  const titleLines = title ? wrapText(ctx, title, innerW, 2) : [];
  for (const line of titleLines) {
    ctx.fillText(line, cx, y + 44);
    y += 62;
  }
  y += 10;

  // 作者 · 日期（匿名帖只显示匿名代号，绝不带真实身份）
  const author = post.is_anonymous ? anonAlias(post.id) : (post.author_name || '用户');
  ctx.fillStyle = C.inkDim;
  ctx.font = `400 26px ${FONT_SANS}`;
  ctx.fillText(`${author} · ${fmtDate(post.created_at)}`, cx, y + 24);
  y += 60;

  // 配图（如有）：与文字摘录互斥，保证不越界
  let img = null;
  if (withImage && Array.isArray(post.images) && post.images[0]) {
    img = await loadImage(post.images[0], true);
  }
  const content = String(post.content || '').trim();
  const titleFromContent = !post.title;
  let excerptLines = [];

  if (img && img.height / img.width >= 0.9) {
    // 竖图太占空间，不进分享卡，走文字
    img = null;
  }

  if (img) {
    const maxImgH = contentBottom - y;
    const boxH = Math.min(252, maxImgH - 8);
    if (boxH >= 140) {
      const boxW = innerW;
      const scale = Math.max(boxW / img.width, boxH / img.height);
      ctx.save();
      ctx.shadowColor = 'rgba(60, 44, 30, .28)';
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 12;
      ctx.fillStyle = C.panel;
      rr(ctx, cx - boxW / 2, y, boxW, boxH, 16);
      ctx.fill();
      ctx.restore();
      ctx.save();
      rr(ctx, cx - boxW / 2, y, boxW, boxH, 16);
      ctx.clip();
      ctx.drawImage(img, cx - boxW / 2 + (boxW - img.width * scale) / 2, y + (boxH - img.height * scale) / 2, img.width * scale, img.height * scale);
      ctx.restore();
      ctx.strokeStyle = 'rgba(185, 138, 62, .5)';
      ctx.lineWidth = 2;
      rr(ctx, cx - boxW / 2, y, boxW, boxH, 16);
      ctx.stroke();
      img = { drawn: true };
    } else {
      img = null;
    }
  }

  if (!img) {
    // 文字摘录面板
    ctx.font = `400 32px ${FONT_SANS}`;
    const maxPanel = contentBottom - y;
    let maxLines = titleFromContent ? 6 : 5;
    const lineH = 52;
    const panelH = (n) => n * lineH + 56;
    while (maxLines >= 2 && panelH(maxLines) > maxPanel) maxLines--;
    if (maxLines < 2) maxLines = 2;
    excerptLines = wrapText(ctx, content, innerW - 60, maxLines);
    const panelHeight = excerptLines.length ? panelH(excerptLines.length) : 0;
    if (panelHeight) {
      ctx.save();
      ctx.shadowColor = 'rgba(60, 44, 30, .12)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 8;
      ctx.fillStyle = C.panel;
      rr(ctx, innerX, y, innerW, panelHeight, 14);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = C.panelLine;
      ctx.lineWidth = 1.5;
      rr(ctx, innerX, y, innerW, panelHeight, 14);
      ctx.stroke();
      ctx.fillStyle = C.red;
      rr(ctx, innerX, y, 7, panelHeight, 4);
      ctx.fill();
      ctx.fillStyle = 'rgba(185, 138, 62, .55)';
      ctx.font = `700 92px ${FONT_SERIF}`;
      ctx.textAlign = 'left';
      ctx.fillText('『', innerX + 22, y + 86);
      ctx.textAlign = 'center';
      ctx.fillText('』', innerX + innerW - 96, y + panelHeight - 18);
      ctx.fillStyle = C.inkDim;
      ctx.font = `400 32px ${FONT_SANS}`;
      ctx.textAlign = 'left';
      excerptLines.forEach((line, i) => {
        ctx.fillText(line, innerX + 96, y + 42 + i * lineH + 8);
      });
      ctx.textAlign = 'center';
    }
  }

  // ---------- 数据行（固定锚点） ----------
  const statsY = FOOT.statsY;
  ctx.fillStyle = C.inkMuted;
  ctx.font = `500 30px ${FONT_SANS}`;
  const likeStr = String(post.like_count ?? 0);
  const cmtStr = String(post.comment_count ?? 0);
  const likeW = ctx.measureText(likeStr).width;
  const cmtW = ctx.measureText(cmtStr).width;
  const groupW = 30 + 12 + likeW + 46 + 30 + 12 + cmtW;
  let sx = cx - groupW / 2;
  drawHeart(ctx, sx + 15, statsY - 10, 30, C.red);
  ctx.fillStyle = C.red;
  ctx.textAlign = 'left';
  ctx.fillText(likeStr, sx + 30 + 12, statsY);
  sx += 30 + 12 + likeW + 46;
  drawBubble(ctx, sx + 15, statsY - 10, 30, C.green);
  ctx.fillStyle = C.green;
  ctx.fillText(cmtStr, sx + 30 + 12, statsY);
  ctx.textAlign = 'center';

  // ---------- 底部：花饰 + 二维码 + 文案 ----------
  drawDivider(ctx, cx, FOOT.dividerY, 150);
  drawQR(ctx, shareUrl(post), cx, FOOT.qrTop, FOOT.qrBox);
  ctx.fillStyle = C.inkDim;
  ctx.font = `500 30px ${FONT_SERIF}`;
  ctx.fillText('扫码查看帖子全文', cx, FOOT.captionY);
  ctx.fillStyle = C.inkMuted;
  ctx.font = `400 24px ${FONT_SANS}`;
  try { ctx.letterSpacing = '3px'; } catch { /* ignore */ }
  ctx.fillText(`英华小论坛 · ${location.host}`, cx + 2, FOOT.siteY);
  try { ctx.letterSpacing = '0px'; } catch { /* ignore */ }

  return canvas;
}

function shareUrl(post) {
  return `${location.origin}/post.html?id=${encodeURIComponent(post.id)}`;
}

/* 入口：渲染分享图（跨域图片导致画布污染时自动去掉配图重画） */
export async function renderShareCanvas(post) {
  const canvas = await paint(post, true);
  try {
    canvas.toDataURL();
    return canvas;
  } catch {
    return paint(post, false);
  }
}

/* ---------- 分享弹窗 ---------- */
export async function openShareModal(post, ctx) {
  const url = shareUrl(post);
  openModal(`
    <div class="modal share-modal" role="dialog" aria-modal="true" aria-label="分享帖子">
      <button class="icon-btn modal-close" data-close aria-label="关闭">${icon('close')}</button>
      <h3 class="modal-title">分享${post.title ? '：' + esc(String(post.title).slice(0, 14)) + (String(post.title).length > 14 ? '…' : '') : '帖子'}</h3>
      <div class="share-preview" id="share-preview">
        <div class="spinner"></div><span class="muted small">正在生成分享图…</span>
      </div>
      <div class="share-link-row">
        <input class="share-link-input" id="share-link" readonly value="${esc(url)}">
        <button class="btn btn-ghost btn-sm" type="button" id="share-copy-link" title="复制链接">${icon('mark')}复制</button>
      </div>
      <div class="share-actions">
        <button class="btn btn-primary" type="button" id="share-copy-image">${icon('image')}复制图片</button>
        <button class="btn btn-ghost" type="button" id="share-save-image">${icon('up')}保存图片</button>
      </div>
      <div class="share-tip small muted">复制图片可以直接发到群里</div>
    </div>`);

  const copyLinkBtn = qs('#share-copy-link');
  const linkInput = qs('#share-link');
  copyLinkBtn.addEventListener('click', async () => {
    const ok = await copyText(linkInput.value);
    toast(ok ? '链接已复制' : '复制失败，请手动选择复制', ok ? 'ok' : 'error');
    if (ok) {
      copyLinkBtn.innerHTML = `${icon('check')}已复制`;
      setTimeout(() => { copyLinkBtn.innerHTML = `${icon('mark')}复制`; }, 1600);
    }
  });

  const preview = qs('#share-preview');
  let blob = null;
  try {
    const canvas = await renderShareCanvas(post);
    const dataUrl = canvas.toDataURL('image/png');
    blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    preview.innerHTML = `<img src="${dataUrl}" alt="分享图预览" id="share-img">`;
  } catch (e) {
    preview.innerHTML = `<div class="empty"><b>分享图生成失败</b><span>${esc(e?.message || '请刷新重试')}</span></div>`;
  }

  qs('#share-copy-image').addEventListener('click', async () => {
    if (!blob) return toast('图片还没生成好', 'warn');
    try {
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') throw new Error('unsupported');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast('图片已复制，去粘贴吧', 'ok');
    } catch {
      toast('当前浏览器不支持复制图片，请点「保存图片」', 'warn');
    }
  });

  qs('#share-save-image').addEventListener('click', () => {
    const img = qs('#share-img');
    if (!img) return toast('图片还没生成好', 'warn');
    const a = document.createElement('a');
    a.href = img.src;
    a.download = `英华小论坛-${String(post.title || post.id).slice(0, 24).replace(/[\\/:*?"<>|]/g, '') || post.id}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('已开始下载', 'ok');
  });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/* 卡片上的分享按钮：按帖子 id 拉一次详情再弹分享 */
export async function sharePostById(id, ctx) {
  if (!id) return;
  const { data: post, error } = await sb.from('post_feed').select('*').eq('id', id).maybeSingle();
  if (error || !post) { toast('帖子不存在或已被删除', 'error'); return; }
  openShareModal(post, ctx);
}
