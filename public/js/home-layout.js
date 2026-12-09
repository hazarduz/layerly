/* Home page sections: click a title to close or open it. "Reorder" turns the sections into
   slim cards to drag (or move with the arrows); "Done" keeps the order. Each person's layout
   is saved to their account, and cached in this browser so the page appears in the right
   order straight away. */
(() => {
  const box = document.getElementById('homeSections');
  const btn = document.getElementById('reorderBtn');
  if (!box || !btn) return;
  const CACHE = 'layerly.homeLayout';
  const sections = () => [...box.querySelectorAll(':scope > section[data-key]')];
  const visible = () => sections().filter((s) => !s.hidden);
  const keys = () => sections().map((s) => s.dataset.key);

  function setOpen(s, open) {
    s.classList.toggle('collapsed', !open);
    s.querySelector('.sec-toggle').setAttribute('aria-expanded', String(open));
  }
  function apply(layout) {
    if (!layout) return;
    const byKey = Object.fromEntries(sections().map((s) => [s.dataset.key, s]));
    const saved = (layout.order || []).filter((k) => byKey[k]);
    // Saved order first, then any sections added since.
    [...saved, ...keys().filter((k) => !saved.includes(k))].forEach((k) => box.appendChild(byKey[k]));
    sections().forEach((s) => setOpen(s, !(layout.collapsed || []).includes(s.dataset.key)));
  }
  const current = () => ({ order: keys(), collapsed: sections().filter((s) => s.classList.contains('collapsed')).map((s) => s.dataset.key) });

  let saveTimer;
  function save() {
    const layout = current();
    try { localStorage.setItem(CACHE, JSON.stringify(layout)); } catch { /* private mode */ }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      fetch('/api/prefs/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(layout) }).catch(() => {});
    }, 400);
  }

  try { apply(JSON.parse(localStorage.getItem(CACHE))); } catch { /* nothing cached */ }
  fetch('/api/prefs').then((r) => (r.ok ? r.json() : {})).then((p) => {
    if (!p.home || box.classList.contains('reordering')) return;
    apply(p.home);
    try { localStorage.setItem(CACHE, JSON.stringify(p.home)); } catch { /* private mode */ }
  }).catch(() => {});

  // ---- close / open ----
  box.addEventListener('click', (e) => {
    const t = e.target.closest('.sec-toggle');
    if (!t || box.classList.contains('reordering')) return;
    const s = t.closest('section');
    setOpen(s, s.classList.contains('collapsed'));
    save();
  });

  // ---- reorder mode ----
  function updateArrows() {
    const v = visible();
    v.forEach((s, i) => {
      s.querySelector('.sec-move[data-dir="-1"]').disabled = i === 0;
      s.querySelector('.sec-move[data-dir="1"]').disabled = i === v.length - 1;
    });
  }
  function setReordering(on) {
    box.classList.toggle('reordering', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.querySelector('span').textContent = on ? 'Done' : 'Reorder';
    document.getElementById('reorderHint').hidden = !on;
    sections().forEach((s) => { s.querySelector('.sec-head').draggable = on; });
    if (on) { updateArrows(); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } else save();
  }
  btn.addEventListener('click', () => setReordering(!box.classList.contains('reordering')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box.classList.contains('reordering')) setReordering(false); });

  box.addEventListener('click', (e) => {
    const mv = e.target.closest('.sec-move');
    if (!mv || mv.disabled) return;
    const s = mv.closest('section');
    const v = visible();
    const i = v.indexOf(s) + +mv.dataset.dir;
    if (i < 0 || i >= v.length) return;
    box.insertBefore(s, +mv.dataset.dir < 0 ? v[i] : v[i].nextElementSibling);
    updateArrows();
    if (!mv.disabled) mv.focus();
  });

  let dragging = null;
  box.addEventListener('dragstart', (e) => {
    const head = e.target.closest && e.target.closest('.sec-head');
    if (!head || !box.classList.contains('reordering')) return;
    dragging = head.closest('section');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragging.dataset.key);
    requestAnimationFrame(() => dragging && dragging.classList.add('dragging'));
  });
  box.addEventListener('dragover', (e) => {
    if (!dragging) return;
    e.preventDefault();
    // Goes before the first card whose middle is below the pointer, or at the end.
    const before = visible().find((s) => s !== dragging && e.clientY < s.getBoundingClientRect().top + s.getBoundingClientRect().height / 2) || null;
    if (before !== dragging.nextElementSibling) box.insertBefore(dragging, before);
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging.classList.remove('dragging');
    dragging = null;
    updateArrows();
  };
  box.addEventListener('drop', (e) => { if (dragging) e.preventDefault(); endDrag(); });
  box.addEventListener('dragend', endDrag);
})();
