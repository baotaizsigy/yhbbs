// 粒子动效层：飘落的花瓣与雪点（Canvas，轻量；尊重 prefers-reduced-motion）
const PALETTES = {
  snow: { petals: ['255, 168, 196', '255, 196, 214', '248, 140, 178'], snow: '255, 255, 255', petalRatio: 0.55, snowAlpha: 0.85 },
  paper: { petals: ['124, 44, 52', '14, 108, 77', '196, 140, 96'], snow: '255, 252, 240', petalRatio: 0.85, snowAlpha: 0.5 },
  glass: { petals: ['157, 196, 255', '127, 224, 207'], snow: '200, 220, 255', petalRatio: 0.25, snowAlpha: 0.7 },
};

export function initFx() {
  if (window.__yhFx) return;
  window.__yhFx = true;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = document.createElement('canvas');
  canvas.id = 'yh-fx';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let W = 0;
  let H = 0;
  let DPR = 1;
  let particles = [];
  let raf = 0;
  let last = 0;
  let running = true;
  let theme = document.documentElement.getAttribute('data-theme') || 'snow';

  const palette = () => PALETTES[theme] || PALETTES.snow;

  function spawn(initial) {
    const p = palette();
    const isPetal = Math.random() < p.petalRatio;
    return {
      kind: isPetal ? 'petal' : 'snow',
      x: Math.random() * W,
      y: initial ? Math.random() * H : -20 - Math.random() * 80,
      r: isPetal ? 4 + Math.random() * 6 : 1.1 + Math.random() * 2.6,
      vy: isPetal ? 0.28 + Math.random() * 0.55 : 0.18 + Math.random() * 0.4,
      vx: (Math.random() - 0.5) * 0.35,
      sway: Math.random() * Math.PI * 2,
      swaySpeed: 0.004 + Math.random() * 0.01,
      swayAmp: 0.25 + Math.random() * 0.7,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.02,
      alpha: isPetal ? 0.42 + Math.random() * 0.4 : 0.22 + Math.random() * 0.45,
      color: isPetal ? p.petals[Math.floor(Math.random() * p.petals.length)] : p.snow,
      snowAlpha: p.snowAlpha,
    };
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const target = Math.max(16, Math.min(60, Math.round((W * H) / 26000)));
    if (particles.length > target) particles.length = target;
    while (particles.length < target) particles.push(spawn(true));
  }

  function drawPetal(x, y, r, rot, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.bezierCurveTo(r * 1.05, -r * 0.45, r * 0.7, r * 0.75, 0, r);
    ctx.bezierCurveTo(-r * 0.7, r * 0.75, -r * 1.05, -r * 0.45, 0, -r);
    ctx.fillStyle = `rgba(${color}, ${alpha})`;
    ctx.fill();
    ctx.restore();
  }

  function drawSnow(x, y, r, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.4);
    g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    g.addColorStop(0.55, `rgba(255, 255, 255, ${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  function frame(t) {
    if (!running) return;
    const dt = Math.min(40, t - (last || t));
    last = t;
    ctx.clearRect(0, 0, W, H);
    for (const p of particles) {
      p.sway += p.swaySpeed * dt;
      p.x += (p.vx + Math.sin(p.sway) * p.swayAmp) * dt * 0.09;
      p.y += p.vy * dt * 0.09;
      p.rot += p.vr * dt * 0.09;
      if (p.y > H + 26 || p.x < -46 || p.x > W + 46) Object.assign(p, spawn(false));
      if (p.kind === 'petal') drawPetal(p.x, p.y, p.r, p.rot, p.color, p.alpha);
      else drawSnow(p.x, p.y, p.r, p.alpha * p.snowAlpha);
    }
    raf = requestAnimationFrame(frame);
  }

  function start() {
    running = true;
    if (!raf) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  resize();
  start();

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 150);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      running = false;
      cancelAnimationFrame(raf);
      raf = 0;
    } else {
      start();
    }
  });

  new MutationObserver(() => {
    theme = document.documentElement.getAttribute('data-theme') || 'snow';
    const p = palette();
    for (const part of particles) {
      if (part.kind === 'petal') part.color = p.petals[Math.floor(Math.random() * p.petals.length)];
      part.snowAlpha = p.snowAlpha;
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
