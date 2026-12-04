(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const date = (ts) => new Date(ts).toLocaleDateString();
  let me = null;

  async function api(url, opts = {}) {
    const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
    if (r.status === 401) { location.href = `/login?next=${encodeURIComponent(location.pathname)}`; throw new Error('Please log in'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
    return data;
  }
  const msg = (el, text, ok) => { el.textContent = text; el.className = `msg ${ok ? 'ok' : 'err'}`; };

  $('#logoutBtn').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/login'; };

  $('#pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/account/password', { method: 'POST', body: JSON.stringify({ current: $('#pwCurrent').value, next: $('#pwNew').value }) });
      msg($('#pwMsg'), 'Password changed. Other devices have been logged out.', true);
      $('#pwForm').reset();
    } catch (err) { msg($('#pwMsg'), err.message); }
  });

  // ----- admin -----
  async function loadUsers() {
    const users = await api('/api/admin/users');
    $('#userList').innerHTML = users.map((u) => `<tr data-id="${u.id}">
      <td><b>${esc(u.username)}</b>${u.id === me.id ? ' <span class="badge">you</span>' : ''}</td>
      <td><span class="badge ${u.role === 'admin' ? 'admin' : ''}">${u.role === 'admin' ? 'Admin' : 'Member'}</span></td>
      <td>${u.designs}</td><td>${date(u.createdAt)}</td>
      <td style="text-align:right;white-space:nowrap">
        ${u.id === me.id ? '' : `<button class="btn" data-a="role">${u.role === 'admin' ? 'Make member' : 'Make admin'}</button>
        <button class="btn" data-a="reset">Reset password</button>
        <button class="btn danger" data-a="delete">Delete</button>`}</td></tr>`).join('');
  }
  $('#userList').addEventListener('click', async (e) => {
    const a = e.target.dataset.a;
    if (!a) return;
    const row = e.target.closest('tr');
    const id = row.dataset.id;
    const name = row.querySelector('b').textContent;
    try {
      if (a === 'role') {
        const toAdmin = e.target.textContent.includes('admin');
        await api(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ role: toAdmin ? 'admin' : 'user' }) });
      }
      if (a === 'reset') {
        const pw = prompt(`New password for ${name} (at least 8 characters):`);
        if (!pw) return;
        await api(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ password: pw }) });
        alert(`Password for ${name} changed. Send them the new password; they are logged out everywhere.`);
      }
      if (a === 'delete') {
        if (!confirm(`Delete ${name}? Their designs, uploads and brand kit will be deleted too. This cannot be undone.`)) return;
        await api(`/api/admin/users/${id}`, { method: 'DELETE' });
      }
      loadUsers();
    } catch (err) { alert(err.message); }
  });

  $('#addForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const u = await api('/api/admin/users', { method: 'POST', body: JSON.stringify({ username: $('#addUser').value.trim(), password: $('#addPw').value, role: $('#addRole').value }) });
      msg($('#addMsg'), `Added ${u.username}. Send them the address of this site, their username and password; they can change the password under Account.`, true);
      $('#addForm').reset();
      loadUsers();
    } catch (err) { msg($('#addMsg'), err.message); }
  });

  const inviteUrl = (code) => `${location.origin}/invite/${code}`;
  async function loadInvites() {
    const list = await api('/api/admin/invites');
    $('#invList').innerHTML = list.length ? list.map((i) => `<tr data-code="${esc(i.code)}">
      <td><div class="invite-link">${esc(inviteUrl(i.code))}</div><div style="font-size:12px;color:#6b6f80;margin-top:3px">Created ${date(i.createdAt)}${i.createdBy ? ` by ${esc(i.createdBy)}` : ''}</div></td>
      <td>${i.usedBy ? `Used by <b>${esc(i.usedBy)}</b>` : `Unused · expires ${date(i.expires)}`}</td>
      <td style="text-align:right;white-space:nowrap">${i.usedBy ? '' : '<button class="btn" data-a="copy">Copy</button> <button class="btn danger" data-a="revoke">Revoke</button>'}</td></tr>`).join('')
      : '<tr><td colspan="3" style="color:#6b6f80">No invite links yet.</td></tr>';
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
  }
  $('#invCreate').onclick = async () => {
    try {
      const inv = await api('/api/admin/invites', { method: 'POST', body: JSON.stringify({ days: +$('#invDays').value }) });
      const url = inviteUrl(inv.code);
      const copied = await copy(url);
      $('#invNew').innerHTML = `<div class="invite-link">${esc(url)}</div><div class="msg ok">${copied ? 'Copied to your clipboard. ' : ''}Send this link to your friend.</div>`;
      loadInvites();
    } catch (err) { msg($('#invNew'), err.message); }
  };
  $('#invList').addEventListener('click', async (e) => {
    const a = e.target.dataset.a;
    if (!a) return;
    const code = e.target.closest('tr').dataset.code;
    if (a === 'copy') { e.target.textContent = (await copy(inviteUrl(code))) ? 'Copied!' : 'Copy failed'; return; }
    if (a === 'revoke' && confirm('Revoke this invite link?')) { await api(`/api/admin/invites/${encodeURIComponent(code)}`, { method: 'DELETE' }); loadInvites(); }
  });

  (async () => {
    const state = await api('/api/auth/state');
    me = state.user;
    if (!me) { location.href = '/login?next=/account'; return; }
    $('#hello').textContent = `Hi, ${me.username}`;
    $('#pwUser').value = me.username;
    $('#roleDesc').textContent = me.role === 'admin' ? 'You are an admin: you can invite friends and manage accounts below.' : 'Change your password here.';
    if (me.role === 'admin') {
      $('#admin').hidden = false;
      loadUsers();
      loadInvites();
    }
  })();
})();
