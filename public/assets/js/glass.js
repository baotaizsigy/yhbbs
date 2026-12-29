// 青音液态玻璃（Qyin Liquid Glass 3.0.1，MIT）接入
// 参数按用户要求：微光反光 subtle、玻璃常驻 persistent、
// 透明度 199%（工作台百分数换算 2 - 199/50 → 覆盖度取下限 0）、
// 磨砂 44% → frost .44、厚度 65% → thickness .65；
// 手感沿用青音默认；键盘激活与 prefers-reduced-motion 由运行库支持。
// 运行库自托管在 /assets/vendor/qglass/（CSP 仅允许 self，无外链）。
// 说明：不走 WebGL 折射采样（部分浏览器合成层会把镜片画成不透明深色），
// 按「分层近似」路线用 CSS backdrop-filter 真实磨砂——任何浏览器都稳定。

const RUNTIME = '/assets/vendor/qglass/';
const BUTTON_SEL = 'button.btn, button.icon-btn, button.fb-btn';
const TABS_SEL = '.tabs[id="feed-tabs"]';

let glassReady = null;
function loadCss() {
  if (document.querySelector(`link[href="${RUNTIME}glass.css"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = RUNTIME + 'glass.css';
  document.head.appendChild(l);
}
function loadScript(name) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = RUNTIME + name;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('玻璃运行库加载失败：' + name));
    document.head.appendChild(s);
  });
}

function siteTheme() {
  return document.documentElement.getAttribute('data-theme') === 'glass' ? 'dark' : 'light';
}

function mountAll(root) {
  const glass = window.QyinGlass;
  if (!glass) return;
  root.querySelectorAll(BUTTON_SEL).forEach((el) => {
    try { glass.button(el); } catch { /* 单个失败不影响其他 */ }
  });
  root.querySelectorAll(TABS_SEL).forEach((el) => {
    if (!el.querySelector('.tab')) return;
    try { glass.tabs(el, { items: '.tab', keyboard: true }); } catch { /* ignore */ }
  });
}

function ensureGlass() {
  if (glassReady) return glassReady;
  glassReady = (async () => {
    loadCss();
    await loadScript('core.js');
    await Promise.all([loadScript('button.js'), loadScript('tabs.js')]);
    const glass = window.QyinGlass;
    if (!glass) return;
    glass.configure({
      reflection: 'subtle',
      appearance: 'persistent',
      opacity: 0,
      frost: 0.44,
      thickness: 0.65,
      theme: siteTheme(),
      // 按用户要求保留原配色：宿主底色/图标/边框配合 v3.9 CSS 保留，镜片叠加微光与按压物理
      components: {
        button: { keepHostPaint: true, wrapText: true },
        tabs: { items: '.tab', keyboard: true },
      },
    });
    // 首次挂载已存在的控件
    mountAll(document);
    document.body.classList.add('qg-on'); // CSS 借此关掉与镜片物理叠加的原生按压位移
    // 之后动态出现的按钮/弹窗/卡片自动挂载
    const mo = new MutationObserver((muts) => {
      let pending = null;
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.matches?.(BUTTON_SEL)) (pending ??= []).push(n);
          if (n.querySelectorAll) {
            const hit = n.querySelectorAll(BUTTON_SEL);
            if (hit.length) (pending ??= []).push(...hit);
          }
        }
      }
      if (pending) {
        // 不用 requestAnimationFrame：后台/无焦点标签页会冻结 rAF，导致新按钮漏挂载
        setTimeout(() => {
          const glass = window.QyinGlass;
          if (!glass) return;
          pending.forEach((el) => {
            if (el.isConnected) { try { glass.button(el); } catch { /* ignore */ } }
          });
          pending = null;
        }, 0);
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    // 站点主题切换时同步玻璃明暗
    new MutationObserver(() => {
      glass.configure({ theme: siteTheme() });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  })().catch(() => { /* 运行库不可用时保持原样 */ });
  return glassReady;
}

ensureGlass();
