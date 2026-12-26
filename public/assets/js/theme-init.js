// 在 CSS 渲染前确定主题，避免闪屏。可用 ?theme=snow|paper|glass 强制预览。
(function () {
  try {
    var q = new URLSearchParams(location.search).get('theme');
    var allowed = ['snow', 'paper', 'glass'];
    var t = allowed.indexOf(q) >= 0 ? q : localStorage.getItem('yh-theme');
    if (allowed.indexOf(t) < 0) t = 'snow';
    document.documentElement.setAttribute('data-theme', t);
    if (q) localStorage.setItem('yh-theme', t);
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'snow');
  }
})();