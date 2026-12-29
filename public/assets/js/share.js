// 分享图生成：3:4 竖屏（1080×1440）品牌卡片 + 二维码
// v2 排版：标题与正文同一面板；作者行（头像 + 名字 + 日期，匿名用文字头像）；
// 二维码缩小置左，右侧「扫码进入论坛」提示；不显示点赞/评论数量。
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

/* 作者头像：圆框裁切；匿名或无图时用品牌色文字头像（取名字首字，匿名为「匿」） */
function drawAvatar(ctx, cx, cy, r, img, fallbackChar) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.shadowColor = 'rgba(60, 44, 30, .22)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (img) {
    const s = Math.max((r * 2) / img.width, (r * 2) / img.height);
    ctx.drawImage(img, cx - (img.width * s) / 2, cy - (img.height * s) / 2, img.width * s, img.height * s);
  } else {
    ctx.fillStyle = C.red;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = C.white;
    ctx.font = `600 ${Math.round(r * 1.05)}px ${FONT_SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackChar, cx, cy + r * 0.06);
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(185, 138, 62, .55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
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

/* 底部固定区锚点：二维码（小）居左，右侧扫码提示（间隔拉开） */
const FOOT = {
  dividerY: 1000,
  qrBox: 190,
  qrTop: 1044,
  qrCx: 363,        // 二维码白卡中心 x（整组水平居中：卡 218 + 间距 64 + 文案区）
  textX: 536,       // 右侧文案左缘
  textMainY: 1126,   // 「扫码进入论坛」基线
  underlineY: 1144,  // 金色小下划线
  textSubY: 1186,   // 副文案基线
  siteY: 1372,      // 站点行基线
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

  // ---------- 帖子内容（区域：y ~ FOOT.dividerY - 40） ----------
  const innerX = 108;
  const innerW = W - innerX * 2;
  const contentBottom = FOOT.dividerY - 40;
  y = 470;

  // 板块胶囊
  ctx.font = `500 26px ${FONT_SANS}`;
  const boardText = post.board_kind === 'confession' ? '表白墙' : (post.board_name || '论坛');
  const bw = ctx.measureText(boardText).width + 56;
  ctx.fillStyle = C.red;
  rr(ctx, cx - bw / 2, y, bw, 44, 22);
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.fillText(boardText, cx, y + 30);
  y += 44 + 24;

  // 作者行（头像 + 名字 + 日期；匿名只显示匿名代号与文字头像）——在标题上方
  const authorH = 58;
  const authorTop = y;
  const displayName = post.is_anonymous ? anonAlias(post.id) : (post.author_name || '用户');
  let avatarImg = null;
  if (!post.is_anonymous && post.author_avatar) {
    avatarImg = await loadImage(post.author_avatar, true);
  }
  const avatarChar = post.is_anonymous ? '匿' : [...String(displayName)][0] || '匿';
  const midY = authorTop + authorH / 2;
  const avatarR = 23;
  ctx.font = `600 27px ${FONT_SANS}`;
  const nameW = ctx.measureText(displayName).width;
  ctx.font = `400 23px ${FONT_SANS}`;
  const dateText = fmtDate(post.created_at);
  const dateW = ctx.measureText(dateText).width;
  const dotW = ctx.measureText('·').width;
  const groupW = avatarR * 2 + 14 + nameW + 16 + dotW + 12 + dateW;
  const ax = cx - groupW / 2;
  drawAvatar(ctx, ax + avatarR, midY, avatarR, avatarImg, avatarChar);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.ink;
  ctx.font = `600 27px ${FONT_SANS}`;
  ctx.fillText(displayName, ax + avatarR * 2 + 14, midY + 9);
  const dotX = ax + avatarR * 2 + 14 + nameW + 16;
  ctx.fillStyle = C.inkMuted;
  ctx.font = `400 23px ${FONT_SANS}`;
  ctx.fillText('·', dotX, midY + 9);
  ctx.fillText(dateText, dotX + dotW + 12, midY + 9);
  ctx.textAlign = 'center';
  y += authorH + 18;

  // 配图（如有）：内容区底部整宽横幅
  let img = null;
  if (withImage && Array.isArray(post.images) && post.images[0]) {
    img = await loadImage(post.images[0], true);
  }
  const hasImg = !!img;

  // 面板：标题 + 正文同一块（左侧红线；标题左对齐，与正文同起点）
  const title = String(post.title || '').trim();
  const content = String(post.content || '').trim();
  const panelBottom = hasImg ? contentBottom - 150 - 18 : contentBottom - 16;
  const avail = panelBottom - y;
  const padT = title ? 38 : 34;
  const padB = 36;
  const exX = innerX + 44;
  let titleMax = title ? (hasImg ? 1 : 2) : 0;
  ctx.font = `700 40px ${FONT_SERIF}`;
  while (titleMax > 0 && padT + titleMax * 52 + 14 + padB > avail) titleMax--;
  const titleLines = titleMax > 0 ? wrapText(ctx, title, innerW - 88, titleMax) : [];
  const hasTitle = titleLines.length > 0;
  const exFont = hasTitle ? 30 : 32;
  const exLineH = hasTitle ? 44 : 48;
  ctx.font = `400 ${exFont}px ${FONT_SANS}`;
  let maxEx = Math.floor((avail - padT - padB - (hasTitle ? titleLines.length * 52 + 14 : 0)) / exLineH);
  if (maxEx < 0) maxEx = 0;
  const exLines = content ? wrapText(ctx, content, innerW - 88, maxEx) : [];

  if (hasTitle || exLines.length) {
    const panelH = padT + (hasTitle ? titleLines.length * 52 + 14 : 0) + exLines.length * exLineH + padB;
    ctx.save();
    ctx.shadowColor = 'rgba(60, 44, 30, .12)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = C.panel;
    rr(ctx, innerX, y, innerW, panelH, 14);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = C.panelLine;
    ctx.lineWidth = 1.5;
    rr(ctx, innerX, y, innerW, panelH, 14);
    ctx.stroke();
    ctx.fillStyle = C.red;
    rr(ctx, innerX, y, 7, panelH, 4);
    ctx.fill();
    // 标题（左对齐，衬线）
    ctx.textAlign = 'left';
    if (hasTitle) {
      ctx.fillStyle = C.ink;
      ctx.font = `700 40px ${FONT_SERIF}`;
      titleLines.forEach((ln, i) => {
        ctx.fillText(ln, exX, y + padT + 38 + i * 52);
      });
    }
    // 正文（左对齐，与标题同起点）
    if (exLines.length) {
      ctx.fillStyle = C.inkDim;
      ctx.font = `400 ${exFont}px ${FONT_SANS}`;
      const exY0 = y + padT + (hasTitle ? titleLines.length * 52 + 14 : 0) + exFont * 0.92 + 6;
      exLines.forEach((ln, i) => {
        ctx.fillText(ln, exX, exY0 + i * exLineH);
      });
    }
    ctx.textAlign = 'center';
  }

  // 配图横幅（cover 裁切）
  if (hasImg) {
    const boxH = 150;
    const boxW = innerW;
    const scale = Math.max(boxW / img.width, boxH / img.height);
    const iw = img.width * scale, ih = img.height * scale;
    ctx.save();
    ctx.shadowColor = 'rgba(60, 44, 30, .28)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = C.panel;
    rr(ctx, cx - boxW / 2, contentBottom - boxH, boxW, boxH, 16);
    ctx.fill();
    ctx.restore();
    ctx.save();
    rr(ctx, cx - boxW / 2, contentBottom - boxH, boxW, boxH, 16);
    ctx.clip();
    ctx.drawImage(img, cx - boxW / 2 + (boxW - iw) / 2, contentBottom - boxH + (boxH - ih) / 2, iw, ih);
    ctx.restore();
    ctx.strokeStyle = 'rgba(185, 138, 62, .5)';
    ctx.lineWidth = 2;
    rr(ctx, cx - boxW / 2, contentBottom - boxH, boxW, boxH, 16);
    ctx.stroke();
  }

  // ---------- 底部：花饰 + 二维码（左）+ 扫码提示（右）+ 站点行 ----------
  drawDivider(ctx, cx, FOOT.dividerY, 150);
  drawQR(ctx, shareUrl(post), FOOT.qrCx, FOOT.qrTop, FOOT.qrBox);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.ink;
  ctx.font = `700 30px ${FONT_SERIF}`;
  ctx.fillText('扫码进入论坛', FOOT.textX, FOOT.textMainY);
  ctx.fillStyle = C.gold;
  rr(ctx, FOOT.textX, FOOT.underlineY, 56, 3, 1.5);
  ctx.fill();
  ctx.fillStyle = C.inkDim;
  ctx.font = `400 22px ${FONT_SANS}`;
  ctx.fillText('评论点赞更方便', FOOT.textX, FOOT.textSubY);
  ctx.textAlign = 'center';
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
