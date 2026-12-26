// 登录 / 注册（邮箱注册 + 免邮箱申请）：Turnstile 人机验证、班级学号、昵称唯一
import {
  sb, CONFIG, boot, qs, esc, toast, safeNext, refreshAuth,
  renderTurnstile, resetTurnstile,
} from './core.js';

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

  let tsToken = '';
  let tsWidget = null;
  renderTurnstile(qs('#login-turnstile'), {
    onToken: (t) => { tsToken = t; },
    onExpire: () => { tsToken = ''; },
  }).then((id) => { tsWidget = id; }).catch((e) => {
    const errEl = qs('#login-error');
    if (errEl) errEl.textContent = e.message || '人机验证加载失败';
  });

  const form = qs('#login-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idInput = qs('#login-id').value.trim();
    const password = qs('#login-password').value;
    const className = qs('#login-class').value.trim();
    const studentNo = qs('#login-student').value.trim();
    const errEl = qs('#login-error');
    errEl.textContent = '';

    if (!idInput || !password) { errEl.textContent = '请填写账号和密码'; return; }
    if (!className || !studentNo) { errEl.textContent = '请填写班级和学号'; return; }
    if (CONFIG.TURNSTILE_SITE_KEY && !tsToken) { errEl.textContent = '请先完成人机验证'; return; }

    // IP 限流：每个 IP 15 分钟内最多登录/注册 3 次（登录与注册合并计数）
    const btn = qs('#login-submit');
    btn.disabled = true;
    btn.textContent = '登录中…';
    try {
      const gate = await fetch('/api/auth-rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login' }),
      });
      let gd = null;
      try { gd = await gate.json(); } catch { /* ignore */ }
      if (!gate.ok || !gd || !gd.ok) {
        btn.disabled = false;
        btn.textContent = '登录';
        errEl.textContent = (gd && gd.error) || '操作太频繁，请稍后再试';
        return;
      }
    } catch { /* 限流接口异常时不阻断登录 */ }
    btn.disabled = false;

    const email = idInput.includes('@') ? idInput : `${idInput.toLowerCase()}@${CONFIG.NOEMAIL_DOMAIN}`;
    btn.disabled = true;
    btn.textContent = '登录中…';
    const { data, error } = await sb.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken: tsToken || undefined },
    });
    btn.disabled = false;
    btn.textContent = '登录';
    if (error) {
      const m = String(error.message || '');
      if (/captcha/i.test(m)) errEl.textContent = '人机验证未通过，请重新验证后再试';
      else if (/invalid|credentials/i.test(m)) errEl.textContent = '账号或密码不对，再检查一下';
      else if (/email not confirmed/i.test(m)) errEl.textContent = '邮箱还没验证，请先点邮件里的确认链接';
      else errEl.textContent = m || '登录失败，请稍后再试';
      resetTurnstile(tsWidget);
      tsToken = '';
      return;
    }

    // 班级/学号核对：账号登记过就必须一致；历史账号（未登记）放行
    const uid = data && data.user && data.user.id;
    if (uid) {
      try {
        const { data: priv } = await sb.from('profile_private')
          .select('class_name, student_no').eq('id', uid).maybeSingle();
        const storedClass = (priv && priv.class_name) || '';
        const storedNo = (priv && priv.student_no) || '';
        if ((storedClass || storedNo) && (storedClass !== className || storedNo !== studentNo)) {
          await sb.auth.signOut();
          errEl.textContent = '班级或学号与账号登记的不一致，无法登录';
          resetTurnstile(tsWidget);
          tsToken = '';
          return;
        }
      } catch { /* 查询失败不阻断登录 */ }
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

  const ts = { email: '', emailWidget: null, ne: '', neWidget: null };
  renderTurnstile(qs('#em-turnstile'), {
    onToken: (t) => { ts.email = t; },
    onExpire: () => { ts.email = ''; },
  }).then((id) => { ts.emailWidget = id; }).catch(() => {});
  renderTurnstile(qs('#ne-turnstile'), {
    onToken: (t) => { ts.ne = t; },
    onExpire: () => { ts.ne = ''; },
  }).then((id) => { ts.neWidget = id; }).catch(() => {});

  function resetEmailTs() { resetTurnstile(ts.emailWidget); ts.email = ''; }
  function resetNeTs() { resetTurnstile(ts.neWidget); ts.ne = ''; }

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

  function validateCommon({ username, displayName, password, password2, className, studentNo }, errEl) {
    if (!USERNAME_RE.test(username)) {
      errEl.textContent = '用户名需要 2–16 位，不能含空格或 @ / \\ : * ? " < > |';
      return false;
    }
    if (!displayName) { errEl.textContent = '请填写昵称'; return false; }
    if (displayName.length > 24) { errEl.textContent = '昵称最多 24 字'; return false; }
    if (!className) { errEl.textContent = '请填写班级'; return false; }
    if (!studentNo) { errEl.textContent = '请填写学号'; return false; }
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
    const className = qs('#em-class').value.trim();
    const studentNo = qs('#em-student').value.trim();
    const email = qs('#em-email').value.trim();
    const password = qs('#em-password').value;
    const password2 = qs('#em-password2').value;

    if (!validateCommon({ username, displayName, password, password2, className, studentNo }, errEl)) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errEl.textContent = '邮箱格式不太对'; return; }
    if (CONFIG.TURNSTILE_SITE_KEY && !ts.email) { errEl.textContent = '请先完成人机验证'; return; }

    const btn = qs('#em-submit');
    btn.disabled = true;
    btn.textContent = '注册中…';
    let failed = false;
    try {
      const { data: avail, error: aErr } = await sb.rpc('is_username_available', { p_username: username });
      if (aErr) throw aErr;
      if (!avail) { errEl.textContent = '这个用户名已经被占用了，换一个试试'; failed = true; return; }
      const { data: nameOk, error: nErr } = await sb.rpc('is_display_name_available', { p_name: displayName });
      if (nErr) throw nErr;
      if (!nameOk) { errEl.textContent = '这个昵称已经被别人用了，换一个试试'; failed = true; return; }

      // IP 限流：每个 IP 15 分钟内最多登录/注册 3 次（登录与注册合并计数）
      const gate = await fetch('/api/auth-rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'register' }),
      });
      let gd = null;
      try { gd = await gate.json(); } catch { /* ignore */ }
      if (!gate.ok || !gd || !gd.ok) {
        errEl.textContent = (gd && gd.error) || '操作太频繁，请稍后再试';
        failed = true;
        return;
      }

      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: {
          data: { username, display_name: displayName, class_name: className, student_no: studentNo },
          captchaToken: ts.email || undefined,
        },
      });
      if (error) {
        failed = true;
        const m = String(error.message || '');
        if (/captcha/i.test(m)) errEl.textContent = '人机验证未通过，请重新验证后再试';
        else if (/already|registered|exists/i.test(m)) errEl.textContent = '这个邮箱可能已经注册过了，直接登录试试';
        else if (/already been taken|duplicate|nickname/i.test(m)) errEl.textContent = '昵称或用户名已经被占用，换一个试试';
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
      failed = true;
      errEl.textContent = err?.message || '注册失败，请稍后再试';
    } finally {
      btn.disabled = false;
      btn.textContent = '注册';
      if (failed) resetEmailTs();
    }
  });

  /* 免邮箱申请 */
  noemailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = qs('#ne-error');
    errEl.textContent = '';
    const username = qs('#ne-username').value.trim();
    const displayName = qs('#ne-display').value.trim();
    const className = qs('#ne-class').value.trim();
    const studentNo = qs('#ne-student').value.trim();
    const password = qs('#ne-password').value;
    const password2 = qs('#ne-password2').value;
    const note = qs('#ne-note').value.trim();

    if (!validateCommon({ username, displayName, password, password2, className, studentNo }, errEl)) return;
    if (note.length < 2) { errEl.textContent = '请填写补充说明'; return; }
    if (CONFIG.TURNSTILE_SITE_KEY && !ts.ne) { errEl.textContent = '请先完成人机验证'; return; }

    const btn = qs('#ne-submit');
    btn.disabled = true;
    btn.textContent = '提交中…';
    let failed = false;
    try {
      const { data: nameOk, error: nErr } = await sb.rpc('is_display_name_available', { p_name: displayName });
      if (nErr) throw nErr;
      if (!nameOk) { errEl.textContent = '这个昵称已经被别人用了，换一个试试'; failed = true; return; }

      const res = await fetch('/api/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username, password,
          display_name: displayName,
          class_name: className,
          student_no: studentNo,
          note,
          turnstile_token: ts.ne,
        }),
      });
      let data = null;
      try { data = await res.json(); } catch { /* ignore */ }
      if (!res.ok || !data || !data.ok) {
        failed = true;
        errEl.textContent = (data && data.error) || `提交失败（${res.status}）`;
        return;
      }
      showDone(`<b style="font-size:17px;font-family:var(--font-display)">申请已提交</b>
        <p class="small dim">管理员核对信息后会通过审核。通过以后，用用户名 <b>${esc(username)}</b> 和刚才设置的密码，加上班级学号登录就行。</p>
        <a class="btn btn-ghost" href="/login.html">去登录页</a>`);
    } catch (err) {
      failed = true;
      errEl.textContent = '网络好像不太行，稍后再试';
    } finally {
      btn.disabled = false;
      btn.textContent = '提交申请';
      if (failed) resetNeTs();
    }
  });
}
