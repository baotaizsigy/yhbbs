// 登录 / 注册（邮箱注册 + 免邮箱申请）
import { sb, CONFIG, boot, qs, esc, toast, safeNext, refreshAuth } from './core.js';

const USERNAME_RE = /^[^\s@\/\\:*?"<>|]{2,16}$/;

boot('', async (ctx) => {
  const page = document.body.dataset.page;
  if (page === 'login') initLogin(ctx);
  else if (page === 'register') initRegister();
});

/* ---------------- 登录 ---------------- */
function initLogin(ctx) {
  if (ctx.user && ctx.profile && ctx.profile.approved) {
    location.replace(safeNext('/'));
    return;
  }
  const form = qs('#login-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idInput = qs('#login-id').value.trim();
    const password = qs('#login-password').value;
    const errEl = qs('#login-error');
    errEl.textContent = '';
    if (!idInput || !password) { errEl.textContent = '请填写账号和密码'; return; }

    const email = idInput.includes('@') ? idInput : `${idInput.toLowerCase()}@${CONFIG.NOEMAIL_DOMAIN}`;
    const btn = qs('#login-submit');
    btn.disabled = true;
    btn.textContent = '登录中…';
    const { error } = await sb.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    btn.textContent = '登录';
    if (error) {
      const m = String(error.message || '');
      if (/invalid|credentials/i.test(m)) errEl.textContent = '账号或密码不对，再检查一下';
      else if (/email not confirmed/i.test(m)) errEl.textContent = '邮箱还没验证，请先点邮件里的确认链接';
      else errEl.textContent = m || '登录失败，请稍后再试';
      return;
    }
    const fresh = await refreshAuth();
    if (fresh.profile && !fresh.profile.approved) toast('登录成功，账号正在等待管理员审核', 'ok');
    location.href = safeNext('/');
  });
}

/* ---------------- 注册 ---------------- */
function initRegister() {
  const tabs = [...document.querySelectorAll('.auth-tabs .tab')];
  const emailForm = qs('#email-form');
  const noemailForm = qs('#noemail-form');
  const doneEl = qs('#register-done');
  const footEl = qs('#register-foot');

  function activate(tabName) {
    tabs.forEach((t) => t.classList.toggle('is-active', t.dataset.tab === tabName));
    emailForm.hidden = tabName !== 'email';
    noemailForm.hidden = tabName !== 'noemail';
  }
  tabs.forEach((t) => t.addEventListener('click', () => activate(t.dataset.tab)));
  if (location.hash === '#noemail') activate('noemail');
  window.addEventListener('hashchange', () => {
    if (location.hash === '#noemail') activate('noemail');
  });

  function showDone(html) {
    emailForm.hidden = true;
    noemailForm.hidden = true;
    tabs.forEach((t) => { t.disabled = true; });
    doneEl.hidden = false;
    doneEl.innerHTML = html;
    if (footEl) footEl.hidden = true;
  }

  function validateCommon(username, password, password2, errEl) {
    if (!USERNAME_RE.test(username)) {
      errEl.textContent = '用户名需要 2–16 位，不能含空格或 @ / \\ : * ? " < > |';
      return false;
    }
    if (password.length < 6) { errEl.textContent = '密码至少 6 位'; return false; }
    if (password !== password2) { errEl.textContent = '两次输入的密码不一样'; return false; }
    return true;
  }

  /* 邮箱注册 */
  emailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = qs('#em-error');
    errEl.textContent = '';
    const username = qs('#em-username').value.trim();
    const displayName = qs('#em-display').value.trim();
    const email = qs('#em-email').value.trim();
    const password = qs('#em-password').value;
    const password2 = qs('#em-password2').value;

    if (!validateCommon(username, password, password2, errEl)) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errEl.textContent = '邮箱格式不太对'; return; }

    const btn = qs('#em-submit');
    btn.disabled = true;
    btn.textContent = '注册中…';
    try {
      const { data: avail, error: aErr } = await sb.rpc('is_username_available', { p_username: username });
      if (aErr) throw aErr;
      if (!avail) { errEl.textContent = '这个用户名已经被占用了，换一个试试'; return; }

      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: { data: { username, display_name: displayName || username } },
      });
      if (error) {
        const m = String(error.message || '');
        if (/already|registered|exists/i.test(m)) errEl.textContent = '这个邮箱可能已经注册过了，直接登录试试';
        else errEl.textContent = m || '注册失败，请稍后再试';
        return;
      }
      if (data && data.session) {
        toast('注册成功', 'ok');
        location.href = '/';
        return;
      }
      showDone(`<b style="font-size:17px;font-family:var(--font-display)">注册成功，还差一步</b>
        <p class="small dim">确认邮件已经发到 <b>${esc(email)}</b>，点开里面的链接后就能登录了。没收到的话翻翻垃圾箱。</p>
        <a class="btn btn-primary" href="/login.html">去登录</a>`);
    } catch (err) {
      errEl.textContent = err?.message || '注册失败，请稍后再试';
    } finally {
      btn.disabled = false;
      btn.textContent = '注册';
    }
  });

  /* 免邮箱申请 */
  noemailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = qs('#ne-error');
    errEl.textContent = '';
    const username = qs('#ne-username').value.trim();
    const displayName = qs('#ne-display').value.trim();
    const password = qs('#ne-password').value;
    const password2 = qs('#ne-password2').value;
    const note = qs('#ne-note').value.trim();

    if (!validateCommon(username, password, password2, errEl)) return;
    if (note.length < 2) { errEl.textContent = '请填写申请理由（班级 + 姓名 + 用途）'; return; }

    const btn = qs('#ne-submit');
    btn.disabled = true;
    btn.textContent = '提交中…';
    try {
      const res = await fetch('/api/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, display_name: displayName, note }),
      });
      let data = null;
      try { data = await res.json(); } catch { /* ignore */ }
      if (!res.ok || !data || !data.ok) {
        errEl.textContent = (data && data.error) || `提交失败（${res.status}）`;
        return;
      }
      showDone(`<b style="font-size:17px;font-family:var(--font-display)">申请已提交</b>
        <p class="small dim">管理员核对信息后会通过审核。通过以后，用用户名 <b>${esc(username)}</b> 和刚才设置的密码登录就行。</p>
        <a class="btn btn-ghost" href="/login.html">去登录页</a>`);
    } catch (err) {
      errEl.textContent = '网络好像不太行，稍后再试';
    } finally {
      btn.disabled = false;
      btn.textContent = '提交申请';
    }
  });
}
