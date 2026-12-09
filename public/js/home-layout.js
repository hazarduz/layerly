/* Home page sections: click a title to close or open it, drag the ⋮⋮ handle (or use ↑ ↓) to
   reorder. Each person's layout is saved to their account, and cached in this browser so the
   page appears in the right order straight away. */
(() => {
  const box = document.getElementById('homeSections');
  if (!box) return;
  const CACHE = 'layerly.homeLayout';
  const sections = () => [...box.querySelectorAll(':scope > section[data-key]')];
  const keys = () => sections().map((s) => s.dataset.key);

  function apply(layout) {
    if (!layout) return;
    const byKey = Object.fromEntries(sections().map((s) => [s.dataset.key, s]));
    // Saved order first, then any sections added since.
    const order = [...(layout.order || []).filter((k) => byKey[k]), ...keys().filter((k) => !(layout.order || []).includes(k))];
    order.forEach((k) => box.appendChild(byKey[k]));
    sections().forEach((s) => setOpen(s, !(layout.collapsed || []).includes(s.dataset.key)));
  }
  function setOpen(s, open) {
    s.classList.toggle('collapsed', !open);
    s.querySelector('.sec-toggle').setAttribute('aria-expanded', String(open));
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
    if (!p.home) return;
    apply(p.home);
    try { localStorage.setItem(CACHE, JSON.stringify(p.home)); } catch { /* private mode */ }
  }).catch(() => {});

  // Neighbouring section that is showing (e.g. "Shared with you" is hidden when nothing is shared).
  const neighbour = (s, dir) => {
    let n = dir < 0 ? s.previousElementSibling : s.nextElementSibling;
    while (n && n.hidden) n = dir < 0 ? n.previousElementSibling : n.nextElementSibling;
    return n;
  };

  box.addEventListener('click', (e) => {
    const s = e.target.closest('section[data-key]');
    if (!s) return;
    if (e.target.closest('.sec-toggle')) { setOpen(s, s.classList.contains('collapsed')); save(); return; }
    const mv = e.target.closest('.sec-move');
    if (mv) {
      const dir = +mv.dataset.dir;
      const n = neighbour(s, dir);
      if (!n) return;
      box.insertBefore(s, dir < 0 ? n : n.nextElementSibling);
      mv.focus();
      save();
    }
  });

  // Drag and drop by the ⋮⋮ handle.
  let dragging = null;
  box.addEventListener('dragstart', (e) => {
    const s = e.target.closest && e.target.closest('.sec-grip') && e.target.closest('section[data-key]');
    if (!s) return;
    dragging = s;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', s.dataset.key);
    const r = s.getBoundingClientRect();
    e.dataTransfer.setDragImage(s, e.clientX - r.left, e.clientY - r.top);
    requestAnimationFrame(() => s.classList.add('dragging'));
  });
  box.addEventListener('dragover', (e) => {
    if (!dragging) return;
    e.preventDefault();
    // Goes before the first section whose middle is below the pointer, or at the end.
    const before = sections().find((s) => s !== dragging && !s.hidden && (() => { const r = s.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; })());
    const ref = before || null;
    if (ref !== dragging.nextElementSibling || (!ref && box.lastElementChild !== dragging)) box.insertBefore(dragging, ref);
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging.classList.remove('dragging');
    dragging = null;
    save();
  };
  box.addEventListener('drop', (e) => { if (dragging) e.preventDefault(); endDrag(); });
  box.addEventListener('dragend', endDrag);
})();
