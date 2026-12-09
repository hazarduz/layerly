(function () {
  const { SIZES } = window.LayerlyPresets;
  const TPL = window.LayerlyTemplates;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let designs = [];
  let shared = [];
  let query = '';

  async function api(url, opts = {}) {
    const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
    if (r.status === 401) { location.href = '/login'; throw new Error('Please log in'); }
    if (!r.ok) throw new Error(`Request failed: ${r.status}`);
    return r.json();
  }

  async function createDesign(name, w, h, template) {
    const d = await api('/api/designs', { method: 'POST', body: JSON.stringify({ name, width: w, height: h }) });
    location.href = `/editor/${d.id}${template ? `?template=${encodeURIComponent(template)}` : ''}`;
  }

  // ---- presets row ----
  const presets = $('#presets');
  presets.innerHTML = SIZES.map((s) => {
    const scale = 70 / Math.max(s.w, s.h);
    return `<button class="preset" data-id="${s.id}">
      <div class="shape"><span style="width:${Math.max(8, s.w * scale)}px;height:${Math.max(8, s.h * scale)}px"></span></div>
      ${esc(s.name)}<small>${s.w} × ${s.h} px</small></button>`;
  }).join('');
  presets.addEventListener('click', (e) => {
    const b = e.target.closest('.preset');
    if (!b) return;
    const s = SIZES.find((x) => x.id === b.dataset.id);
    createDesign(`Untitled — ${s.name}`, s.w, s.h);
  });

  // ---- custom size modal ----
  function customSize() {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal">
      <h3>Custom size</h3>
      <div class="row"><div><label>Width (px)</label><input type="number" id="cw" value="1200" min="1" max="10000"></div>
      <div><label>Height (px)</label><input type="number" id="ch" value="800" min="1" max="10000"></div></div>
      <div><label>Name</label><input type="text" id="cn" value="Untitled design" style="width:100%"></div>
      <div class="actions"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>Create design</button></div></div>`;
    document.body.appendChild(back);
    back.addEventListener('click', (e) => {
      if (e.target === back || e.target.matches('[data-x]')) back.remove();
      if (e.target.matches('[data-ok]')) {
        const w = +back.querySelector('#cw').value, h = +back.querySelector('#ch').value;
        if (w > 0 && h > 0) createDesign(back.querySelector('#cn').value, w, h);
      }
    });
  }
  $('#customSizeBtn').onclick = customSize;
  $('#createBtn').onclick = (e) => {
    e.stopPropagation();
    closeMenus();
    const m = document.createElement('div');
    m.className = 'menu';
    m.style.cssText = 'position:fixed;right:32px;top:60px;max-height:70vh;overflow:auto';
    m.innerHTML = SIZES.map((s) => `<button data-id="${s.id}">${esc(s.name)} <span style="color:#999;font-size:12px">${s.w}×${s.h}</span></button>`).join('') + '<button data-custom>Custom size…</button>';
    m.onclick = (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.custom !== undefined) return customSize();
      const s = SIZES.find((x) => x.id === b.dataset.id);
      createDesign(`Untitled — ${s.name}`, s.w, s.h);
    };
    document.body.appendChild(m);
  };
  // ---- user menu ----
  api('/api/auth/state').then(({ user }) => {
    if (!user) return;
    // Admins are told about new versions when they open Layerly.
    if (user.role === 'admin' && window.LayerlyUpdates) window.LayerlyUpdates.check({ silent: true }).catch(() => {});
    const btn = $('#userBtn');
    btn.textContent = user.username[0].toUpperCase();
    btn.title = user.username;
    btn.onclick = (e) => {
      e.stopPropagation();
      closeMenus();
      const m = document.createElement('div');
      m.className = 'menu';
      m.style.cssText = 'position:fixed;right:32px;top:60px';
      m.innerHTML = `<div style="padding:8px 10px;font-size:13px;color:#6b6f80">Signed in as <b style="color:#1b1d26">${esc(user.username)}</b></div>
        <button data-a="settings">Settings</button><button data-a="brand">Brand kit</button><button data-a="sharing">Sharing</button>${user.role === 'admin' ? '<button data-a="people">Invite friends</button>' : ''}<button data-a="logout">Log out</button>`;
      m.onclick = async (ev) => {
        const a = ev.target.dataset.a;
        if (a === 'settings') location.href = '/settings';
        if (['brand', 'sharing', 'people'].includes(a)) location.href = `/settings#${a}`;
        if (a === 'logout') { await api('/api/auth/logout', { method: 'POST' }); location.href = '/login'; }
      };
      document.body.appendChild(m);
    };
  });

  function closeMenus() { document.querySelectorAll('.menu').forEach((m) => m.remove()); }
  document.addEventListener('click', closeMenus);

  // ---- templates ----
  const tplThumbs = {};
  async function renderTemplateThumb(tpl) {
    if (tplThumbs[tpl.id]) return tplThumbs[tpl.id];
    await Promise.all(TPL.fontsUsed(tpl).map((f) => document.fonts.load(f).catch(() => {})));
    const [W, H] = tpl.size;
    const el = document.createElement('canvas');
    const c = new fabric.StaticCanvas(el, { width: W, height: H, enableRetinaScaling: false });
    await new Promise((res) => c.loadFromJSON(TPL.build(tpl, W, H), res));
    c.renderAll();
    const url = c.toDataURL({ format: 'jpeg', quality: 0.8, multiplier: 360 / Math.max(W, H) });
    c.dispose();
    tplThumbs[tpl.id] = url;
    return url;
  }
  function renderTemplates() {
    const list = TPL.list.filter((t) => !query || `${t.name} ${t.category}`.toLowerCase().includes(query));
    const box = $('#templates');
    box.innerHTML = list.length ? list.map((t) => `<div class="card tpl-card" data-id="${t.id}">
      <div class="thumb" data-thumb="${t.id}"></div>
      <div class="meta"><div><div class="title">${esc(t.name)}</div><div class="sub">${esc(t.category)} · ${t.size[0]}×${t.size[1]}</div></div></div></div>`).join('')
      : '<div class="empty">No templates match your search.</div>';
    list.forEach(async (t) => {
      const url = await renderTemplateThumb(t);
      const el = box.querySelector(`[data-thumb="${t.id}"]`);
      if (el) el.style.backgroundImage = `url(${url})`;
    });
  }
  $('#templates').addEventListener('click', (e) => {
    const c = e.target.closest('.tpl-card');
    if (!c) return;
    const t = TPL.list.find((x) => x.id === c.dataset.id);
    createDesign(t.name, t.size[0], t.size[1], t.id);
  });

  // ---- designs ----
  function timeAgo(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return new Date(ts).toLocaleDateString();
  }
  const ROLE = { view: 'Can view', edit: 'Can edit' };
  function card(d) {
    const own = d.role === 'owner';
    const n = own ? (d.shares || []).length : 0;
    return `<div class="card" data-id="${d.id}">
      <a class="thumb" href="/editor/${d.id}" style="${d.thumbnail ? `background-image:url(${d.thumbnail})` : ''}"></a>
      ${n ? `<span class="share-pill" title="${esc(LayerlyShare.describe(d.shares))}">Shared · ${n}</span>` : ''}
      <div class="meta"><div><div class="title">${esc(d.name)}</div>
      ${own ? `<div class="sub">${d.width}×${d.height} · ${d.pageCount} page${d.pageCount === 1 ? '' : 's'} · ${timeAgo(d.updatedAt)}</div>`
    : `<div class="owner-line" title="Shared by ${esc(d.owner.username)}"><span class="avatar sm">${esc(d.owner.username[0].toUpperCase())}</span><span class="nm">${esc(d.owner.username)}</span><span class="badge ${d.role}">${ROLE[d.role]}</span></div>`}</div>
      <button class="btn ghost icon" data-more title="More">⋯</button></div></div>`;
  }
  function renderDesigns() {
    const match = (d) => !query || d.name.toLowerCase().includes(query);
    const list = designs.filter(match);
    const box = $('#designs');
    box.innerHTML = list.length ? list.map(card).join('')
      : `<div class="empty">${designs.length ? 'No designs match your search.' : 'You have no designs yet — pick a size or template above to get started.'}</div>`;
    const sh = shared.filter(match);
    $('#sharedSection').hidden = !sh.length;
    $('#shared').innerHTML = sh.map(card).join('');
  }
  async function onMore(e) {
    const more = e.target.closest('[data-more]');
    if (!more) return;
    e.stopPropagation();
    closeMenus();
    const id = more.closest('.card').dataset.id;
    const d = [...designs, ...shared].find((x) => x.id === id);
    const own = d.role === 'owner';
    const m = document.createElement('div');
    m.className = 'menu';
    const r = more.getBoundingClientRect();
    m.style.cssText = `position:fixed;left:${Math.min(r.left, innerWidth - 210)}px;top:${r.bottom + 4}px`;
    m.innerHTML = '<button data-a="open">Open</button>'
      + (own ? '<button data-a="share">Share…</button>' : '')
      + (own || d.role === 'edit' ? '<button data-a="rename">Rename</button>' : '')
      + '<button data-a="dup">Make a copy</button>'
      + (own ? '<button data-a="del" style="color:#e11d48">Delete</button>' : '<button data-a="leave">Remove from my list</button>');
    document.body.appendChild(m);
    if (m.getBoundingClientRect().bottom > innerHeight - 8) m.style.top = `${Math.max(8, r.top - m.offsetHeight - 4)}px`;
    m.onclick = async (ev) => {
      const a = ev.target.dataset.a;
      try {
        if (a === 'open') location.href = `/editor/${id}`;
        if (a === 'share') { if (await LayerlyShare.open(d)) load(); }
        if (a === 'rename') {
          const name = prompt('Rename design', d.name);
          if (name) { await api(`/api/designs/${id}`, { method: 'PUT', body: JSON.stringify({ name }) }); load(); }
        }
        if (a === 'dup') { await api(`/api/designs/${id}/duplicate`, { method: 'POST' }); load(); }
        if (a === 'del' && confirm(`Delete “${d.name}”?${(d.shares || []).length ? ' The people it is shared with will lose it too.' : ''} This cannot be undone.`)) {
          await api(`/api/designs/${id}`, { method: 'DELETE' }); load();
        }
        if (a === 'leave' && confirm(`Remove “${d.name}” from your list? ${d.owner.username} would need to share it again.`)) {
          await api(`/api/designs/${id}/shares/me`, { method: 'DELETE' }); load();
        }
      } catch (err) { alert(err.message); }
    };
  }
  $('#designs').addEventListener('click', onMore);
  $('#shared').addEventListener('click', onMore);

  $('#search').addEventListener('input', (e) => {
    query = e.target.value.trim().toLowerCase();
    // Closed sections open while searching, so no results are hidden.
    $('#homeSections').classList.toggle('searching', !!query);
    renderDesigns();
    renderTemplates();
  });

  async function load() {
    [designs, shared] = await Promise.all([api('/api/designs?scope=mine'), api('/api/designs?scope=shared')]);
    renderDesigns();
  }
  load();
  renderTemplates();
})();
