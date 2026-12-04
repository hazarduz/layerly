(function () {
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const inviteMatch = location.pathname.match(/^\/invite\/([^/]+)/);
  const inviteCode = inviteMatch ? decodeURIComponent(inviteMatch[1]) : null;
  let mode = 'login';

  const next = () => {
    const n = params.get('next');
    return n && n.startsWith('/') && !n.startsWith('//') ? n : '/';
  };

  function show(m, opts = {}) {
    mode = m;
    const text = {
      login: ['Log in', 'Welcome back! Log in to see your designs.', 'Log in'],
      setup: ['Create the admin account', 'This is the first time Layerly has run. The account you create now can invite friends and manage other accounts.', 'Create admin account'],
      invite: ['Join Layerly', opts.invitedBy ? `${opts.invitedBy} invited you. Choose a username and password.` : 'Choose a username and password.', 'Create my account'],
    }[m];
    $('#title').textContent = text[0];
    $('#subtitle').textContent = text[1];
    $('#submit').textContent = text[2];
    const creating = m !== 'login';
    $('#confirmWrap').hidden = !creating;
    $('#confirm').required = creating;
    $('#password').autocomplete = creating ? 'new-password' : 'current-password';
    $('#hint').textContent = creating ? 'Username: 3–32 letters, numbers, dots, dashes or underscores. Password: at least 8 characters.' : '';
    $('#footer').textContent = m === 'login' ? 'No account? Ask the person who runs this Layerly for an invite link.' : '';
    $('#form').hidden = false;
    $('#username').focus();
  }

  async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Something went wrong (${r.status})`);
    return data;
  }

  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#error').textContent = '';
    const username = $('#username').value.trim();
    const password = $('#password').value;
    if (mode !== 'login' && password !== $('#confirm').value) {
      $('#error').textContent = 'The passwords do not match.';
      return;
    }
    $('#submit').disabled = true;
    try {
      if (mode === 'login') await post('/api/auth/login', { username, password });
      if (mode === 'setup') await post('/api/auth/setup', { username, password });
      if (mode === 'invite') await post('/api/auth/register', { code: inviteCode, username, password });
      location.href = mode === 'login' ? next() : '/';
    } catch (err) {
      $('#error').textContent = err.message;
      $('#submit').disabled = false;
    }
  });

  (async () => {
    const state = await fetch('/api/auth/state').then((r) => r.json());
    if (state.setupNeeded) return show('setup');
    if (state.user && !inviteCode) { location.href = next(); return; }
    if (inviteCode) {
      const r = await fetch(`/api/auth/invite/${encodeURIComponent(inviteCode)}`);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        $('#title').textContent = 'Invite link not valid';
        $('#subtitle').textContent = data.error || 'This invite link is invalid, used or expired. Ask for a new one.';
        $('#footer').innerHTML = '<a href="/login">Go to log in</a>';
        return;
      }
      if (state.user) {
        $('#title').textContent = 'You are already logged in';
        $('#subtitle').textContent = `You are logged in as ${state.user.username}. Log out first to use this invite for a new account.`;
        $('#footer').innerHTML = '<button class="btn" id="lo">Log out</button>';
        $('#lo').onclick = async () => { await post('/api/auth/logout', {}); location.reload(); };
        return;
      }
      return show('invite', data);
    }
    show('login');
  })();
})();
