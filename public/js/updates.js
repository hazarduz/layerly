/* In-app updates (admins): "A new Layerly is here" window with the notes for every
   release since yours, Update Later and Update Now. Used by the home page and Settings. */
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function api(url, opts = {}) {
    const res = await fetch(url, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opts });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }
  const date = (s) => (s ? new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

  // Release notes are short Markdown lists: bullets, **bold**, _italic_, `code` and links.
  function renderNotes(md) {
    const inline = (t) => esc(t)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    let html = '', list = false;
    for (const raw of String(md || '').split('\n')) {
      const line = raw.trim();
      const item = line.match(/^[-*]\s+(.*)/);
      if (item) { if (!list) { html += '<ul>'; list = true; } html += `<li>${inline(item[1])}</li>`; continue; }
      if (list) { html += '</ul>'; list = false; }
      if (!line) continue;
      const h = line.match(/^#{1,6}\s+(.*)/);
      html += h ? `<p><b>${inline(h[1])}</b></p>` : `<p>${inline(line)}</p>`;
    }
    return list ? `${html}</ul>` : html;
  }

  const ROCKET = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></svg>';
  const DOWNLOAD = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M4 20h16"/></svg>';

  let back = null;
  const close = () => { if (back) back.remove(); back = null; };
  const box = () => back && back.querySelector('.upd-progress');
  const setButtons = (on) => back && back.querySelectorAll('.upd-foot button').forEach((b) => { b.disabled = !on; });
  const fail = (msg) => { const b = box(); if (b) b.innerHTML = `<div class="upd-error">${esc(msg)}</div>`; setButtons(true); };

  function show(r) {
    close();
    back = document.createElement('div');
    back.className = 'modal-back upd-back';
    back.innerHTML = `<div class="upd" role="dialog" aria-modal="true" aria-labelledby="updTitle">
      <div class="upd-hero">${ROCKET}<h2 id="updTitle">A new Layerly is here</h2>
        <div class="upd-sub">v${esc(r.current)} → v${esc(r.latest.version)} · ${r.changes.length} release${r.changes.length === 1 ? '' : 's'} since yours</div></div>
      <div class="upd-body"><div class="upd-h">What's changed since v${esc(r.current)}</div>
        ${r.changes.map((c) => `<div class="upd-rel"><div class="upd-meta"><span class="upd-tag">v${esc(c.version)}</span><span>${esc(date(c.publishedAt))}</span></div>
          <div class="upd-notes">${renderNotes(c.notes) || '<p><i>No notes for this release.</i></p>'}</div></div>`).join('')}
        <div class="upd-progress"></div></div>
      <div class="upd-foot"><button class="btn upd-later">Update Later</button>
        <button class="btn primary upd-now">${DOWNLOAD} Update Now</button></div></div>`;
    document.body.appendChild(back);
    back.addEventListener('click', (e) => { if (e.target === back && !back.querySelector('.upd-now[disabled]')) later(); });
    back.querySelector('.upd-later').onclick = later;
    back.querySelector('.upd-now').onclick = () => apply(r.latest.version, r.mode);
  }

  // "Update Later" just closes the window: Layerly asks again the next time the page loads.
  const later = () => close();

  // Reloads the page once the server reports the new version (i.e. it has been redeployed).
  function waitForVersion(version, minutes) {
    const started = Date.now();
    const poll = async () => {
      if (!box()) return; // window closed
      try {
        const st = await api('/api/update/status');
        if (st.version === version) { location.reload(); return; }
      } catch { /* restarting */ }
      if (Date.now() - started < minutes * 60000) setTimeout(poll, 3000);
    };
    setTimeout(poll, 3000);
  }

  function redeploySteps(version) {
    box().innerHTML = `<div class="upd-steps">
      <b>Update to v${esc(version)} in Portainer</b>
      <ol><li>Open <b>Stacks</b> and click your Layerly stack.</li>
        <li>Click <b>Editor</b>, then <b>Update the stack</b>.</li>
        <li>Turn on <b>Re-pull image and redeploy</b> and confirm.</li></ol>
      <p>Using the command line instead? In the folder with docker-compose.yml run <code>docker compose pull &amp;&amp; docker compose up -d</code></p>
      <p><b>Want one-click updates?</b> Add <code>- /var/run/docker.sock:/var/run/docker.sock</code> under <code>volumes:</code> in your stack, then “Update Now” installs updates for you.</p>
      <p><span class="upd-spin"></span> Leave this open: Layerly reloads by itself once the new version is running. Your designs, uploads and accounts are kept.</p></div>`;
    back.querySelector('.upd-now').remove();
    waitForVersion(version, 30);
  }

  // Watches a one-click update: reloads when the new version answers, or shows why it failed.
  function watchDockerUpdate(version) {
    const started = Date.now();
    const poll = async () => {
      if (!box()) return;
      try {
        const st = await api('/api/update/status');
        if (st.version === version) { location.reload(); return; }
        const last = st.last;
        const fresh = last && last.finishedAt && Date.parse(last.finishedAt) > started;
        if (fresh && last.ok === false) { fail(last.message); return; }
        if (fresh && last.ok === true && !st.running) { fail(`The update finished but Layerly is still on v${st.version}. ${last.message}`); return; }
      } catch { /* restarting */ }
      if (Date.now() - started < 15 * 60000) setTimeout(poll, 3000);
      else fail('The update is taking longer than expected. Check the Layerly container in Portainer.');
    };
    setTimeout(poll, 4000);
  }

  async function apply(version, mode) {
    if (mode !== 'docker') { redeploySteps(version); return; }
    box().innerHTML = '<div class="upd-bar"><div></div></div><div class="upd-msg">Downloading and restarting…</div>';
    setButtons(false);
    try {
      const r = await api('/api/update/apply', { method: 'POST', body: JSON.stringify({ version }) });
      box().querySelector('.upd-msg').textContent = r.message;
      watchDockerUpdate(version);
    } catch (e) { fail(e.message); }
  }

  /** Asks the server (which asks GitHub) and shows the window if there's a newer version. */
  async function check({ force = false } = {}) {
    const r = await api(`/api/update/check${force ? '?force=1' : ''}`);
    if (r.latest && !back) show(r);
    return r;
  }

  // Automatic checks for admins (on unless switched off in Settings → Updates): when the page
  // loads, and every 30 minutes while it stays open.
  async function auto() {
    const prefs = await api('/api/prefs').catch(() => ({}));
    if (prefs.updates && prefs.updates.autoCheck === false) return;
    const run = () => { if (!document.hidden) check().catch(() => {}); };
    run();
    setInterval(run, 30 * 60000);
  }

  window.LayerlyUpdates = {
    check,
    auto,
    status: () => api('/api/update/status'),
    setAuto: (on) => api('/api/prefs/updates', { method: 'PUT', body: JSON.stringify({ autoCheck: on }) }),
  };
})();
