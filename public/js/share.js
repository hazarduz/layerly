// Share dialog: pick who can view or edit a design. Used by the dashboard and the editor.
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ROLE_LABEL = { '': 'No access', view: 'Can view', edit: 'Can edit' };

  async function req(url, opts = {}) {
    const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
    return data;
  }

  // Human summary such as "Hazarduz and Benjawi can edit · Carol can view".
  function describe(shares) {
    if (!shares || !shares.length) return 'Only you';
    const join = (a) => (a.length <= 2 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
    const out = [];
    const edit = shares.filter((s) => s.role === 'edit').map((s) => s.username);
    const view = shares.filter((s) => s.role === 'view').map((s) => s.username);
    if (edit.length) out.push(`${join(edit)} can edit`);
    if (view.length) out.push(`${join(view)} can view`);
    return out.join(' · ');
  }

  // Opens the dialog. Resolves with the updated design summary, or null if cancelled.
  async function open(design) {
    const users = await req('/api/users');
    const current = Object.fromEntries((design.shares || []).map((s) => [s.userId, s.role]));
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'modal-back';
      back.innerHTML = `<div class="modal share-modal" role="dialog" aria-label="Share">
        <h3>Share “${esc(design.name)}”</h3>
        ${users.length ? `<div class="share-users">${users.map((u) => `<div class="share-user">
            <span class="avatar sm">${esc(u.username[0].toUpperCase())}</span><b>${esc(u.username)}</b>
            <select data-u="${esc(u.id)}" aria-label="Access for ${esc(u.username)}">
              ${['', 'view', 'edit'].map((r) => `<option value="${r}"${(current[u.id] || '') === r ? ' selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}
            </select></div>`).join('')}</div>
            <div class="share-quick">Everyone: <button class="btn ghost" data-all="view">Can view</button><button class="btn ghost" data-all="edit">Can edit</button><button class="btn ghost" data-all="">No access</button></div>
            <p class="share-summary" id="shareSummary"></p>`
          : '<p style="color:#6b6f80">There is nobody else on this Layerly yet. An admin can invite friends under Settings → People &amp; invites.</p>'}
        <p class="msg err" id="shareErr"></p>
        <div class="actions"><a class="btn ghost" href="/settings#sharing" style="margin-right:auto">All sharing settings</a><button class="btn" data-x>Cancel</button>${users.length ? '<button class="btn primary" data-ok>Save</button>' : ''}</div></div>`;
      document.body.appendChild(back);
      const selects = [...back.querySelectorAll('select[data-u]')];
      const summary = () => {
        const el = back.querySelector('#shareSummary');
        if (!el) return;
        el.textContent = describe(selects.filter((s) => s.value).map((s) => ({ username: users.find((u) => u.id === s.dataset.u).username, role: s.value })));
      };
      summary();
      back.addEventListener('change', summary);
      const close = (v) => { back.remove(); resolve(v); };
      back.addEventListener('click', async (e) => {
        if (e.target === back || e.target.matches('[data-x]')) return close(null);
        if (e.target.dataset.all !== undefined) { selects.forEach((s) => { s.value = e.target.dataset.all; }); summary(); }
        if (e.target.matches('[data-ok]')) {
          const shares = Object.fromEntries(selects.map((s) => [s.dataset.u, s.value || null]));
          e.target.disabled = true;
          try {
            close(await req(`/api/designs/${design.id}/shares`, { method: 'PUT', body: JSON.stringify({ shares }) }));
          } catch (err) {
            back.querySelector('#shareErr').textContent = err.message;
            e.target.disabled = false;
          }
        }
      });
    });
  }

  window.LayerlyShare = { open, describe, ROLE_LABEL };
})();
