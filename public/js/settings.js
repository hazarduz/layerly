(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const date = (ts) => new Date(ts).toLocaleDateString();
  let me = null;

  async function api(url, opts = {}) {
    const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
    if (r.status === 401) { location.href = `/login?next=${encodeURIComponent('/settings' + location.hash)}`; throw new Error('Please log in'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
    return data;
  }
  async function uploadFiles(files) {
    const fd = new FormData();
    [...files].forEach((f) => fd.append('files', f));
    const r = await fetch('/api/uploads', { method: 'POST', body: fd });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Upload failed');
    const added = await r.json();
    await window.LayerlyThumbs.forUploads(added, files);
    return added;
  }
  const msg = (el, text, ok) => { el.textContent = text; el.className = `msg ${ok ? 'ok' : 'err'}`; };
  const flash = (el, text) => { msg(el, text, true); clearTimeout(el._t); el._t = setTimeout(() => { el.textContent = ''; }, 2500); };

  $('#logoutBtn').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/login'; };

  // ---------------- tabs ----------------
  const loaded = {};
  function showTab() {
    let tab = location.hash.slice(1) || 'account';
    if (!document.querySelector(`[data-pane="${tab}"]`) || (['people', 'updates'].includes(tab) && me.role !== 'admin')) tab = 'account';
    document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== tab; });
    document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    if (!loaded[tab]) { loaded[tab] = true; ({ brand: loadBrandKit, sharing: loadSharing, people: loadPeople, updates: loadUpdates }[tab] || (() => {}))(); }
  }
  window.addEventListener('hashchange', showTab);

  // ---------------- account ----------------
  $('#pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/account/password', { method: 'POST', body: JSON.stringify({ current: $('#pwCurrent').value, next: $('#pwNew').value }) });
      msg($('#pwMsg'), 'Password changed. Other devices have been logged out.', true);
      $('#pwForm').reset();
    } catch (err) { msg($('#pwMsg'), err.message); }
  });

  // ---------------- brand kit ----------------
  let brand = null;
  let uploads = [];
  let bundled = [];
  const STYLE_LABELS = { heading: 'Heading', subheading: 'Subheading', body: 'Body text' };
  const WEIGHTS = { 400: 'Regular', 500: 'Medium', 600: 'Semi-bold', 700: 'Bold', 800: 'Extra-bold' };
  const registered = new Set();
  async function registerFont(u) {
    if (registered.has(u.id)) return;
    registered.add(u.id);
    try {
      const face = new FontFace(u.family || u.name.replace(/\.[^.]+$/, ''), `url(${u.url})`);
      document.fonts.add(await face.load());
    } catch { /* broken font file: still listed so it can be deleted */ }
  }
  const fontsOf = () => uploads.filter((u) => u.kind === 'font');
  const familyOf = (u) => u.family || u.name.replace(/\.[^.]+$/, '');

  let saveTimer = null;
  async function saveBrand(now) {
    clearTimeout(saveTimer);
    const run = async () => {
      try {
        brand = await api('/api/brand', { method: 'PUT', body: JSON.stringify({ ...brand, logos: brand.logos.map((l) => l.id) }) });
      } catch (err) { alert(err.message); }
    };
    if (now) return run();
    saveTimer = setTimeout(run, 400);
  }

  async function loadBrandKit() {
    [brand, uploads, bundled] = await Promise.all([api('/api/brand'), api('/api/uploads'), api('/api/fonts')]);
    await Promise.all(fontsOf().map(registerFont));
    renderFonts();
    renderTextStyles();
    renderColors();
    renderLogos();
  }

  function renderFonts() {
    const uploaded = fontsOf();
    const upFamilies = new Set(uploaded.map(familyOf));
    const otherBrand = brand.fonts.filter((f) => !upFamilies.has(f));
    const row = (family, extra, delId) => `<div class="font-row">
      <label class="font-check"><input type="checkbox" data-family="${esc(family)}"${brand.fonts.includes(family) ? ' checked' : ''}> Brand font</label>
      <div class="font-sample"><div style="font-family:'${esc(family)}'">${esc(family)}</div><small>${extra}</small></div>
      <div class="font-preview" style="font-family:'${esc(family)}'">The quick brown fox jumps over the lazy dog</div>
      ${delId ? `<button class="btn ghost icon danger" data-del="${delId}" title="Delete font">×</button>` : ''}</div>`;
    $('#fontList').innerHTML = (uploaded.length || otherBrand.length)
      ? uploaded.map((u) => row(familyOf(u), `Uploaded · ${esc(u.name)}`, u.id)).join('')
        + otherBrand.map((f) => row(f, 'Built-in font')).join('')
      : '<p class="empty-note">No fonts yet. Upload your website\'s fonts, or add a built-in one below.</p>';
    $('#bundledFont').innerHTML = bundled.filter((f) => !brand.fonts.includes(f.family))
      .map((f) => `<option value="${esc(f.family)}" style="font-family:'${esc(f.family)}'">${esc(f.family)}</option>`).join('');
  }
  $('#fontList').addEventListener('change', (e) => {
    const f = e.target.dataset.family;
    if (f === undefined) return;
    brand.fonts = e.target.checked ? [...brand.fonts, f] : brand.fonts.filter((x) => x !== f);
    saveBrand(true).then(() => { renderFonts(); renderTextStyles(); });
  });
  $('#fontList').addEventListener('click', async (e) => {
    const id = e.target.dataset.del;
    if (!id) return;
    const u = uploads.find((x) => x.id === id);
    if (!confirm(`Delete the font “${familyOf(u)}”? Designs that use it will fall back to another font.`)) return;
    await api(`/api/uploads/${id}`, { method: 'DELETE' });
    uploads = uploads.filter((x) => x.id !== id);
    if (!uploads.some((x) => x.kind === 'font' && familyOf(x) === familyOf(u))) brand.fonts = brand.fonts.filter((f) => f !== familyOf(u));
    await saveBrand(true);
    renderFonts(); renderTextStyles();
  });
  $('#fontUploadBtn').onclick = () => $('#fontFile').click();
  $('#fontFile').onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    try {
      const added = (await uploadFiles(files)).filter((u) => u.kind === 'font');
      uploads = [...added, ...uploads];
      await Promise.all(added.map(registerFont));
      // New uploads become brand fonts straight away; untick to remove.
      brand.fonts = [...new Set([...brand.fonts, ...added.map(familyOf)])];
      await saveBrand(true);
      renderFonts(); renderTextStyles();
      flash($('#fontMsg'), added.length < files.length ? 'Some files were skipped (not a font, or too large).' : `Added ${added.map(familyOf).join(', ')}.`);
    } catch (err) { msg($('#fontMsg'), err.message); }
  };
  $('#bundledFontAdd').onclick = async () => {
    const f = $('#bundledFont').value;
    if (!f) return;
    brand.fonts = [...brand.fonts, f];
    await saveBrand(true);
    renderFonts(); renderTextStyles();
  };

  function fontOptions(selected) {
    const groups = [
      ['Brand fonts', brand.fonts],
      ['Your uploaded fonts', fontsOf().map(familyOf).filter((f) => !brand.fonts.includes(f))],
      ['Built-in fonts', bundled.map((f) => f.family).filter((f) => !brand.fonts.includes(f))],
    ];
    let found = false;
    const html = groups.filter(([, l]) => l.length).map(([label, list]) => `<optgroup label="${label}">${[...new Set(list)].map((f) => {
      if (f === selected) found = true;
      return `<option value="${esc(f)}"${f === selected ? ' selected' : ''}>${esc(f)}</option>`;
    }).join('')}</optgroup>`).join('');
    return (found ? '' : `<option value="${esc(selected)}" selected>${esc(selected)}</option>`) + html;
  }
  function stylePreviewCss(s) {
    const px = Math.max(12, Math.min(56, s.size * 0.5));
    return `font-family:'${esc(s.fontFamily)}';font-weight:${s.fontWeight};font-style:${s.fontStyle};font-size:${px}px;color:${s.color};letter-spacing:${s.charSpacing / 1000}em;text-transform:${s.uppercase ? 'uppercase' : 'none'}`;
  }
  function renderTextStyles() {
    $('#textStyles').innerHTML = Object.entries(STYLE_LABELS).map(([k, label]) => {
      const s = brand.textStyles[k];
      return `<div class="style-row" data-k="${k}">
        <div class="style-preview" style="${stylePreviewCss(s)}">${label}</div>
        <div class="form-row style-controls">
          <div><label>Font</label><select data-p="fontFamily">${fontOptions(s.fontFamily)}</select></div>
          <div style="flex:0 0 130px"><label>Weight</label><select data-p="fontWeight">${Object.entries(WEIGHTS).map(([w, n]) => `<option value="${w}"${+w === s.fontWeight ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
          <div style="flex:0 0 90px"><label>Size (px)</label><input type="number" data-p="size" min="6" max="600" value="${s.size}"></div>
          <div style="flex:0 0 100px"><label>Spacing</label><input type="number" data-p="charSpacing" min="-200" max="1000" step="10" value="${s.charSpacing}"></div>
          <div style="flex:0 0 auto;min-width:0"><label>Colour</label><input type="color" data-p="color" value="${s.color}"></div>
          <label class="chk"><input type="checkbox" data-p="fontStyle"${s.fontStyle === 'italic' ? ' checked' : ''}> Italic</label>
          <label class="chk"><input type="checkbox" data-p="uppercase"${s.uppercase ? ' checked' : ''}> UPPERCASE</label>
        </div></div>`;
    }).join('');
  }
  $('#textStyles').addEventListener('input', (e) => {
    const p = e.target.dataset.p;
    if (!p) return;
    const row = e.target.closest('.style-row');
    const s = brand.textStyles[row.dataset.k];
    if (p === 'fontStyle') s.fontStyle = e.target.checked ? 'italic' : 'normal';
    else if (p === 'uppercase') s.uppercase = e.target.checked;
    else if (['fontWeight', 'size', 'charSpacing'].includes(p)) { if (e.target.value === '') return; s[p] = +e.target.value; }
    else s[p] = e.target.value;
    row.querySelector('.style-preview').style.cssText = stylePreviewCss(s);
    saveBrand();
  });

  function renderColors() {
    $('#brandColors').innerHTML = brand.colors.length
      ? brand.colors.map((c, i) => `<div class="swatch-item"><button class="swatch" style="background:${c}" data-i="${i}" title="Remove ${c}"></button><code>${c}</code></div>`).join('')
      : '<p class="empty-note">No brand colours yet.</p>';
  }
  $('#colorPick').oninput = (e) => { $('#colorHex').value = e.target.value; };
  $('#colorHex').oninput = (e) => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) $('#colorPick').value = e.target.value; };
  $('#colorAdd').onclick = async () => {
    const c = $('#colorHex').value.trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(c)) return alert('Enter a colour like #7c3aed');
    if (!brand.colors.includes(c)) brand.colors.push(c);
    await saveBrand(true);
    renderColors();
  };
  $('#brandColors').onclick = async (e) => {
    const i = e.target.dataset.i;
    if (i === undefined) return;
    brand.colors.splice(+i, 1);
    await saveBrand(true);
    renderColors();
  };

  function renderLogos() {
    $('#logoGrid').innerHTML = brand.logos.length
      ? brand.logos.map((l) => `<div class="logo-item"><div class="logo-img" style="background-image:url('${esc(window.LayerlyThumbs.src(l))}')"></div>
          <div class="logo-name" title="${esc(l.name)}">${esc(l.name)}</div><button class="btn ghost icon danger" data-rm="${l.id}" title="Remove from brand kit">×</button></div>`).join('')
      : '<p class="empty-note">No logos yet.</p>';
  }
  $('#logoUploadBtn').onclick = () => $('#logoFile').click();
  $('#logoFile').onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    try {
      const added = (await uploadFiles(files)).filter((u) => u.kind === 'image');
      uploads = [...added, ...uploads];
      brand.logos = [...brand.logos, ...added];
      await saveBrand(true);
      renderLogos();
      if (added.length < files.length) msg($('#logoMsg'), 'Some files were skipped (unsupported type or too large).');
    } catch (err) { msg($('#logoMsg'), err.message); }
  };
  $('#logoGrid').onclick = async (e) => {
    const id = e.target.dataset.rm;
    if (!id) return;
    brand.logos = brand.logos.filter((l) => l.id !== id);
    await saveBrand(true);
    renderLogos();
  };

  // ---------------- sharing ----------------
  let others = [];
  let mine = [];
  let shareQuery = '';
  const ROLE = { '': '—', view: 'Can view', edit: 'Can edit' };
  async function loadSharing() {
    [others, mine] = await Promise.all([api('/api/users'), api('/api/designs?scope=mine')]);
    renderMatrix();
    loadSharedWithMe();
  }
  function renderMatrix() {
    const t = $('#shareMatrix');
    if (!others.length) {
      t.innerHTML = '<tbody><tr><td class="empty-note">There is nobody else on this Layerly yet.' + (me.role === 'admin' ? ' Invite friends under <a href="#people">People &amp; invites</a>.' : ' Ask an admin to invite your friends.') + '</td></tr></tbody>';
      return;
    }
    if (!mine.length) { t.innerHTML = '<tbody><tr><td class="empty-note">You have no designs yet.</td></tr></tbody>'; return; }
    const list = mine.filter((d) => !shareQuery || d.name.toLowerCase().includes(shareQuery));
    const roleOf = (d, uid) => ((d.shares || []).find((s) => s.userId === uid) || {}).role || '';
    t.innerHTML = `<thead><tr><th>Design</th>${others.map((u) => `<th class="user-col"><span class="avatar sm">${esc(u.username[0].toUpperCase())}</span>${esc(u.username)}
        <select data-col="${esc(u.id)}" aria-label="Set ${esc(u.username)} on every design" title="Set for every design shown"><option value="">Set all…</option><option value="none">— on all</option><option value="view">Can view all</option><option value="edit">Can edit all</option></select></th>`).join('')}</tr></thead>
      <tbody>${list.length ? list.map((d) => `<tr data-id="${d.id}">
        <td class="design-cell"><a href="/editor/${d.id}" class="mini-thumb" style="${d.thumbnail ? `background-image:url(${d.thumbnail})` : ''}"></a>
          <div><b>${esc(d.name)}</b><div class="share-desc">${esc(window.LayerlyShare ? LayerlyShare.describe(d.shares) : '')}</div></div></td>
        ${others.map((u) => { const r = roleOf(d, u.id); return `<td class="role-cell ${r}"><select data-u="${esc(u.id)}" aria-label="${esc(u.username)}: ${esc(d.name)}">${Object.entries(ROLE).map(([v, n]) => `<option value="${v}"${v === r ? ' selected' : ''}>${n}</option>`).join('')}</select></td>`; }).join('')}
      </tr>`).join('') : `<tr><td colspan="${others.length + 1}" class="empty-note">No designs match.</td></tr>`}</tbody>`;
  }
  async function setShares(id, shares) {
    const updated = await api(`/api/designs/${id}/shares`, { method: 'PUT', body: JSON.stringify({ shares }) });
    mine = mine.map((d) => (d.id === id ? updated : d));
  }
  $('#shareMatrix').addEventListener('change', async (e) => {
    const sel = e.target;
    try {
      if (sel.dataset.u) {
        const id = sel.closest('tr').dataset.id;
        await setShares(id, { [sel.dataset.u]: sel.value || null });
        const d = mine.find((x) => x.id === id);
        sel.closest('td').className = `role-cell ${sel.value}`;
        sel.closest('tr').querySelector('.share-desc').textContent = LayerlyShare.describe(d.shares);
        flash($('#shareMsg'), `Saved “${d.name}”.`);
      } else if (sel.dataset.col) {
        const v = sel.value;
        if (!v) return;
        const u = others.find((x) => x.id === sel.dataset.col);
        const list = mine.filter((d) => !shareQuery || d.name.toLowerCase().includes(shareQuery));
        const label = { none: 'remove access to', view: 'let them view', edit: 'let them edit' }[v];
        if (!confirm(`${u.username}: ${label} ${list.length} design${list.length === 1 ? '' : 's'}?`)) { sel.value = ''; return; }
        for (const d of list) await setShares(d.id, { [u.id]: v === 'none' ? null : v });
        renderMatrix();
        flash($('#shareMsg'), `Updated ${list.length} design${list.length === 1 ? '' : 's'} for ${u.username}.`);
      }
    } catch (err) { msg($('#shareMsg'), err.message); }
  });
  $('#shareSearch').addEventListener('input', (e) => { shareQuery = e.target.value.trim().toLowerCase(); renderMatrix(); });

  async function loadSharedWithMe() {
    const list = await api('/api/designs?scope=shared');
    $('#sharedWithMe').innerHTML = list.length
      ? `<thead><tr><th>Design</th><th>Owner</th><th>Your access</th><th></th></tr></thead><tbody>${list.map((d) => `<tr data-id="${d.id}">
          <td class="design-cell"><a href="/editor/${d.id}" class="mini-thumb" style="${d.thumbnail ? `background-image:url(${d.thumbnail})` : ''}"></a><b>${esc(d.name)}</b></td>
          <td>${esc(d.owner.username)}</td><td><span class="badge ${d.role}">${ROLE[d.role]}</span></td>
          <td style="text-align:right;white-space:nowrap"><a class="btn" href="/editor/${d.id}">Open</a> <button class="btn" data-leave>Remove from my list</button></td></tr>`).join('')}</tbody>`
      : '<tbody><tr><td class="empty-note">Nobody has shared a design with you yet.</td></tr></tbody>';
  }
  $('#sharedWithMe').addEventListener('click', async (e) => {
    if (!e.target.matches('[data-leave]')) return;
    const tr = e.target.closest('tr');
    if (!confirm(`Remove “${tr.querySelector('b').textContent}” from your list? The owner would need to share it again.`)) return;
    await api(`/api/designs/${tr.dataset.id}/shares/me`, { method: 'DELETE' });
    loadSharedWithMe();
  });

  // ---------------- people & invites (admins) ----------------
  function loadPeople() { loadUsers(); loadInvites(); }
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
        loaded.sharing = false;
      }
      loadUsers();
    } catch (err) { alert(err.message); }
  });
  $('#addForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const u = await api('/api/admin/users', { method: 'POST', body: JSON.stringify({ username: $('#addUser').value.trim(), password: $('#addPw').value, role: $('#addRole').value }) });
      msg($('#addMsg'), `Added ${u.username}. Send them the address of this site, their username and password; they can change the password under Settings.`, true);
      $('#addForm').reset();
      loaded.sharing = false;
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

  // ---------------- updates (admins) ----------------
  async function loadUpdates() {
    api('/api/prefs').then((p) => { $('#updAuto').checked = !(p.updates && p.updates.autoCheck === false); }).catch(() => {});
    try {
      const st = await window.LayerlyUpdates.status();
      $('#updVersion').innerHTML = `You're running <b>Layerly v${esc(st.version)}</b>. Releases come from GitHub.`;
      $('#updMode').innerHTML = st.mode === 'docker'
        ? 'One-click updates are on: <b>Update Now</b> downloads the new version and restarts Layerly for you.'
        : 'One-click updates are off, so <b>Update Now</b> shows how to redeploy. To turn them on, add <code>- /var/run/docker.sock:/var/run/docker.sock</code> under <code>volumes:</code> in your stack and redeploy.';
      const last = st.last;
      if (last && last.finishedAt) {
        $('#updLast').textContent = `Last update: ${last.ok ? 'succeeded' : 'failed'} on ${new Date(last.finishedAt).toLocaleString('en-GB')}. ${last.message || ''}`;
      }
    } catch (e) { $('#updVersion').textContent = e.message; }
  }
  $('#updAuto').onchange = async (e) => {
    try {
      await window.LayerlyUpdates.setAuto(e.target.checked);
      flash($('#updMsg'), e.target.checked ? 'Layerly will check for updates automatically.' : 'Automatic update checks are off. Use Check now any time.');
    } catch (err) { msg($('#updMsg'), err.message, false); }
  };
  $('#updCheck').onclick = async () => {
    const b = $('#updCheck');
    b.disabled = true;
    try {
      const r = await window.LayerlyUpdates.check({ force: true });
      if (!r.latest) flash($('#updMsg'), `You're on the latest version (v${r.current}).`);
    } catch (e) { msg($('#updMsg'), `Couldn't check for updates: ${e.message}`, false); }
    b.disabled = false;
  };

  // ---------------- start ----------------
  (async () => {
    const state = await api('/api/auth/state');
    me = state.user;
    if (!me) { location.href = '/login?next=/settings'; return; }
    $('#hello').textContent = `Hi, ${me.username}`;
    $('#pwUser').value = me.username;
    $('#roleDesc').textContent = me.role === 'admin' ? 'You are an admin: you can invite friends and manage accounts under People & invites.' : 'Change your password here.';
    $('#peopleTab').hidden = me.role !== 'admin';
    $('#updatesTab').hidden = me.role !== 'admin';
    if (me.role === 'admin') window.LayerlyUpdates.auto();
    showTab();
  })();
})();
