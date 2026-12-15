/* Layerly editor — built on Fabric.js 5 */
(function () {
  'use strict';
  const P = window.LayerlyPresets;
  const TPL = window.LayerlyTemplates;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const round = (n, d = 0) => { const f = 10 ** d; return Math.round(n * f) / f; };

  // Properties (beyond Fabric's defaults) that we persist with each object.
  const EXTRA = ['id', 'name', 'locked', 'customType', 'lockMovementX', 'lockMovementY', 'lockScalingX', 'lockScalingY',
    'lockRotation', 'hasControls', 'selectable', 'evented', 'origW', 'origH', 'cropL', 'cropR', 'cropT', 'cropB', 'mask',
    'maskRadius', 'effect', 'effectFill', 'gradColors', 'gradAngle', 'filterVals', 'chartType', 'chartData', 'chartColors',
    'qrText', 'qrColor', 'cornerR'];

  fabric.Object.prototype.set({
    transparentCorners: false, cornerColor: '#ffffff', cornerStrokeColor: '#7c3aed', borderColor: '#7c3aed',
    cornerSize: 11, cornerStyle: 'circle', padding: 0, borderScaleFactor: 1.6,
  });
  fabric.Textbox.prototype.set({ cursorColor: '#7c3aed', selectionColor: 'rgba(124,58,237,.25)', editingBorderColor: '#7c3aed' });
  // Canvas2D filter backend: slower than WebGL but no texture-size limits and works everywhere.
  fabric.filterBackend = new fabric.Canvas2dFilterBackend();

  // ------------------------------------------------------------------ state
  const designId = decodeURIComponent(location.pathname.split('/').pop());
  const params = new URLSearchParams(location.search);
  let design = null;
  let W = 1080, H = 1080, zoom = 1;
  let pages = [];
  let pageThumbs = [];
  let current = 0;
  let loading = false;
  let history = [];
  let bundledFonts = [];
  let uploadedFonts = [];
  let brand = { colors: [], fonts: [] };
  let uploads = [];
  let activeTab = 'templates';
  let guides = [];
  let pasteOffset = 0;
  let saving = false;
  let dirty = false;
  let role = 'owner';          // owner | edit | view
  let readOnly = false;
  let conflictOpen = false;

  const canvas = new fabric.Canvas('c', {
    preserveObjectStacking: true, backgroundColor: '#ffffff', stopContextMenu: true, fireRightClick: true,
    selectionColor: 'rgba(124,58,237,.08)', selectionBorderColor: '#7c3aed', selectionLineWidth: 1,
  });

  const blankPage = () => ({ version: fabric.version, objects: [], background: '#ffffff' });

  // ------------------------------------------------------------------ api
  // Libraries only needed for some downloads load the first time they're used.
  const ASSET_V = new URL(document.currentScript.src).searchParams.get('v');
  const scriptLoads = {};
  function loadScript(src) {
    if (!scriptLoads[src]) {
      scriptLoads[src] = new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = ASSET_V ? `${src}?v=${ASSET_V}` : src;
        el.onload = resolve;
        el.onerror = () => { delete scriptLoads[src]; reject(new Error('could not load a part of Layerly, check your connection')); };
        document.head.appendChild(el);
      });
    }
    return scriptLoads[src];
  }
  const T = window.LayerlyThumbs;

  async function api(url, opts = {}) {
    const r = await fetch(url, { headers: opts.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }, ...opts });
    if (r.status === 401) {
      if (!design) { location.href = `/login?next=${encodeURIComponent(location.pathname)}`; }
      else if (Date.now() - (api.lastWarn || 0) > 30000) {
        api.lastWarn = Date.now();
        toast('You have been logged out. Log in again in another tab — your changes here will then save.', 6000);
      }
      throw new Error('Please log in');
    }
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      const err = new Error(data.error || `Request failed (${r.status})`);
      err.status = r.status;
      err.data = data;
      throw err;
    }
    return r.json();
  }
  function toast(msg, ms = 2200) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }
  function modal(html, onClick) {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal">${html}</div>`;
    document.body.appendChild(back);
    const close = () => back.remove();
    back.addEventListener('click', (e) => { if (e.target === back) close(); else onClick && onClick(e, close, back); });
    return { back, close };
  }
  function choose(title, text, options) {
    return new Promise((resolve) => {
      const btns = options.map((o, i) => `<button class="btn ${o.primary ? 'primary' : ''}" data-i="${i}">${esc(o.label)}</button>`).join('');
      modal(`<h3>${esc(title)}</h3><p class="hint" style="color:#6b6f80">${esc(text)}</p><div class="actions">${btns}</div>`, (e, close) => {
        const b = e.target.closest('[data-i]');
        if (b) { close(); resolve(options[+b.dataset.i].value); }
      });
    });
  }

  // ------------------------------------------------------------------ fonts
  const loadedFontKeys = new Set();
  async function ensureFont(family, weight = 400, style = 'normal') {
    if (!family) return;
    const key = `${style} ${weight} ${family}`;
    if (loadedFontKeys.has(key)) return;
    try { await document.fonts.load(`${style} ${weight} 40px "${family}"`); } catch { /* ignore */ }
    loadedFontKeys.add(key);
    fabric.util.clearFabricFontCache(family);
  }
  function collectFonts(objs, out = []) {
    for (const o of objs || []) {
      if (o.fontFamily) {
        out.push([o.fontFamily, o.fontWeight || 400, o.fontStyle || 'normal']);
        for (const line of Object.values(o.styles || {})) {
          for (const st of Object.values(line)) if (st.fontFamily || st.fontWeight) out.push([st.fontFamily || o.fontFamily, st.fontWeight || o.fontWeight || 400, st.fontStyle || 'normal']);
        }
      }
      if (o.objects) collectFonts(o.objects, out);
    }
    return out;
  }
  const ensureFontsFor = (json) => Promise.all(collectFonts((json && json.objects) || []).map((f) => ensureFont(...f)));
  const fontNameFromFile = (n) => String(n || '').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9 _-]/g, ' ').trim() || 'Custom Font';
  const familyOf = (u) => u.family || fontNameFromFile(u.name);
  // Works for your own font uploads and for the owner's fonts of a design shared with you ({ family, url }).
  async function registerUploadedFont(u) {
    const family = familyOf(u);
    if (uploadedFonts.includes(family)) return family;
    try {
      const ff = new FontFace(family, `url(${u.url})`);
      await ff.load();
      document.fonts.add(ff);
      uploadedFonts.push(family);
    } catch (e) { console.warn('Font failed to load', family, e); }
    return family;
  }
  function fontOptions(selected) {
    const opt = (f) => `<option value="${esc(f)}" style="font-family:'${esc(f)}'" ${f === selected ? 'selected' : ''}>${esc(f)}</option>`;
    const cats = {};
    bundledFonts.forEach((f) => { (cats[f.category] = cats[f.category] || []).push(f.family); });
    let html = '';
    if (brand.fonts.length) html += `<optgroup label="Brand fonts">${brand.fonts.map(opt).join('')}</optgroup>`;
    if (uploadedFonts.length) html += `<optgroup label="Uploaded fonts">${uploadedFonts.map(opt).join('')}</optgroup>`;
    for (const [c, list] of Object.entries(cats)) html += `<optgroup label="${esc(c)}">${list.map(opt).join('')}</optgroup>`;
    html += `<optgroup label="System">${['Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS'].map(opt).join('')}</optgroup>`;
    const all = [...brand.fonts, ...uploadedFonts, ...bundledFonts.map((f) => f.family), 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS'];
    if (selected && !all.includes(selected)) html = opt(selected) + html;
    return html;
  }

  // ------------------------------------------------------------------ colors
  function toHex(c) {
    if (!c) return '#000000';
    if (typeof c === 'object' && c.colorStops) c = c.colorStops[0].color;
    try { return `#${new fabric.Color(c).toHex()}`.toLowerCase(); } catch { return '#000000'; }
  }
  function docColors() {
    const set = new Set();
    const walk = (objs) => objs.forEach((o) => {
      [o.fill, o.stroke].forEach((c) => { if (typeof c === 'string' && c && c !== 'transparent') set.add(toHex(c)); });
      if (o.getObjects) walk(o.getObjects());
    });
    walk(canvas.getObjects());
    if (typeof canvas.backgroundColor === 'string') set.add(toHex(canvas.backgroundColor));
    return [...set].slice(0, 14);
  }
  function linearGradient(c1, c2, angleDeg) {
    const a = (angleDeg * Math.PI) / 180;
    return new fabric.Gradient({
      type: 'linear', gradientUnits: 'percentage',
      coords: { x1: 0.5 - Math.sin(a) / 2, y1: 0.5 + Math.cos(a) / 2, x2: 0.5 + Math.sin(a) / 2, y2: 0.5 - Math.cos(a) / 2 },
      colorStops: [{ offset: 0, color: c1 }, { offset: 1, color: c2 }],
    });
  }
  function bgGradient(c1, c2, angle) {
    const g = TPL.linear(c1, c2, angle, W, H);
    return new fabric.Gradient(g);
  }

  // ------------------------------------------------------------------ zoom / sizing
  function applyZoom(z) {
    zoom = clamp(z, 0.03, 5);
    canvas.setDimensions({ width: Math.round(W * zoom), height: Math.round(H * zoom) });
    canvas.setZoom(zoom);
    $('#zoomRange').value = Math.round(zoom * 100);
    $('#zoomLabel').textContent = `${Math.round(zoom * 100)}%`;
    canvas.calcOffset();
    canvas.renderAll();
    if (typeof layoutCrop === 'function') layoutCrop();
  }
  function fitZoom() {
    const st = $('#stage');
    applyZoom(Math.min((st.clientWidth - 80) / W, (st.clientHeight - 80) / H));
  }
  $('#zoomRange').addEventListener('input', (e) => applyZoom(e.target.value / 100));
  $('#zoomIn').onclick = () => applyZoom(zoom * 1.2);
  $('#zoomOut').onclick = () => applyZoom(zoom / 1.2);
  $('#zoomFit').onclick = fitZoom;
  $('#stage').addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    applyZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  window.addEventListener('resize', debounce(() => canvas.calcOffset(), 100));

  // ------------------------------------------------------------------ page load / save
  function fixStyles(objs) {
    objs.forEach((o) => {
      if (o.text !== undefined && !o.styles) o.styles = {};
      if (o.getObjects) fixStyles(o.getObjects());
    });
  }
  function loadJSON(c, json) {
    return new Promise((res) => c.loadFromJSON(json, () => { fixStyles(c.getObjects()); c.renderAll(); res(); }));
  }
  async function loadPage(i) {
    loading = true;
    const json = pages[i] || blankPage();
    await ensureFontsFor(json);
    await loadJSON(canvas, json);
    if (!canvas.backgroundColor && !canvas.backgroundImage) canvas.backgroundColor = '#ffffff';
    canvas.getObjects().forEach((o) => { if (!o.id) o.id = uid(); if (readOnly) { o.selectable = false; o.evented = false; } });
    loading = false;
    const h = hist();
    if (!h.stack.length) { h.stack.push(snapshot()); h.i = 0; }
    updateUndoButtons();
  }
  function pageJSON(i) {
    return i === current ? canvas.toJSON(EXTRA) : (pages[i] || blankPage());
  }
  function saveCurrentPage() { pages[current] = canvas.toJSON(EXTRA); }

  async function withStaticCanvas(json, fn) {
    await ensureFontsFor(json);
    const el = document.createElement('canvas');
    const sc = new fabric.StaticCanvas(el, { width: W, height: H, enableRetinaScaling: false });
    await loadJSON(sc, json);
    try { return await fn(sc); } finally { sc.dispose(); }
  }
  const renderPage = (json, { multiplier = 1, format = 'png', quality = 0.92, transparent = false } = {}) =>
    withStaticCanvas(json, (sc) => {
      if (transparent) { sc.backgroundColor = null; sc.renderAll(); }
      if (format === 'jpeg' && !sc.backgroundColor) { sc.backgroundColor = '#ffffff'; sc.renderAll(); }
      return sc.toDataURL({ format, quality, multiplier });
    });
  const thumbMultiplier = (max) => max / Math.max(W, H);

  function updateCurrentThumb() {
    pageThumbs[current] = canvas.toDataURL({ format: 'jpeg', quality: 0.7, multiplier: 160 / (Math.max(W, H) * zoom) });
    const el = $(`.page-thumb[data-i="${current}"]`);
    if (el) el.style.backgroundImage = `url(${pageThumbs[current]})`;
  }
  const updateThumbSoon = debounce(updateCurrentThumb, 500);

  function setStatus(s) { $('#saveStatus').textContent = s; }
  function markDirty() {
    if (readOnly) return;
    dirty = true;
    setStatus('Unsaved changes');
    saveSoon();
    updateThumbSoon();
  }
  async function save(opts = {}) {
    if (readOnly || conflictOpen) return;
    if (saving) { saveSoon(); return; }
    saving = true;
    dirty = false;
    setStatus('Saving…');
    try {
      saveCurrentPage();
      const thumbnail = await renderPage(pages[0] || blankPage(), { format: 'jpeg', quality: 0.75, multiplier: thumbMultiplier(480) });
      // baseUpdatedAt lets the server notice when someone else saved this design since we loaded it.
      const res = await api(`/api/designs/${designId}`, {
        method: 'PUT', body: JSON.stringify({ name: design.name, width: W, height: H, pages, thumbnail, baseUpdatedAt: design.updatedAt, force: !!opts.force }),
      });
      if (res.updatedAt) design.updatedAt = res.updatedAt;
      setStatus(dirty ? 'Unsaved changes' : 'All changes saved');
    } catch (e) {
      dirty = true;
      if (e.status === 409) { saving = false; return onConflict(e.data); }
      if (e.status === 403 || e.status === 404) {
        setStatus('Cannot save');
        saving = false;
        return toast(e.status === 404 ? 'This design was deleted or is no longer shared with you.' : 'You can no longer edit this design. Make a copy to keep your changes.', 6000);
      }
      setStatus('Save failed — retrying');
      console.error(e);
      setTimeout(saveSoon, 3000);
    } finally { saving = false; }
  }
  // Someone else saved this design while we had it open.
  async function onConflict(info) {
    if (conflictOpen) return;
    conflictOpen = true;
    setStatus('Not saved');
    const who = (info && info.updatedBy) || 'Someone';
    const choice = await choose(`${who} changed this design`,
      `${who} saved this design after you opened it. Saving now would replace their changes with yours.`, [
        { label: 'Load their version', value: 'reload' },
        { label: 'Save mine as a copy', value: 'copy' },
        { label: 'Replace with mine', value: 'force', primary: true },
      ]);
    conflictOpen = false;
    if (choice === 'reload') { dirty = false; location.reload(); return; }
    if (choice === 'copy') {
      try {
        saveCurrentPage();
        const copy = await api(`/api/designs/${designId}/duplicate`, { method: 'POST' });
        const thumbnail = await renderPage(pages[0] || blankPage(), { format: 'jpeg', quality: 0.75, multiplier: thumbMultiplier(480) });
        await api(`/api/designs/${copy.id}`, { method: 'PUT', body: JSON.stringify({ name: `${design.name} (my version)`, width: W, height: H, pages, thumbnail }) });
        dirty = false;
        location.href = `/editor/${copy.id}`;
      } catch (err) { toast(err.message); }
      return;
    }
    save({ force: true });
  }
  const saveSoon = debounce(save, 1200);
  window.addEventListener('beforeunload', (e) => { if (dirty || saving) { e.preventDefault(); e.returnValue = ''; } });

  // ------------------------------------------------------------------ history (per page)
  function hist() { return history[current] || (history[current] = { stack: [], i: -1 }); }
  function snapshot() { return JSON.stringify(canvas.toJSON(EXTRA)); }
  function pushHistory() {
    if (loading || readOnly) return;
    const h = hist();
    const s = snapshot();
    if (h.stack[h.i] === s) return;
    h.stack = h.stack.slice(0, h.i + 1);
    h.stack.push(s);
    if (h.stack.length > 100) h.stack.shift();
    h.i = h.stack.length - 1;
    updateUndoButtons();
  }
  const commit = debounce(() => {
    if (loading) return;
    pushHistory();
    markDirty();
    if (activeTab === 'layers') renderDrawer();
  }, 200);
  function updateUndoButtons() {
    const h = hist();
    $('#undoBtn').disabled = h.i <= 0;
    $('#redoBtn').disabled = h.i >= h.stack.length - 1;
  }
  async function restore(s) {
    loading = true;
    const json = JSON.parse(s);
    await ensureFontsFor(json);
    await loadJSON(canvas, json);
    loading = false;
    renderProps();
    if (activeTab === 'layers') renderDrawer();
    updateUndoButtons();
    markDirty();
  }
  function undo() { const h = hist(); if (h.i > 0) { h.i--; restore(h.stack[h.i]); } }
  function redo() { const h = hist(); if (h.i < h.stack.length - 1) { h.i++; restore(h.stack[h.i]); } }
  $('#undoBtn').onclick = undo;
  $('#redoBtn').onclick = redo;

  // ------------------------------------------------------------------ canvas events
  canvas.on('object:added', (e) => { if (!e.target.id) e.target.id = uid(); if (!loading) commit(); });
  canvas.on('object:removed', () => { if (!loading) commit(); });
  canvas.on('object:modified', () => { commit(); updatePosFields(); });
  canvas.on('text:changed', () => commit());
  canvas.on('mouse:dblclick', (e) => { if (e.target && e.target.type === 'image') startCrop(e.target); });
  canvas.on('selection:created', () => { renderProps(); highlightLayers(); });
  canvas.on('selection:updated', () => { renderProps(); highlightLayers(); });
  canvas.on('selection:cleared', () => { renderProps(); highlightLayers(); });
  canvas.on('object:scaling', updatePosFields);
  canvas.on('object:rotating', (e) => {
    if (e.e && e.e.shiftKey) e.target.angle = Math.round(e.target.angle / 15) * 15;
    updatePosFields();
  });
  canvas.on('path:created', (e) => { e.path.set({ customType: 'drawing', id: uid(), name: 'Drawing' }); commit(); });

  // Smart guides & snapping to page and other objects
  canvas.on('object:moving', (e) => {
    const obj = e.target;
    guides = [];
    if (e.e && e.e.altKey) return;
    const th = 7 / zoom;
    const br = obj.getBoundingRect(true, true);
    const xs = [br.left, br.left + br.width / 2, br.left + br.width];
    const ys = [br.top, br.top + br.height / 2, br.top + br.height];
    const tx = [0, W / 2, W];
    const ty = [0, H / 2, H];
    const members = obj.type === 'activeSelection' ? obj.getObjects() : [];
    canvas.getObjects().forEach((o) => {
      if (o === obj || !o.visible || members.includes(o)) return;
      const b = o.getBoundingRect(true, true);
      tx.push(b.left, b.left + b.width / 2, b.left + b.width);
      ty.push(b.top, b.top + b.height / 2, b.top + b.height);
    });
    const best = (vals, targets) => {
      let r = null;
      for (const v of vals) for (const t of targets) {
        const d = t - v;
        if (Math.abs(d) < th && (!r || Math.abs(d) < Math.abs(r.d))) r = { d, t };
      }
      return r;
    };
    const bx = best(xs, tx), by = best(ys, ty);
    if (bx) { obj.left += bx.d; guides.push({ x: bx.t }); }
    if (by) { obj.top += by.d; guides.push({ y: by.t }); }
    obj.setCoords();
    updatePosFields();
  });
  canvas.on('mouse:down', () => {
    const a = document.activeElement;
    if (a && a !== document.body && (props.contains(a) || drawer.contains(a))) a.blur();
  });
  canvas.on('mouse:up', () => { if (guides.length) { guides = []; canvas.requestRenderAll(); } });
  canvas.on('after:render', (opt) => {
    if (!guides.length || opt.ctx !== canvas.contextContainer) return;
    const ctx = opt.ctx;
    ctx.save();
    ctx.strokeStyle = '#ec4899';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (const g of guides) {
      if (g.x !== undefined) { const x = Math.round(g.x * zoom) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, H * zoom); }
      if (g.y !== undefined) { const y = Math.round(g.y * zoom) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W * zoom, y); }
    }
    ctx.stroke();
    ctx.restore();
  });

  // ------------------------------------------------------------------ object helpers
  const active = () => canvas.getActiveObject();
  function targets() {
    const a = active();
    if (!a) return [];
    return a.type === 'activeSelection' ? a.getObjects() : [a];
  }
  function placeAt(obj, point) {
    obj.setPositionByOrigin(new fabric.Point(point ? point.x : W / 2, point ? point.y : H / 2), 'center', 'center');
    obj.setCoords();
  }
  function addObject(obj, point) {
    if (!obj.id) obj.id = uid();
    placeAt(obj, point);
    canvas.add(obj);
    canvas.setActiveObject(obj);
    canvas.requestRenderAll();
    return obj;
  }
  const baseSize = () => Math.min(W, H) * 0.3;

  function makeShape(s) {
    const size = baseSize();
    const fill = '#7c3aed';
    const k = size / 100;
    switch (s.kind) {
      case 'rect': return new fabric.Rect({ width: size, height: size, fill, rx: (s.rx || 0) * k, ry: (s.rx || 0) * k, cornerR: (s.rx || 0) * k, name: s.name });
      case 'circle': return s.ring
        ? new fabric.Circle({ radius: size / 2, fill: '', stroke: fill, strokeWidth: size * 0.08, name: s.name })
        : new fabric.Circle({ radius: size / 2, fill, name: s.name });
      case 'ellipse': return new fabric.Ellipse({ rx: size / 2, ry: size / 3, fill, name: s.name });
      case 'triangle': return new fabric.Triangle({ width: size, height: size * 0.88, fill, name: s.name });
      case 'polygon': return new fabric.Polygon(s.points.map((p) => ({ x: p.x * k, y: p.y * k })), { fill, name: s.name });
      case 'path': { const p = new fabric.Path(s.d, { fill, name: s.name }); p.scaleToWidth(size); return p; }
      case 'line': {
        const sw = Math.max(4, size * 0.03);
        return new fabric.Line([0, 0, size * 1.6, 0], {
          stroke: '#1b1d26', strokeWidth: sw, strokeLineCap: s.cap || 'butt', name: s.name,
          strokeDashArray: s.dash ? s.dash.map((n) => (n * sw) / 4) : null, customType: 'line',
        });
      }
      default: return null;
    }
  }
  function makeIcon(name, d) {
    const p = new fabric.Path(d, {
      fill: '', stroke: '#1b1d26', strokeWidth: 2, strokeLineCap: 'round', strokeLineJoin: 'round', customType: 'icon', name: `Icon: ${name}`,
    });
    p.scaleToWidth(baseSize() * 0.8);
    return p;
  }
  async function makeText(opts) {
    await ensureFont(opts.fontFamily, opts.fontWeight, opts.fontStyle || 'normal');
    const tb = new fabric.Textbox(opts.text, {
      fontFamily: opts.fontFamily || 'Inter', fontWeight: opts.fontWeight || 400, fontStyle: opts.fontStyle || 'normal',
      fontSize: Math.round((opts.size || 0.05) * Math.min(W, H)), fill: opts.fill || '#1b1d26',
      charSpacing: opts.charSpacing || 0, textAlign: 'center', width: W * 0.9, lineHeight: 1.16,
    });
    tb.initDimensions();
    tb.set('width', Math.min(W * 0.9, tb.calcTextWidth() + 4));
    return tb;
  }
  function makeImage(url, extra = {}) {
    return new Promise((resolve, reject) => {
      fabric.Image.fromURL(url, (img, err) => {
        if (err || !img || !img.width) return reject(new Error('Could not load image'));
        const s = Math.min((W * 0.6) / img.width, (H * 0.6) / img.height, 1);
        img.set({ scaleX: s, scaleY: s, origW: img.width, origH: img.height, cropL: 0, cropR: 0, cropT: 0, cropB: 0, ...extra });
        resolve(img);
      }, { crossOrigin: 'anonymous' });
    });
  }

  // QR codes
  function makeQR(text, color = '#000000', bg = '#ffffff') {
    const qr = window.qrcode(0, 'M');
    qr.addData(text || ' ');
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
    const size = baseSize() * 1.2;
    const k = size / (n + 4);
    const back = new fabric.Rect({ left: 0, top: 0, width: (n + 4) * k, height: (n + 4) * k, fill: bg });
    const path = new fabric.Path(d, { fill: color, left: 2 * k, top: 2 * k, scaleX: k, scaleY: k });
    return new fabric.Group([back, path], { customType: 'qr', qrText: text, qrColor: color, name: 'QR code' });
  }

  // Charts
  const CHART_COLORS = ['#7c3aed', '#06b6d4', '#f97316', '#22c55e', '#ec4899', '#eab308', '#3b82f6', '#ef4444'];
  function parseChartData(text) {
    return String(text).split('\n').map((l) => l.split(',')).filter((p) => p.length >= 2 && p[0].trim())
      .map((p) => ({ label: p[0].trim(), value: Math.max(0, parseFloat(p[1]) || 0) })).slice(0, 24);
  }
  function makeChart(type, dataText, colors = CHART_COLORS) {
    const rows = parseChartData(dataText);
    if (!rows.length) rows.push({ label: 'A', value: 1 });
    const w = 800, h = 520, objs = [];
    const font = { fontFamily: 'Inter', fill: '#334155' };
    const max = Math.max(...rows.map((r) => r.value), 1);
    if (type === 'bar' || type === 'line') {
      const left = 60, bottom = h - 60, top = 30, plotW = w - left - 20, plotH = bottom - top;
      for (let i = 0; i <= 4; i++) {
        const y = bottom - (plotH * i) / 4;
        objs.push(new fabric.Line([left, y, w - 20, y], { stroke: '#e2e8f0', strokeWidth: 2 }));
        objs.push(new fabric.Text(String(round((max * i) / 4, 1)), { ...font, fontSize: 18, left: left - 10, top: y, originX: 'right', originY: 'center' }));
      }
      const step = plotW / rows.length;
      const pts = [];
      rows.forEach((r, i) => {
        const bh = (r.value / max) * plotH;
        const cx = left + step * i + step / 2;
        if (type === 'bar') {
          objs.push(new fabric.Rect({ left: cx - step * 0.35, top: bottom - bh, width: step * 0.7, height: Math.max(bh, 0.5), fill: colors[i % colors.length], rx: 6, ry: 6 }));
        } else pts.push({ x: cx, y: bottom - bh });
        objs.push(new fabric.Text(r.label, { ...font, fontSize: 18, left: cx, top: bottom + 14, originX: 'center' }));
      });
      if (type === 'line') {
        objs.push(new fabric.Polyline(pts, { fill: '', stroke: colors[0], strokeWidth: 5, strokeLineJoin: 'round' }));
        pts.forEach((p) => objs.push(new fabric.Circle({ left: p.x, top: p.y, radius: 8, fill: '#fff', stroke: colors[0], strokeWidth: 4, originX: 'center', originY: 'center' })));
      }
      objs.push(new fabric.Line([left, bottom, w - 20, bottom], { stroke: '#94a3b8', strokeWidth: 3 }));
    } else {
      const total = rows.reduce((a, r) => a + r.value, 0) || 1;
      const cx = 240, cy = h / 2, R = 220, r0 = type === 'donut' ? 120 : 0;
      let a0 = -Math.PI / 2;
      rows.forEach((r, i) => {
        const frac = r.value / total;
        const color = colors[i % colors.length];
        if (frac >= 0.9999) {
          objs.push(new fabric.Circle({ left: cx - R, top: cy - R, radius: R, fill: color }));
          if (r0) objs.push(new fabric.Circle({ left: cx - r0, top: cy - r0, radius: r0, fill: '#ffffff' }));
        } else if (frac > 0) {
          const a1 = a0 + frac * Math.PI * 2;
          const large = frac > 0.5 ? 1 : 0;
          const p = (rad, a) => `${cx + rad * Math.cos(a)} ${cy + rad * Math.sin(a)}`;
          const d = r0
            ? `M ${p(R, a0)} A ${R} ${R} 0 ${large} 1 ${p(R, a1)} L ${p(r0, a1)} A ${r0} ${r0} 0 ${large} 0 ${p(r0, a0)} Z`
            : `M ${cx} ${cy} L ${p(R, a0)} A ${R} ${R} 0 ${large} 1 ${p(R, a1)} Z`;
          objs.push(new fabric.Path(d, { fill: color, stroke: '#ffffff', strokeWidth: 3 }));
          a0 = a1;
        }
        const ly = 60 + i * 40;
        objs.push(new fabric.Rect({ left: 520, top: ly, width: 24, height: 24, rx: 5, ry: 5, fill: color }));
        objs.push(new fabric.Text(`${r.label} (${Math.round(frac * 100)}%)`, { ...font, fontSize: 20, left: 556, top: ly + 1 }));
      });
    }
    const g = new fabric.Group(objs, { customType: 'chart', chartType: type, chartData: dataText, chartColors: colors, name: `${type[0].toUpperCase()}${type.slice(1)} chart` });
    g.scaleToWidth(Math.min(W, H) * 0.7);
    return g;
  }
  function replaceGroup(old, fresh) {
    const center = old.getCenterPoint();
    const w = old.getScaledWidth();
    fresh.scaleToWidth(w);
    fresh.set({ angle: old.angle, opacity: old.opacity, id: old.id, shadow: old.shadow });
    fresh.setPositionByOrigin(center, 'center', 'center');
    const idx = canvas.getObjects().indexOf(old);
    loading = true;
    canvas.remove(old);
    canvas.insertAt(fresh, idx);
    loading = false;
    canvas.setActiveObject(fresh);
    canvas.requestRenderAll();
    commit();
  }

  // ------------------------------------------------------------------ image tools
  const FILTER_DEFAULTS = { brightness: 0, contrast: 0, saturation: 0, vibrance: 0, hue: 0, blur: 0, noise: 0, pixelate: 0, grayscale: false, sepia: false, invert: false, tint: null };
  const FILTER_PRESETS = {
    Original: {},
    'B&W': { grayscale: true, contrast: 0.1 },
    Noir: { grayscale: true, contrast: 0.4, brightness: -0.05 },
    Vintage: { sepia: true, contrast: -0.1, brightness: 0.05 },
    Vivid: { saturation: 0.5, contrast: 0.12 },
    Fade: { contrast: -0.25, brightness: 0.08, saturation: -0.2 },
    Warm: { tint: { color: '#ff8a00', alpha: 0.18 }, saturation: 0.1 },
    Cool: { tint: { color: '#0066ff', alpha: 0.15 } },
    Dramatic: { contrast: 0.35, saturation: -0.25, brightness: -0.05 },
  };
  function applyImageFilters(img) {
    const v = { ...FILTER_DEFAULTS, ...(img.filterVals || {}) };
    const F = fabric.Image.filters;
    const f = [];
    if (v.brightness) f.push(new F.Brightness({ brightness: v.brightness }));
    if (v.contrast) f.push(new F.Contrast({ contrast: v.contrast }));
    if (v.saturation) f.push(new F.Saturation({ saturation: v.saturation }));
    if (v.vibrance) f.push(new F.Vibrance({ vibrance: v.vibrance }));
    if (v.hue) f.push(new F.HueRotation({ rotation: v.hue }));
    if (v.grayscale) f.push(new F.Grayscale());
    if (v.sepia) f.push(new F.Sepia());
    if (v.invert) f.push(new F.Invert());
    if (v.tint) f.push(new F.BlendColor({ color: v.tint.color, mode: 'tint', alpha: v.tint.alpha }));
    if (v.noise) f.push(new F.Noise({ noise: v.noise }));
    if (v.pixelate) f.push(new F.Pixelate({ blocksize: v.pixelate }));
    if (v.blur) f.push(new F.Blur({ blur: v.blur }));
    img.filters = f;
    img.applyFilters();
    canvas.requestRenderAll();
  }
  function applyMask(img) {
    const mask = img.mask || 'none';
    if (mask === 'none') { img.clipPath = null; }
    else if (mask === 'circle') {
      img.clipPath = new fabric.Circle({ radius: Math.min(img.width, img.height) / 2, originX: 'center', originY: 'center', left: 0, top: 0 });
    } else if (mask === 'rounded') {
      const r = img.maskRadius ?? Math.min(img.getScaledWidth(), img.getScaledHeight()) * 0.08;
      img.clipPath = new fabric.Rect({ width: img.width, height: img.height, rx: r / img.scaleX, ry: r / img.scaleY, originX: 'center', originY: 'center', left: 0, top: 0 });
    }
    img.dirty = true;
    canvas.requestRenderAll();
  }
  function applyCrop(img) {
    const ow = img.origW || img._element.naturalWidth || img.width;
    const oh = img.origH || img._element.naturalHeight || img.height;
    const center = img.getCenterPoint();
    const L = img.cropL || 0, R = img.cropR || 0, T = img.cropT || 0, B = img.cropB || 0;
    img.set({ cropX: ow * L, cropY: oh * T, width: Math.max(1, ow * (1 - L - R)), height: Math.max(1, oh * (1 - T - B)) });
    img.setPositionByOrigin(center, 'center', 'center');
    applyMask(img);
    img.setCoords();
    canvas.requestRenderAll();
  }

  // ------------------------------------------------------------------ crop mode (double-click an image)
  // Shows the whole image, dimmed outside its frame, like Canva. Drag the image to reposition it, drag its
  // round handles to resize it, or drag the frame's corners to show more or less. Cropping never deletes
  // pixels, so the hidden parts can always be brought back. Enter, Done or a click outside keeps the
  // change; Escape cancels.
  let cropMode = null;
  const imgSize = (img) => [img.origW || img._element.naturalWidth || img.width, img.origH || img._element.naturalHeight || img.height];
  function startCrop(img) {
    if (cropMode) finishCrop(true);
    if (readOnly || !img || img.type !== 'image' || img.locked) return;
    const [ow, oh] = imgSize(img);
    const fw = img.width * img.scaleX, fh = img.height * img.scaleY;
    const iw = ow * img.scaleX, ih = oh * img.scaleY;
    // Work in "display" space (as seen on the page, after flipping), centred on the image's centre.
    const dL = (img.flipX ? img.cropR : img.cropL) || 0, dT = (img.flipY ? img.cropB : img.cropT) || 0;
    const frame = { x: -fw / 2, y: -fh / 2, w: fw, h: fh };
    const im = { x: frame.x - dL * iw, y: frame.y - dT * ih, w: iw, h: ih };
    const saved = {};
    ['cropL', 'cropR', 'cropT', 'cropB', 'scaleX', 'scaleY', 'left', 'top'].forEach((k) => { saved[k] = img[k]; });

    const layer = document.createElement('div');
    layer.className = 'crop-layer';
    layer.innerHTML = `<div class="crop-root"><div class="crop-dim"><canvas></canvas></div><div class="crop-frame"></div>
      ${[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => `<div class="crop-ih" data-h="img" data-sx="${x}" data-sy="${y}"></div><div class="crop-fh" data-h="frame" data-sx="${x}" data-sy="${y}"></div>`).join('')}</div>
      <div class="crop-bar"><span>Drag to reposition · corners to resize</span><button class="btn" data-crop="cancel">Cancel</button><button class="btn primary" data-crop="done">Done</button></div>`;
    document.body.appendChild(layer);
    const copy = $('.crop-dim canvas', layer);
    const el = img._element;
    copy.width = el.naturalWidth || el.width;
    copy.height = el.naturalHeight || el.height;
    copy.getContext('2d').drawImage(el, 0, 0); // includes any filters
    copy.style.transform = `scale(${img.flipX ? -1 : 1}, ${img.flipY ? -1 : 1})`;

    cropMode = { img, ow, oh, frame, im, saved, center: img.getCenterPoint(), angle: img.angle || 0, layer, root: $('.crop-root', layer), changed: false };
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    layoutCrop();

    const root = cropMode.root;
    root.addEventListener('pointerdown', cropDrag);
    root.addEventListener('dblclick', () => finishCrop(true));
    $('.crop-bar', layer).addEventListener('click', (e) => {
      const b = e.target.closest('[data-crop]');
      if (b) finishCrop(b.dataset.crop === 'done');
    });
  }
  // Pointer position in the crop's local space (page units, unrotated, relative to the image centre).
  function cropPoint(e) {
    const c = cropMode, r = canvas.upperCanvasEl.getBoundingClientRect();
    const p = fabric.util.rotatePoint(new fabric.Point((e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom), c.center, fabric.util.degreesToRadians(-c.angle));
    return { x: p.x - c.center.x, y: p.y - c.center.y };
  }
  function cropDrag(e) {
    const c = cropMode;
    const h = e.target.closest('[data-h]');
    if (!h && !e.target.closest('.crop-frame, .crop-dim')) return;
    e.preventDefault();
    e.stopPropagation();
    const kind = h ? h.dataset.h : 'move', sx = h ? +h.dataset.sx : 0, sy = h ? +h.dataset.sy : 0;
    const p0 = cropPoint(e), im0 = { ...c.im }, f = c.frame;
    const aspect = im0.w / im0.h, MIN = 12 / zoom;
    const move = (ev) => {
      const p = cropPoint(ev), im = c.im;
      if (kind === 'move') {
        // Keep the frame covered by the image.
        im.x = clamp(im0.x + p.x - p0.x, f.x + f.w - im.w, f.x);
        im.y = clamp(im0.y + p.y - p0.y, f.y + f.h - im.h, f.y);
      } else if (kind === 'img') {
        // Resize from the opposite corner, keeping the image's proportions and the frame covered.
        const ax = sx > 0 ? im0.x : im0.x + im0.w, ay = sy > 0 ? im0.y : im0.y + im0.h;
        const minW = Math.max(sx * ((sx > 0 ? f.x + f.w : f.x) - ax), sy * ((sy > 0 ? f.y + f.h : f.y) - ay) * aspect, 1);
        const w = Math.max(sx * (p.x - ax), sy * (p.y - ay) * aspect, minW);
        Object.assign(im, { w, h: w / aspect, x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - w / aspect });
      } else {
        // Move a frame corner, staying inside the image.
        if (sx < 0) { const r = f.x + f.w; f.x = clamp(p.x, im.x, r - MIN); f.w = r - f.x; } else f.w = clamp(p.x, f.x + MIN, im.x + im.w) - f.x;
        if (sy < 0) { const b = f.y + f.h; f.y = clamp(p.y, im.y, b - MIN); f.h = b - f.y; } else f.h = clamp(p.y, f.y + MIN, im.y + im.h) - f.y;
      }
      c.changed = true;
      applyCropState();
      layoutCrop();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  // Show the crop-mode state live on the page.
  function applyCropState() {
    const { img, ow, oh, frame: f, im, center, angle } = cropMode;
    let L = (f.x - im.x) / im.w, R = (im.x + im.w - f.x - f.w) / im.w, T = (f.y - im.y) / im.h, B = (im.y + im.h - f.y - f.h) / im.h;
    if (img.flipX) [L, R] = [R, L];
    if (img.flipY) [T, B] = [B, T];
    [L, R, T, B] = [L, R, T, B].map((v) => Math.max(0, v));
    img.set({ cropL: L, cropR: R, cropT: T, cropB: B, scaleX: im.w / ow, scaleY: im.h / oh,
      cropX: ow * L, cropY: oh * T, width: Math.max(1, ow * (1 - L - R)), height: Math.max(1, oh * (1 - T - B)) });
    const mid = fabric.util.rotatePoint(new fabric.Point(center.x + f.x + f.w / 2, center.y + f.y + f.h / 2), center, fabric.util.degreesToRadians(angle));
    img.setPositionByOrigin(mid, 'center', 'center');
    applyMask(img);
    img.setCoords();
  }
  function layoutCrop() {
    const c = cropMode;
    if (!c) return;
    const st = $('#stage'), sr = st.getBoundingClientRect(), cr = canvas.upperCanvasEl.getBoundingClientRect();
    Object.assign(c.layer.style, { left: `${sr.left}px`, top: `${sr.top}px`, width: `${st.clientWidth}px`, height: `${st.clientHeight}px` });
    Object.assign(c.root.style, { left: `${cr.left - sr.left + c.center.x * zoom}px`, top: `${cr.top - sr.top + c.center.y * zoom}px`, transform: `rotate(${c.angle}deg)` });
    const box = (r, el) => Object.assign(el.style, { left: `${r.x * zoom}px`, top: `${r.y * zoom}px`, width: `${r.w * zoom}px`, height: `${r.h * zoom}px` });
    const { im, frame: f } = c, dim = $('.crop-dim', c.root);
    box(im, dim);
    box(f, $('.crop-frame', c.root));
    // Cut the frame out of the dimmed copy so the real (live) image shows through it.
    const x0 = (f.x - im.x) * zoom, y0 = (f.y - im.y) * zoom, x1 = x0 + f.w * zoom, y1 = y0 + f.h * zoom;
    dim.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x0}px ${y0}px, ${x1}px ${y0}px, ${x1}px ${y1}px, ${x0}px ${y1}px, ${x0}px ${y0}px)`;
    $$('[data-h]', c.root).forEach((h) => {
      const r = h.dataset.h === 'img' ? im : f;
      h.style.left = `${(+h.dataset.sx < 0 ? r.x : r.x + r.w) * zoom}px`;
      h.style.top = `${(+h.dataset.sy < 0 ? r.y : r.y + r.h) * zoom}px`;
    });
  }
  function finishCrop(keep) {
    const c = cropMode;
    if (!c) return;
    cropMode = null;
    c.layer.remove();
    const { img, ow, oh } = c;
    if (!keep && c.changed) {
      const sv = c.saved;
      img.set({ ...sv, cropX: ow * (sv.cropL || 0), cropY: oh * (sv.cropT || 0),
        width: Math.max(1, ow * (1 - (sv.cropL || 0) - (sv.cropR || 0))), height: Math.max(1, oh * (1 - (sv.cropT || 0) - (sv.cropB || 0))) });
      applyMask(img);
      img.setCoords();
    }
    if (canvas.getObjects().includes(img)) canvas.setActiveObject(img);
    canvas.requestRenderAll();
    if (keep && c.changed) canvas.fire('object:modified', { target: img });
    renderProps();
  }
  document.addEventListener('pointerdown', (e) => { if (cropMode && !cropMode.layer.contains(e.target)) finishCrop(true); }, true);
  window.addEventListener('resize', layoutCrop);
  $('#stage').addEventListener('scroll', layoutCrop);

  // ------------------------------------------------------------------ text effects
  const EFFECTS = ['none', 'shadow', 'lift', 'hollow', 'outline', 'neon', 'echo', 'glitch', 'background'];
  function applyEffect(t, name) {
    const fs = t.fontSize;
    if (t.effect === 'hollow' && t.effectFill) t.set('fill', t.effectFill);
    t.set({ shadow: null, stroke: null, strokeWidth: 0, backgroundColor: '', paintFirst: 'fill' });
    const color = toHex(t.fill);
    switch (name) {
      case 'shadow': t.shadow = new fabric.Shadow({ color: 'rgba(0,0,0,0.45)', blur: fs * 0.12, offsetX: fs * 0.05, offsetY: fs * 0.05 }); break;
      case 'lift': t.shadow = new fabric.Shadow({ color: 'rgba(0,0,0,0.35)', blur: fs * 0.45, offsetX: 0, offsetY: fs * 0.12 }); break;
      case 'hollow': t.set({ effectFill: t.fill, fill: 'rgba(0,0,0,0)', stroke: color, strokeWidth: Math.max(1, fs * 0.03) }); break;
      case 'outline': t.set({ stroke: color === '#000000' ? '#ffffff' : '#000000', strokeWidth: Math.max(1, fs * 0.06), paintFirst: 'stroke' }); break;
      case 'neon': t.shadow = new fabric.Shadow({ color, blur: fs * 0.5, offsetX: 0, offsetY: 0 }); break;
      case 'echo': t.shadow = new fabric.Shadow({ color: hexAlpha(color, 0.45), blur: 0, offsetX: fs * 0.08, offsetY: fs * 0.08 }); break;
      case 'glitch': t.shadow = new fabric.Shadow({ color: '#00ffff', blur: 0, offsetX: -fs * 0.05, offsetY: 0 }); t.set({ stroke: '#ff00c8', strokeWidth: Math.max(1, fs * 0.015) }); break;
      case 'background': t.set({ backgroundColor: color === '#ffffff' ? '#111827' : '#fde047' }); break;
      default: break;
    }
    t.effect = name;
    t.dirty = true;
    canvas.requestRenderAll();
  }
  function hexAlpha(hex, a) { const c = new fabric.Color(hex); c.setAlpha(a); return c.toRgba(); }

  // ------------------------------------------------------------------ arrange / align
  function alignToPage(dir) {
    const objs = targets();
    if (objs.length > 1) return alignObjects(dir);
    const o = active();
    if (!o) return;
    const b = o.getBoundingRect(true, true);
    if (dir === 'left') o.left += -b.left;
    if (dir === 'hcenter') o.left += W / 2 - (b.left + b.width / 2);
    if (dir === 'right') o.left += W - (b.left + b.width);
    if (dir === 'top') o.top += -b.top;
    if (dir === 'vcenter') o.top += H / 2 - (b.top + b.height / 2);
    if (dir === 'bottom') o.top += H - (b.top + b.height);
    o.setCoords();
    canvas.requestRenderAll();
    commit();
    updatePosFields();
  }
  function withDetachedSelection(fn) {
    const objs = targets();
    canvas.discardActiveObject();
    fn(objs);
    objs.forEach((o) => o.setCoords());
    canvas.setActiveObject(new fabric.ActiveSelection(objs, { canvas }));
    canvas.requestRenderAll();
    commit();
  }
  function alignObjects(dir) {
    withDetachedSelection((objs) => {
      const rects = objs.map((o) => o.getBoundingRect(true, true));
      const L = Math.min(...rects.map((r) => r.left)), T = Math.min(...rects.map((r) => r.top));
      const R = Math.max(...rects.map((r) => r.left + r.width)), B = Math.max(...rects.map((r) => r.top + r.height));
      objs.forEach((o, i) => {
        const b = rects[i];
        if (dir === 'left') o.left += L - b.left;
        if (dir === 'hcenter') o.left += (L + R) / 2 - (b.left + b.width / 2);
        if (dir === 'right') o.left += R - (b.left + b.width);
        if (dir === 'top') o.top += T - b.top;
        if (dir === 'vcenter') o.top += (T + B) / 2 - (b.top + b.height / 2);
        if (dir === 'bottom') o.top += B - (b.top + b.height);
      });
    });
  }
  function distribute(axis) {
    withDetachedSelection((objs) => {
      if (objs.length < 3) return;
      const items = objs.map((o) => ({ o, b: o.getBoundingRect(true, true) }));
      const pos = axis === 'h' ? 'left' : 'top', size = axis === 'h' ? 'width' : 'height';
      items.sort((a, b) => a.b[pos] - b.b[pos]);
      const start = items[0].b[pos];
      const end = items[items.length - 1].b[pos] + items[items.length - 1].b[size];
      const total = items.reduce((a, it) => a + it.b[size], 0);
      const gap = (end - start - total) / (items.length - 1);
      let cur = start;
      items.forEach((it) => { it.o[pos] += cur - it.b[pos]; cur += it.b[size] + gap; });
    });
  }
  function setLocked(o, locked) {
    o.set({ locked, lockMovementX: locked, lockMovementY: locked, lockScalingX: locked, lockScalingY: locked, lockRotation: locked, hasControls: !locked });
  }
  function removeSelected() {
    const objs = targets().filter((o) => !o.locked);
    if (!objs.length) return;
    canvas.discardActiveObject();
    objs.forEach((o) => canvas.remove(o));
    canvas.requestRenderAll();
  }
  function serializeSelection() {
    const objs = targets();
    if (!objs.length) return null;
    const a = active();
    let json;
    if (a.type === 'activeSelection') {
      canvas.discardActiveObject();
      json = objs.map((o) => o.toObject(EXTRA));
      canvas.setActiveObject(new fabric.ActiveSelection(objs, { canvas }));
    } else json = [a.toObject(EXTRA)];
    return json;
  }
  let internalClipboard = null;
  async function pasteObjects(json, offset = 20) {
    await ensureFontsFor({ objects: json });
    fabric.util.enlivenObjects(json, (objs) => {
      canvas.discardActiveObject();
      objs.forEach((o) => {
        o.set({ left: o.left + offset, top: o.top + offset, id: uid() });
        canvas.add(o);
      });
      canvas.setActiveObject(objs.length > 1 ? new fabric.ActiveSelection(objs, { canvas }) : objs[0]);
      canvas.requestRenderAll();
    });
  }
  function duplicate() {
    const json = serializeSelection();
    if (json) pasteObjects(json, 24);
  }
  function group() {
    const a = active();
    if (!a || a.type !== 'activeSelection') return;
    const g = a.toGroup();
    g.set({ id: uid(), name: 'Group' });
    canvas.requestRenderAll();
    commit();
    renderProps();
  }
  function ungroup() {
    const a = active();
    if (!a || a.type !== 'group') return;
    a.toActiveSelection();
    canvas.requestRenderAll();
    commit();
    renderProps();
  }
  function layer(op) {
    const a = active();
    if (!a) return;
    ({ forward: () => canvas.bringForward(a), backward: () => canvas.sendBackwards(a), front: () => canvas.bringToFront(a), back: () => canvas.sendToBack(a) })[op]();
    canvas.requestRenderAll();
    commit();
  }

  // ------------------------------------------------------------------ pages UI
  function renderPages() {
    const box = $('#pages');
    const hgt = 56;
    const w = Math.round((hgt * W) / H);
    box.innerHTML = pages.map((_, i) => `<div class="page-thumb ${i === current ? 'active' : ''}" data-i="${i}" draggable="true"
      style="width:${clamp(w, 30, 160)}px;${pageThumbs[i] ? `background-image:url(${pageThumbs[i]})` : ''}" title="Page ${i + 1}"><span>${i + 1}</span></div>`).join('');
  }
  $('#pages').addEventListener('click', (e) => {
    const t = e.target.closest('.page-thumb');
    if (t) switchPage(+t.dataset.i);
  });
  let dragPage = null;
  $('#pages').addEventListener('dragstart', (e) => { if (readOnly) return e.preventDefault(); const t = e.target.closest('.page-thumb'); if (t) dragPage = +t.dataset.i; });
  $('#pages').addEventListener('dragover', (e) => { if (dragPage !== null) e.preventDefault(); });
  $('#pages').addEventListener('drop', (e) => {
    const t = e.target.closest('.page-thumb');
    if (t && dragPage !== null) movePage(dragPage, +t.dataset.i);
    dragPage = null;
  });
  async function switchPage(i) {
    if (i === current || i < 0 || i >= pages.length) return;
    saveCurrentPage();
    updateCurrentThumb();
    canvas.discardActiveObject();
    current = i;
    await loadPage(i);
    renderPages();
    renderProps();
    if (activeTab === 'layers') renderDrawer();
  }
  async function addPage(json, at = current + 1) {
    saveCurrentPage();
    updateCurrentThumb();
    pages.splice(at, 0, json || blankPage());
    history.splice(at, 0, undefined);
    pageThumbs.splice(at, 0, null);
    current = at;
    await loadPage(at);
    updateCurrentThumb();
    renderPages();
    renderProps();
    markDirty();
    $('#pages').scrollLeft = 1e6;
  }
  async function duplicatePage() {
    saveCurrentPage();
    await addPage(JSON.parse(JSON.stringify(pages[current])));
  }
  async function deletePage() {
    if (pages.length <= 1) return toast('A design needs at least one page');
    pages.splice(current, 1);
    history.splice(current, 1);
    pageThumbs.splice(current, 1);
    current = Math.min(current, pages.length - 1);
    await loadPage(current);
    renderPages();
    renderProps();
    markDirty();
  }
  function movePage(from, to) {
    if (from === to) return;
    saveCurrentPage();
    for (const arr of [pages, history, pageThumbs]) arr.splice(to, 0, arr.splice(from, 1)[0]);
    if (current === from) current = to;
    else if (from < current && to >= current) current--;
    else if (from > current && to <= current) current++;
    renderPages();
    markDirty();
  }
  $('#addPageBtn').onclick = () => addPage();

  // ------------------------------------------------------------------ drawer (left panel)
  const drawer = $('#drawer');
  $('#rail').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    const ws = $('#workspace');
    if (b.dataset.tab === activeTab && !ws.classList.contains('collapsed')) {
      ws.classList.add('collapsed');
      b.classList.remove('active');
    } else {
      ws.classList.remove('collapsed');
      activeTab = b.dataset.tab;
      $$('#rail button').forEach((x) => x.classList.toggle('active', x === b));
      if (activeTab !== 'draw' && canvas.isDrawingMode) { canvas.isDrawingMode = false; }
      renderDrawer();
    }
    setTimeout(() => { canvas.calcOffset(); }, 50);
  });

  // Factories registered by drawer tiles: id -> async () => fabric.Object
  let factories = {};
  const tile = (key, inner, title = '', extra = '') => `<button class="tile" data-f="${key}" draggable="true" title="${esc(title)}">${inner}${extra}</button>`;

  const tplThumbCache = {};
  async function templateThumb(tpl) {
    const key = `${tpl.id}:${W}x${H}`;
    if (tplThumbCache[key]) return tplThumbCache[key];
    await Promise.all(TPL.fontsUsed(tpl).map((f) => document.fonts.load(f).catch(() => {})));
    const url = await renderPage(TPL.build(tpl, W, H), { format: 'jpeg', quality: 0.8, multiplier: thumbMultiplier(260) });
    tplThumbCache[key] = url;
    return url;
  }
  async function applyTemplate(tpl) {
    const json = TPL.build(tpl, W, H);
    if (!canvas.getObjects().length) {
      loading = true;
      await ensureFontsFor(json);
      await loadJSON(canvas, json);
      loading = false;
      commit();
      return;
    }
    const choice = await choose('Use this template', 'Your current page already has content.', [
      { label: 'Cancel', value: null }, { label: 'Replace current page', value: 'replace' }, { label: 'Add as new page', value: 'add', primary: true },
    ]);
    if (choice === 'replace') {
      loading = true;
      await ensureFontsFor(json);
      await loadJSON(canvas, json);
      loading = false;
      commit();
    } else if (choice === 'add') await addPage(json);
  }

  const DRAWERS = {
    templates() {
      const list = TPL.list;
      drawer.innerHTML = `<h3>Templates</h3><input type="search" id="tplSearch" placeholder="Search templates" style="width:100%;margin-bottom:12px">
        <p class="hint" style="font-size:12px;color:#6b6f80;margin:0 0 10px">Templates adapt to your ${W}×${H} design.</p>
        <div class="tiles two" id="tplGrid">${list.map((t) => `<button class="tile" data-tpl="${t.id}" title="${esc(t.name)}" style="aspect-ratio:${W}/${H};padding:0"><img alt="${esc(t.name)}"></button>`).join('')}</div>`;
      list.forEach(async (t) => {
        const url = await templateThumb(t);
        const img = drawer.querySelector(`[data-tpl="${t.id}"] img`);
        if (img) { img.src = url; img.style.objectFit = 'contain'; }
      });
      $('#tplSearch').oninput = (e) => {
        const q = e.target.value.toLowerCase();
        list.forEach((t) => { const el = drawer.querySelector(`[data-tpl="${t.id}"]`); el.style.display = `${t.name} ${t.category}`.toLowerCase().includes(q) ? '' : 'none'; });
      };
      $('#tplGrid').onclick = (e) => {
        const b = e.target.closest('[data-tpl]');
        if (b) applyTemplate(TPL.list.find((t) => t.id === b.dataset.tpl));
      };
    },
    elements() {
      factories = {};
      let html = '<h3>Elements</h3><input type="search" id="elSearch" placeholder="Search shapes and icons" style="width:100%">';
      html += '<h4>Shapes</h4><div class="tiles">';
      P.SHAPES.filter((s) => s.kind !== 'line').forEach((s) => { factories[`s-${s.id}`] = () => makeShape(s); html += tile(`s-${s.id}`, P.shapeSvg(s), s.name); });
      html += '</div><h4>Lines</h4><div class="tiles">';
      P.SHAPES.filter((s) => s.kind === 'line').forEach((s) => { factories[`s-${s.id}`] = () => makeShape(s); html += tile(`s-${s.id}`, P.shapeSvg(s), s.name); });
      html += '</div><h4>Icons</h4><div class="tiles">';
      Object.entries(P.ICONS).forEach(([n, d]) => { factories[`i-${n}`] = () => makeIcon(n, d); html += tile(`i-${n}`, P.iconSvg(d), n); });
      html += '</div><h4>Gradients</h4><div class="tiles">';
      P.GRADIENTS.forEach((g, i) => {
        factories[`g-${i}`] = () => {
          const s = baseSize();
          const r = new fabric.Rect({ width: s * 1.4, height: s, gradColors: [g[0], g[1]], gradAngle: 135, name: 'Gradient' });
          r.set('fill', linearGradient(g[0], g[1], 135));
          return r;
        };
        html += tile(`g-${i}`, `<span style="width:100%;height:100%;border-radius:6px;background:linear-gradient(135deg,${g[0]},${g[1]})"></span>`, 'Gradient');
      });
      html += '</div>';
      drawer.innerHTML = html;
      $('#elSearch').oninput = (e) => {
        const q = e.target.value.toLowerCase();
        $$('.tile', drawer).forEach((t) => { t.style.display = (t.title || '').toLowerCase().includes(q) ? '' : 'none'; });
      };
    },
    text() {
      factories = {};
      let html = '<h3>Text</h3><button class="btn primary block" data-f="t-box" style="margin-bottom:14px">T&nbsp; Add a text box</button>';
      factories['t-box'] = () => makeText({ text: 'Your text here', fontFamily: 'Inter', size: 0.04 });
      html += '<h4>Default text styles</h4>';
      P.TEXT_STYLES.forEach((s, i) => { factories[`ts-${i}`] = () => makeText(s); html += `<button class="text-preset" data-f="ts-${i}" draggable="true" style="${s.css}">${esc(s.label)}</button>`; });
      if (brand.fonts.length) {
        html += '<h4>Brand fonts</h4>';
        brand.fonts.forEach((f, i) => { factories[`tb-${i}`] = () => makeText({ text: f, fontFamily: f, size: 0.06 }); html += `<button class="text-preset" data-f="tb-${i}" draggable="true" style="font:400 20px '${esc(f)}'">${esc(f)}</button>`; });
      }
      html += '<h4>Font combinations</h4>';
      P.TEXT_COMBOS.forEach((s, i) => { factories[`tc-${i}`] = () => makeText(s); html += `<button class="text-preset" data-f="tc-${i}" draggable="true" style="${s.css}">${esc(s.text)}</button>`; });
      drawer.innerHTML = html;
    },
    uploads() {
      factories = {};
      const allImgs = uploads.filter((u) => u.kind === 'image');
      const imgs = allImgs.slice(0, imagesShown);
      const fnts = uploads.filter((u) => u.kind === 'font');
      imgs.forEach((u) => { factories[`u-${u.id}`] = () => makeImage(u.url, { name: u.name }); });
      drawer.innerHTML = `<h3>Uploads</h3>
        <div class="dropzone" id="dropzone">Drag images or font files here<br>or<br><button class="btn primary" id="uploadBtn" style="margin-top:8px">Upload files</button>
        <input type="file" id="uploadInput" multiple accept="image/*,.ttf,.otf,.woff,.woff2" hidden>
        <div style="font-size:11px;margin-top:8px">PNG, JPG, GIF, WebP, SVG · TTF, OTF, WOFF fonts</div></div>
        <h4>Images</h4>
        ${imgs.length ? `<div class="tiles">${imgs.map((u) => tile(`u-${u.id}`, `<img src="${esc(T.src(u))}" alt="" loading="lazy" decoding="async">`, u.name, `<span class="x" data-del="${u.id}" title="Delete">×</span>`)).join('')}</div>${moreImagesBtn(allImgs)}` : '<p class="hint" style="color:#6b6f80;font-size:13px">No images yet. You can also paste or drop images straight onto the canvas.</p>'}
        <h4>Fonts</h4>
        ${fnts.length ? fnts.map((u) => `<div style="display:flex;align-items:center;gap:6px;margin-bottom:6px"><button class="text-preset" style="margin:0;font-family:'${esc(familyOf(u))}';font-size:18px" data-font="${esc(familyOf(u))}">${esc(familyOf(u))}</button><button class="btn ghost icon" data-del="${u.id}" title="Delete">×</button></div>`).join('') : '<p class="hint" style="color:#6b6f80;font-size:13px">Upload your own fonts and they appear in the font menu.</p>'}`;
      const input = $('#uploadInput');
      $('#uploadBtn').onclick = () => input.click();
      input.onchange = () => { uploadFiles(input.files); input.value = ''; };
      const dz = $('#dropzone');
      dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
      dz.ondragleave = () => dz.classList.remove('over');
      dz.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.remove('over'); uploadFiles(e.dataTransfer.files); };
      backfillThumbs();
    },
    async photos() {
      factories = {};
      drawer.innerHTML = `<h3>Photos</h3><input type="search" id="photoSearch" placeholder="Search free photos" style="width:100%;margin-bottom:12px"><div id="photoResults"><p class="hint" style="color:#6b6f80">Loading…</p></div>`;
      const run = async (q) => {
        const box = $('#photoResults');
        if (!box) return;
        try {
          const r = await api(`/api/photos?q=${encodeURIComponent(q)}`);
          if (!r.enabled) {
            box.innerHTML = `<p class="hint" style="color:#6b6f80;font-size:13px;line-height:1.5">Stock photo search is not configured on this server.<br><br>
              To enable millions of free photos, create a free Unsplash developer key at <b>unsplash.com/developers</b> and start Layerly with
              <code>UNSPLASH_ACCESS_KEY=your_key</code>.<br><br>Meanwhile, use <b>Uploads</b> to add your own images.</p>`;
            return;
          }
          if (r.error) { box.innerHTML = `<p class="hint">${esc(r.error)}</p>`; return; }
          r.results.forEach((p) => {
            factories[`p-${p.id}`] = async () => {
              api('/api/photos/track', { method: 'POST', body: JSON.stringify({ downloadLocation: p.downloadLocation }) }).catch(() => {});
              return makeImage(p.full, { name: `Photo by ${p.author || 'Unsplash'}` });
            };
          });
          box.innerHTML = r.results.length ? `<div class="tiles two">${r.results.map((p) => tile(`p-${p.id}`, `<img src="${esc(p.thumb)}" alt="${esc(p.alt)}" loading="lazy">`, p.alt,
            `<span class="credit">by <a href="${esc(p.authorUrl)}?utm_source=layerly&utm_medium=referral" target="_blank" rel="noopener">${esc(p.author)}</a> on Unsplash</span>`)).join('')}</div>` : '<p class="hint">No photos found.</p>';
        } catch { box.innerHTML = '<p class="hint">Could not load photos.</p>'; }
      };
      $('#photoSearch').addEventListener('change', (e) => run(e.target.value || 'nature'));
      run('nature');
    },
    draw() {
      const brushType = canvas._brushType || 'pencil';
      drawer.innerHTML = `<h3>Draw</h3>
        <button class="btn ${canvas.isDrawingMode ? 'active' : 'primary'} block" id="drawToggle">${canvas.isDrawingMode ? '✓ Drawing — click to stop' : '✎ Start drawing'}</button>
        <h4>Brush</h4><div class="effects" id="brushTypes">
        ${['pencil', 'marker', 'highlighter', 'spray', 'circles'].map((t) => `<button data-b="${t}" class="${t === brushType ? 'active' : ''}">${t[0].toUpperCase()}${t.slice(1)}</button>`).join('')}</div>
        <h4>Colour</h4><div class="swatches" id="brushSw">${['#1b1d26', '#ffffff', '#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#7c3aed', '#ec4899', ...brand.colors].map((c) => `<button class="swatch" style="background:${c}" data-c="${c}"></button>`).join('')}
        <input type="color" id="brushColor" value="${toHex(canvas._brushColor || '#1b1d26')}"></div>
        <h4>Thickness</h4><input type="range" id="brushW" min="1" max="120" value="${canvas._brushWidth || 8}">
        <p class="hint" style="color:#6b6f80;font-size:12px;margin-top:16px">Each stroke becomes its own element you can move, resize or delete.</p>`;
      const setup = () => {
        const type = canvas._brushType || 'pencil';
        const color = canvas._brushColor || '#1b1d26';
        const width = canvas._brushWidth || 8;
        let brush;
        if (type === 'spray') brush = new fabric.SprayBrush(canvas);
        else if (type === 'circles') brush = new fabric.CircleBrush(canvas);
        else brush = new fabric.PencilBrush(canvas);
        brush.color = type === 'highlighter' ? hexAlpha(color, 0.35) : color;
        brush.width = type === 'highlighter' ? width * 3 : type === 'marker' ? width * 1.6 : width;
        if (brush.strokeLineCap !== undefined) brush.strokeLineCap = type === 'highlighter' ? 'square' : 'round';
        if (type === 'marker' && brush.decimate !== undefined) brush.decimate = 2;
        canvas.freeDrawingBrush = brush;
      };
      setup();
      $('#drawToggle').onclick = () => { canvas.isDrawingMode = !canvas.isDrawingMode; canvas.discardActiveObject(); canvas.requestRenderAll(); DRAWERS.draw(); };
      $('#brushTypes').onclick = (e) => { const t = e.target.dataset.b; if (t) { canvas._brushType = t; DRAWERS.draw(); } };
      $('#brushSw').onclick = (e) => { const c = e.target.dataset.c; if (c) { canvas._brushColor = c; setup(); $('#brushColor').value = toHex(c); } };
      $('#brushColor').oninput = (e) => { canvas._brushColor = e.target.value; setup(); };
      $('#brushW').oninput = (e) => { canvas._brushWidth = +e.target.value; setup(); };
    },
    background() {
      const solid = ['#ffffff', '#f8fafc', '#f5f5f4', '#fef3c7', '#fce7f3', '#ede9fe', '#dbeafe', '#dcfce7', '#111827', '#1e293b', '#7c3aed', '#06b6d4', '#f97316', '#ef4444', '#22c55e', '#eab308'];
      const allImgs = uploads.filter((u) => u.kind === 'image');
      const imgs = allImgs.slice(0, imagesShown);
      drawer.innerHTML = `<h3>Background</h3>
        <h4>Colour</h4><div class="swatches" id="bgSw">${[...brand.colors, ...solid].map((c) => `<button class="swatch" style="background:${c}" data-c="${c}" title="${c}"></button>`).join('')}
        <input type="color" id="bgColor" value="${toHex(canvas.backgroundColor)}" title="Custom colour"></div>
        <h4>Gradients</h4><div class="tiles">${P.GRADIENTS.map((g, i) => `<button class="tile" data-g="${i}" style="padding:0"><span style="width:100%;height:100%;background:linear-gradient(135deg,${g[0]},${g[1]})"></span></button>`).join('')}</div>
        <h4>Image</h4>
        ${canvas.backgroundImage ? '<button class="btn block danger" id="bgImgRemove" style="margin-bottom:8px">Remove background image</button>' : ''}
        ${imgs.length ? `<div class="tiles">${imgs.map((u) => `<button class="tile" data-bgimg="${esc(u.url)}" style="padding:0"><img src="${esc(T.src(u))}" alt="" loading="lazy" decoding="async"></button>`).join('')}</div>${moreImagesBtn(allImgs)}` : '<p class="hint" style="color:#6b6f80;font-size:13px">Upload images in the Uploads tab to use them as backgrounds. You can also select an image on the page and choose “Set as background”.</p>'}`;
      $('#bgSw').onclick = (e) => { const c = e.target.dataset.c; if (c) setBackground(c); };
      $('#bgColor').oninput = (e) => setBackground(e.target.value);
      drawer.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { const g = P.GRADIENTS[+b.dataset.g]; setBackground(bgGradient(g[0], g[1], 135)); }; });
      drawer.querySelectorAll('[data-bgimg]').forEach((b) => { b.onclick = () => setBackgroundImage(b.dataset.bgimg); });
      const rm = $('#bgImgRemove');
      if (rm) rm.onclick = () => { canvas.setBackgroundImage(null, () => { canvas.requestRenderAll(); commit(); DRAWERS.background(); }); };
      backfillThumbs();
    },
    tools() {
      drawer.innerHTML = `<h3>Charts &amp; QR codes</h3>
        <h4>Chart</h4>
        <div class="effects" id="chartTypes">${['bar', 'line', 'pie', 'donut'].map((t, i) => `<button data-t="${t}" class="${i === 0 ? 'active' : ''}">${t[0].toUpperCase()}${t.slice(1)}</button>`).join('')}</div>
        <p class="hint" style="color:#6b6f80;font-size:12px">One row per item: <code>label, value</code></p>
        <textarea id="chartData" rows="6" style="width:100%">Jan, 12\nFeb, 19\nMar, 8\nApr, 15\nMay, 22</textarea>
        <button class="btn primary block" id="addChart" style="margin-top:8px">Add chart</button>
        <h4>QR code</h4>
        <input type="text" id="qrText" placeholder="https://example.com" value="https://example.com" style="width:100%;margin-bottom:8px">
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input type="color" id="qrColor" value="#000000"><span style="font-size:13px;color:#6b6f80">Code colour</span></div>
        <button class="btn primary block" id="addQr">Add QR code</button>`;
      let type = 'bar';
      $('#chartTypes').onclick = (e) => { const t = e.target.dataset.t; if (!t) return; type = t; $$('#chartTypes button').forEach((b) => b.classList.toggle('active', b.dataset.t === t)); };
      $('#addChart').onclick = () => addObject(makeChart(type, $('#chartData').value, [...(brand.colors.length >= 3 ? brand.colors : []), ...CHART_COLORS]));
      $('#addQr').onclick = () => { const t = $('#qrText').value.trim(); if (t) addObject(makeQR(t, $('#qrColor').value)); };
    },
    brand() {
      factories = {};
      const ts = brand.textStyles || {};
      const scale = Math.min(W, H) / 1080;
      const LABELS = { heading: 'Add a heading', subheading: 'Add a subheading', body: 'Add a little bit of body text' };
      const styleCss = (s) => `font-family:'${esc(s.fontFamily)}';font-weight:${s.fontWeight};font-style:${s.fontStyle};font-size:${Math.max(13, Math.min(28, s.size * 0.32))}px;color:${s.color};letter-spacing:${s.charSpacing / 1000}em;${s.uppercase ? 'text-transform:uppercase;' : ''}`;
      Object.keys(LABELS).forEach((k) => {
        const st = ts[k];
        if (!st) return;
        factories[`bs-${k}`] = () => makeText({
          text: st.uppercase ? LABELS[k].replace(/^Add an? /, '').toUpperCase() : LABELS[k].replace(/^Add an? /, '').replace(/^./, (c) => c.toUpperCase()),
          fontFamily: st.fontFamily, fontWeight: st.fontWeight, fontStyle: st.fontStyle, fill: st.color, charSpacing: st.charSpacing,
          size: (st.size * scale) / Math.min(W, H),
        });
      });
      (brand.logos || []).forEach((l) => { factories[`bl-${l.id}`] = () => makeImage(l.url, { name: l.name }); });
      drawer.innerHTML = `<h3>Brand kit</h3>
        <a class="btn block" href="/settings#brand" target="_blank" rel="noopener" style="margin-bottom:6px">Manage brand kit ↗</a>
        <p class="hint" style="color:#6b6f80;font-size:12px;margin:0 0 6px">Upload fonts and logos and set your text styles in Settings. <a href="#" id="brandRefresh">Refresh</a> after changing them.</p>
        <h4>Text styles</h4>
        ${Object.keys(LABELS).filter((k) => ts[k]).map((k) => `<button class="text-preset" data-f="bs-${k}" draggable="true" style="${styleCss(ts[k])}">${esc(LABELS[k])}</button>`).join('')}
        <h4>Logos</h4>
        ${(brand.logos || []).length ? `<div class="tiles">${brand.logos.map((l) => tile(`bl-${l.id}`, `<img src="${esc(T.src(l))}" alt="" loading="lazy" decoding="async" style="object-fit:contain">`, l.name)).join('')}</div>` : '<p class="hint" style="color:#6b6f80;font-size:13px">No logos yet. Add them in Settings → Brand kit.</p>'}
        <h4>Colours</h4>
        <div class="swatches" id="brandColors">${brand.colors.map((c) => `<button class="swatch" style="background:${c}" data-c="${c}" title="${c} — apply to selection"></button>`).join('') || '<span class="hint" style="font-size:12px;color:#6b6f80">No colours yet</span>'}</div>
        <div style="display:flex;gap:8px;margin-top:10px"><input type="color" id="brandColorNew" value="#7c3aed"><button class="btn" id="brandColorAdd">Add colour</button></div>
        <h4>Fonts</h4>
        <div id="brandFonts">${brand.fonts.map((f) => `<button class="text-preset" data-bf="${esc(f)}" style="font-family:'${esc(f)}';font-size:18px">${esc(f)}</button>`).join('') || '<p class="hint" style="color:#6b6f80;font-size:13px">No brand fonts yet.</p>'}</div>`;
      const saveBrand = async () => { brand = await api('/api/brand', { method: 'PUT', body: JSON.stringify({ ...brand, logos: (brand.logos || []).map((l) => l.id) }) }); DRAWERS.brand(); };
      $('#brandRefresh').onclick = async (e) => {
        e.preventDefault();
        [brand, uploads] = await Promise.all([api('/api/brand'), api('/api/uploads')]);
        await Promise.all(uploads.filter((u) => u.kind === 'font').map(registerUploadedFont));
        DRAWERS.brand();
        toast('Brand kit updated');
      };
      $('#brandColors').onclick = (e) => {
        const c = e.target.dataset.c;
        const o = active();
        if (!c) return;
        if (!o) return toast('Select something to colour it');
        (o.type === 'activeSelection' ? o.getObjects() : [o]).forEach((x) => { if (x.type === 'line' || x.customType === 'line') x.set('stroke', c); else x.set('fill', c); });
        canvas.requestRenderAll();
        canvas.fire('object:modified');
        renderProps();
      };
      $('#brandColorAdd').onclick = () => { const c = $('#brandColorNew').value; if (!brand.colors.includes(c)) brand.colors.push(c); saveBrand(); };
      $('#brandFonts').onclick = async (e) => {
        const f = e.target.dataset.bf;
        if (!f) return;
        const o = active();
        if (o && o.type === 'textbox') {
          await ensureFont(f, o.fontWeight, o.fontStyle);
          o.set('fontFamily', f);
          canvas.requestRenderAll();
          canvas.fire('object:modified');
          renderProps();
        } else addObject(await makeText({ text: f, fontFamily: f, size: 0.06 }));
      };
    },
    layers() {
      const objs = canvas.getObjects().slice().reverse();
      const sel = targets();
      const label = (o) => o.name || (o.type === 'textbox' || o.type === 'i-text' || o.type === 'text' ? (o.text || '').slice(0, 30) : o.type);
      const ico = (o) => (o.type === 'image' ? `<span class="ico" style="background-image:url('${esc(o.getSrc())}');background-size:cover"></span>`
        : `<span class="ico">${{ textbox: 'T', group: '▣', path: '✎', rect: '■', circle: '●', line: '—', polygon: '⬟', triangle: '▲', ellipse: '⬮' }[o.type] || '◆'}</span>`);
      drawer.innerHTML = `<h3>Layers</h3>${objs.length ? `<ul class="layers" id="layerList">${objs.map((o) => `<li data-id="${o.id}" draggable="true" class="${sel.includes(o) ? 'sel' : ''}">
        ${ico(o)}<span class="nm" title="Double-click to rename">${esc(label(o))}</span>
        <button data-l="vis" title="${o.visible ? 'Hide' : 'Show'}">${o.visible ? '👁' : '◌'}</button>
        <button data-l="lock" title="${o.locked ? 'Unlock' : 'Lock'}">${o.locked ? '🔒' : '🔓'}</button></li>`).join('')}</ul>`
        : '<p class="hint" style="color:#6b6f80">This page is empty. Add elements, text or images to see them here.</p>'}
        <p class="hint" style="color:#6b6f80;font-size:12px">Drag to reorder. Top of the list is the front.</p>`;
      const list = $('#layerList');
      if (!list) return;
      const byId = (id) => canvas.getObjects().find((o) => o.id === id);
      list.onclick = (e) => {
        const li = e.target.closest('li');
        if (!li) return;
        const o = byId(li.dataset.id);
        if (!o) return;
        const l = e.target.dataset.l;
        if (l === 'vis') { o.visible = !o.visible; o.selectable = o.visible; o.evented = o.visible; if (!o.visible) canvas.discardActiveObject(); }
        else if (l === 'lock') setLocked(o, !o.locked);
        else if (o.visible) canvas.setActiveObject(o);
        canvas.requestRenderAll();
        if (l) commit();
        DRAWERS.layers();
      };
      list.ondblclick = (e) => {
        const li = e.target.closest('li');
        const o = li && byId(li.dataset.id);
        if (!o) return;
        const n = prompt('Layer name', o.name || label(o));
        if (n !== null) { o.name = n; commit(); DRAWERS.layers(); }
      };
      let dragId = null;
      list.ondragstart = (e) => { dragId = e.target.closest('li').dataset.id; };
      list.ondragover = (e) => { e.preventDefault(); $$('li', list).forEach((x) => x.classList.remove('dragover')); const li = e.target.closest('li'); if (li) li.classList.add('dragover'); };
      list.ondrop = (e) => {
        e.preventDefault();
        const li = e.target.closest('li');
        if (!li || !dragId) return;
        const o = byId(dragId), target = byId(li.dataset.id);
        const all = canvas.getObjects();
        canvas.moveTo(o, all.indexOf(target) + (all.indexOf(o) < all.indexOf(target) ? 0 : 1));
        canvas.requestRenderAll();
        commit();
        DRAWERS.layers();
      };
    },
  };
  function renderDrawer() { if (DRAWERS[activeTab]) DRAWERS[activeTab](); }
  function highlightLayers() { if (activeTab === 'layers') DRAWERS.layers(); }

  // Tile click → add centred. Drag tile onto canvas → add at drop point.
  drawer.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      if (!confirm('Delete this upload? Designs using it will lose it.')) return;
      await api(`/api/uploads/${del.dataset.del}`, { method: 'DELETE' });
      uploads = uploads.filter((u) => u.id !== del.dataset.del);
      renderDrawer();
      return;
    }
    const fontBtn = e.target.closest('[data-font]');
    if (fontBtn) { addObject(await makeText({ text: fontBtn.dataset.font, fontFamily: fontBtn.dataset.font, size: 0.06 })); return; }
    const f = e.target.closest('[data-f]');
    if (f && factories[f.dataset.f]) {
      try { addObject(await factories[f.dataset.f]()); } catch (err) { toast(err.message); }
    }
  });
  let dragFactory = null, dragIsPhoto = false;
  drawer.addEventListener('dragstart', (e) => {
    const f = e.target.closest('[data-f]');
    dragFactory = f ? factories[f.dataset.f] : null;
    // Uploaded images and stock photos can be dropped on a page corner to fill the page.
    dragIsPhoto = !!(f && /^(u|p)-/.test(f.dataset.f));
    if (dragFactory) e.dataTransfer.setData('text/plain', 'layerly-element');
  });
  drawer.addEventListener('dragend', () => { dragFactory = null; dragIsPhoto = false; showFillHint(false); });

  // Scale an image to cover the whole page, cropping the overflow evenly, and put it at the top left.
  function fillPage(img) {
    const ow = img.origW || img.width, oh = img.origH || img.height;
    const s = Math.max(W / ow, H / oh);
    const cx = Math.max(0, (1 - W / (ow * s)) / 2), cy = Math.max(0, (1 - H / (oh * s)) / 2);
    img.set({ cropL: cx, cropR: cx, cropT: cy, cropB: cy, scaleX: s, scaleY: s, angle: 0 });
    applyCrop(img);
    img.set({ left: 0, top: 0, originX: 'left', originY: 'top' });
    img.setCoords();
  }
  // Is the pointer near one of the page's four corners?
  function inFillCorner(pt) {
    const r = Math.max(Math.min(W, H) * 0.15, 40 / zoom);
    return (pt.x < r || pt.x > W - r) && (pt.y < r || pt.y > H - r);
  }
  const fillHint = document.createElement('div');
  fillHint.className = 'fill-hint';
  fillHint.innerHTML = '<span>Drop to fill the page</span>';
  fillHint.hidden = true;
  $('#canvasHolder').appendChild(fillHint);
  function showFillHint(on) { if (fillHint.hidden === on) fillHint.hidden = !on; }

  const stage = $('#stage');
  stage.addEventListener('dragover', (e) => {
    e.preventDefault();
    showFillHint(!readOnly && dragIsPhoto && inFillCorner(canvas.getPointer(e)));
  });
  stage.addEventListener('dragleave', (e) => { if (!stage.contains(e.relatedTarget)) showFillHint(false); });
  stage.addEventListener('drop', async (e) => {
    e.preventDefault();
    showFillHint(false);
    if (readOnly) return;
    const pt = canvas.getPointer(e);
    if (dragFactory) {
      const f = dragFactory, fill = dragIsPhoto && inFillCorner(pt);
      dragFactory = null; dragIsPhoto = false;
      try {
        const obj = await f();
        if (!fill) { addObject(obj, pt); return; }
        obj.id = obj.id || uid();
        fillPage(obj);
        canvas.add(obj);
        canvas.setActiveObject(obj);
        canvas.requestRenderAll();
      } catch (err) { toast(err.message); }
      return;
    }
    if (e.dataTransfer.files.length) {
      const added = await uploadFiles(e.dataTransfer.files);
      for (const u of added.filter((x) => x.kind === 'image')) addObject(await makeImage(u.url, { name: u.name }), pt);
    }
  });

  // Older uploads get small previews made once, in the background.
  // Only the most recent images show at first, so the panels open quickly with a big library.
  const IMAGES_STEP = 15;
  let imagesShown = IMAGES_STEP;
  function moreImagesBtn(all) {
    const hidden = all.length - imagesShown;
    if (hidden <= 0) return '';
    return `<div class="more-images"><button class="btn block" data-more-images>Show ${Math.min(hidden, IMAGES_STEP)} more</button>
      ${hidden > IMAGES_STEP ? `<button class="btn ghost block" data-all-images>Show all ${all.length} images</button>` : ''}</div>`;
  }
  drawer.addEventListener('click', (e) => {
    const more = e.target.closest('[data-more-images], [data-all-images]');
    if (!more) return;
    const top = drawer.scrollTop;
    imagesShown = more.hasAttribute('data-all-images') ? Infinity : imagesShown + IMAGES_STEP;
    renderDrawer();
    drawer.scrollTop = top;
  });

  // Uploads without a preview get one made once, in the background (only those on show).
  function backfillThumbs() {
    const shown = uploads.filter((u) => u.kind === 'image').slice(0, imagesShown);
    T.backfill(shown, () => { if (activeTab === 'uploads' || activeTab === 'background') renderDrawer(); });
  }

  async function uploadFiles(fileList) {
    const files = [...fileList];
    if (!files.length) return [];
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    setStatus('Uploading…');
    try {
      const added = await api('/api/uploads', { method: 'POST', body: fd });
      if (added.length < files.length) toast('Some files were skipped (unsupported type or too large)');
      uploads = [...added, ...uploads];
      for (const u of added.filter((x) => x.kind === 'font')) await registerUploadedFont(u);
      await T.forUploads(added, files);
      if (activeTab === 'uploads' || activeTab === 'background') renderDrawer();
      setStatus(dirty ? 'Unsaved changes' : 'All changes saved');
      return added;
    } catch (e) {
      toast('Upload failed');
      setStatus('');
      return [];
    }
  }

  function setBackground(fill) {
    canvas.setBackgroundColor(fill, () => { canvas.requestRenderAll(); commit(); });
  }
  function setBackgroundImage(url) {
    fabric.Image.fromURL(url, (img) => {
      if (!img || !img.width) return toast('Could not load image');
      const s = Math.max(W / img.width, H / img.height);
      img.set({ scaleX: s, scaleY: s, originX: 'center', originY: 'center', left: W / 2, top: H / 2 });
      canvas.setBackgroundImage(img, () => { canvas.requestRenderAll(); commit(); if (activeTab === 'background') DRAWERS.background(); });
    }, { crossOrigin: 'anonymous' });
  }

  // ------------------------------------------------------------------ properties panel (right)
  const props = $('#props');
  const isText = (o) => o && ['textbox', 'i-text', 'text'].includes(o.type);
  const slider = (prop, min, max, step, val, fmt = (v) => v) => `<div class="slider"><input type="range" data-prop="${prop}" min="${min}" max="${max}" step="${step}" value="${val}"><span data-out="${prop}">${fmt(val)}</span></div>`;
  function swatchRow(prop) {
    const colors = [...new Set([...brand.colors, ...docColors()])].slice(0, 16);
    if (!colors.length) return '';
    return `<div class="swatches" style="margin-top:6px">${colors.map((c) => `<button class="swatch" style="background:${c};width:22px;height:22px" data-act="swatch" data-target="${prop}" data-color="${c}" title="${c}"></button>`).join('')}</div>`;
  }
  const colorRow = (prop, value, label) => `<div class="row"><input type="color" data-prop="${prop}" value="${toHex(value)}"><span style="font-size:13px;color:#6b6f80">${label}</span></div>`;

  function typeLabel(o) {
    if (!o) return 'Page';
    if (o.type === 'activeSelection') return `${o.getObjects().length} elements`;
    if (o.customType === 'chart') return 'Chart';
    if (o.customType === 'qr') return 'QR code';
    if (o.customType === 'icon') return 'Icon';
    if (o.customType === 'drawing') return 'Drawing';
    if (isText(o)) return 'Text';
    return { image: 'Image', group: 'Group', line: 'Line' }[o.type] || 'Shape';
  }

  function renderProps() {
    const o = active();
    if (!o) return renderPageProps();
    const multi = o.type === 'activeSelection';
    let h = `<h3>${typeLabel(o)}<span>
      <button class="btn ghost icon" data-act="duplicate" title="Duplicate (Ctrl+D)">⧉</button>
      ${multi ? '' : `<button class="btn ghost icon" data-act="lock" title="${o.locked ? 'Unlock' : 'Lock'}">${o.locked ? '🔒' : '🔓'}</button>`}
      <button class="btn ghost icon danger" data-act="delete" title="Delete (Del)">🗑</button></span></h3>`;

    if (multi) {
      h += `<div class="group"><div class="label">Selection</div><button class="btn block" data-act="group">Group elements (Ctrl+G)</button></div>
        <div class="group"><div class="label">Align elements</div>${alignButtons('alignobj')}
        <div class="row" style="margin-top:6px"><button class="btn" style="flex:1" data-act="distribute" data-v="h">Distribute ↔</button><button class="btn" style="flex:1" data-act="distribute" data-v="v">Distribute ↕</button></div></div>
        <div class="group"><div class="label">Colour (all)</div>${colorRow('fill', o.getObjects()[0].fill, 'Fill')}</div>
        <div class="group"><div class="label">Transparency</div>${slider('opacity', 0, 1, 0.01, round(o.getObjects()[0].opacity ?? 1, 2), (v) => `${Math.round(v * 100)}%`)}</div>`;
      props.innerHTML = h;
      return;
    }

    if (o.locked) {
      h += '<p class="hint">This element is locked. Unlock it to make changes.</p>';
      props.innerHTML = h;
      return;
    }

    if (isText(o)) h += textProps(o);
    else if (o.type === 'image') h += imageProps(o);
    else if (o.customType === 'chart') h += chartProps(o);
    else if (o.customType === 'qr') h += `<div class="group"><div class="label">QR code</div><input type="text" data-prop="qrText" value="${esc(o.qrText)}" style="width:100%;margin-bottom:6px">${colorRow('qrColor', o.qrColor, 'Code colour')}</div>`;
    else if (o.type === 'group') h += `<div class="group"><div class="label">Group</div><button class="btn block" data-act="ungroup">Ungroup (Ctrl+Shift+G)</button></div>
      <div class="group"><div class="label">Colour (all)</div>${colorRow('fill', o.getObjects()[0] && o.getObjects()[0].fill, 'Fill')}</div>`;
    else if (o.customType === 'icon' || o.customType === 'drawing' || o.type === 'line' || o.type === 'polyline') h += strokeProps(o);
    else h += shapeProps(o);

    h += `<div class="group"><div class="label">Transparency</div>${slider('opacity', 0, 1, 0.01, round(o.opacity ?? 1, 2), (v) => `${Math.round(v * 100)}%`)}</div>`;
    h += shadowProps(o);
    h += `<div class="group"><div class="label">Position on page</div>${alignButtons('align')}</div>
      <div class="group"><div class="label">Layer</div><div class="row">
        <button class="btn icon" data-act="layer" data-v="front" title="Bring to front">⤒</button><button class="btn icon" data-act="layer" data-v="forward" title="Bring forward">↑</button>
        <button class="btn icon" data-act="layer" data-v="backward" title="Send backward">↓</button><button class="btn icon" data-act="layer" data-v="back" title="Send to back">⤓</button></div>
        <div class="row"><button class="btn icon" data-act="flip" data-v="X" title="Flip horizontal">⇋ Flip H</button><button class="btn icon" data-act="flip" data-v="Y" title="Flip vertical">⇵ Flip V</button></div></div>
      <div class="group"><div class="label">Size &amp; position</div><div class="grid2">
        <label>X <input type="number" data-pos="x"></label><label>Y <input type="number" data-pos="y"></label>
        <label>W <input type="number" data-pos="w" min="1"></label><label>H <input type="number" data-pos="h" min="1"></label>
        <label>↻ <input type="number" data-pos="angle"></label></div></div>`;
    props.innerHTML = h;
    updatePosFields();
  }
  const alignButtons = (act) => `<div class="grid2" style="grid-template-columns:repeat(3,1fr)">
    ${[['left', '⇤ Left'], ['hcenter', '↔ Centre'], ['right', 'Right ⇥'], ['top', '⤒ Top'], ['vcenter', '↕ Middle'], ['bottom', 'Bottom ⤓']].map(([v, l]) => `<button class="btn" style="padding:6px 4px;font-size:12px" data-act="${act}" data-v="${v}">${l}</button>`).join('')}</div>`;

  function fillProps(o) {
    const grad = o.fill && typeof o.fill === 'object' && o.fill.colorStops;
    const gc = o.gradColors || (grad ? o.fill.colorStops.map((s) => s.color) : [toHex(o.fill), '#06b6d4']);
    return `<div class="group"><div class="label">Fill <select data-prop="fillType" style="font-size:12px;padding:2px 4px"><option value="solid" ${grad ? '' : 'selected'}>Solid</option><option value="gradient" ${grad ? 'selected' : ''}>Gradient</option><option value="none" ${!o.fill ? 'selected' : ''}>None</option></select></div>
      ${grad ? `<div class="row"><input type="color" data-prop="grad0" value="${toHex(gc[0])}"><span>→</span><input type="color" data-prop="grad1" value="${toHex(gc[1])}"></div>
        <div class="label" style="font-weight:400">Angle</div>${slider('gradAngle', 0, 360, 5, o.gradAngle ?? 135, (v) => `${v}°`)}`
        : `${colorRow('fill', o.fill, 'Colour')}${swatchRow('fill')}`}</div>`;
  }
  function shapeProps(o) {
    let h = fillProps(o);
    h += `<div class="group"><div class="label">Border</div>${colorRow('stroke', o.stroke || '#000000', 'Border colour')}
      <div class="label" style="font-weight:400">Weight</div>${slider('strokeWidth', 0, Math.round(Math.min(W, H) / 20), 1, round(o.strokeWidth || 0), (v) => `${v}`)}
      <select data-prop="dash" style="width:100%;margin-top:4px"><option value="solid">Solid</option><option value="dashed" ${o.strokeDashArray && o.strokeDashArray[0] > 2 ? 'selected' : ''}>Dashed</option><option value="dotted" ${o.strokeDashArray && o.strokeDashArray[0] <= 2 ? 'selected' : ''}>Dotted</option></select></div>`;
    if (o.type === 'rect') h += `<div class="group"><div class="label">Corner rounding</div>${slider('cornerR', 0, Math.round(Math.min(o.width, o.height) / 2), 1, round(o.rx || 0), (v) => `${v}`)}</div>`;
    return h;
  }
  function strokeProps(o) {
    return `<div class="group"><div class="label">Colour</div>${colorRow('stroke', o.stroke, 'Colour')}${swatchRow('stroke')}
      <div class="label" style="font-weight:400;margin-top:8px">Weight</div>${slider('strokeWidth', 0.5, o.customType === 'icon' ? 6 : Math.round(Math.min(W, H) / 15), 0.5, round(o.strokeWidth || 1, 1))}
      ${o.type === 'line' ? `<select data-prop="dash" style="width:100%;margin-top:4px"><option value="solid">Solid</option><option value="dashed" ${o.strokeDashArray && o.strokeDashArray[0] > 2 ? 'selected' : ''}>Dashed</option><option value="dotted" ${o.strokeDashArray && o.strokeDashArray[0] <= 2 ? 'selected' : ''}>Dotted</option></select>` : ''}</div>`;
  }
  function textProps(o) {
    const fs = round(o.fontSize);
    return `<div class="group"><div class="label">Font</div>
      <div class="row"><select data-prop="fontFamily">${fontOptions(o.fontFamily)}</select></div>
      <div class="row"><input type="number" data-prop="fontSize" value="${fs}" min="4" max="2000" title="Font size" style="flex:0 0 68px;width:68px">
        <button class="btn icon ${o.fontWeight >= 600 || o.fontWeight === 'bold' ? 'active' : ''}" data-act="bold" title="Bold (Ctrl+B)"><b>B</b></button>
        <button class="btn icon ${o.fontStyle === 'italic' ? 'active' : ''}" data-act="italic" title="Italic (Ctrl+I)"><i>I</i></button>
        <button class="btn icon ${o.underline ? 'active' : ''}" data-act="underline" title="Underline (Ctrl+U)"><u>U</u></button>
        <button class="btn icon ${o.linethrough ? 'active' : ''}" data-act="strike" title="Strikethrough"><s>S</s></button></div>
      <div class="row">${['left', 'center', 'right', 'justify'].map((a) => `<button class="btn icon ${o.textAlign === a ? 'active' : ''}" data-act="talign" data-v="${a}" title="Align ${a}">${{ left: '⫷', center: '≡', right: '⫸', justify: '☰' }[a]}</button>`).join('')}</div>
      <div class="row"><button class="btn icon" data-act="case" data-v="upper">AA</button><button class="btn icon" data-act="case" data-v="lower">aa</button><button class="btn icon" data-act="case" data-v="title">Aa</button>
        <button class="btn icon" data-act="list" title="Bulleted list">• ≡</button></div></div>
      ${fillProps(o)}
      <div class="group"><div class="label">Spacing</div>
        <div class="label" style="font-weight:400">Letter spacing</div>${slider('charSpacing', -200, 1000, 10, o.charSpacing || 0)}
        <div class="label" style="font-weight:400">Line height</div>${slider('lineHeight', 0.5, 3, 0.05, round(o.lineHeight || 1.16, 2))}</div>
      <div class="group"><div class="label">Effects</div><div class="effects">${EFFECTS.map((e) => `<button data-act="effect" data-v="${e}" class="${(o.effect || 'none') === e ? 'active' : ''}">${e[0].toUpperCase()}${e.slice(1)}</button>`).join('')}</div></div>`;
  }
  function imageProps(o) {
    const v = { ...FILTER_DEFAULTS, ...(o.filterVals || {}) };
    const pct = (x) => `${Math.round(x * 100)}`;
    return `<div class="group"><div class="label">Filters</div><div class="effects">${Object.keys(FILTER_PRESETS).map((n) => `<button data-act="filterPreset" data-v="${n}">${n}</button>`).join('')}</div></div>
      <div class="group"><div class="label">Adjust <button class="btn ghost" style="padding:0 4px;font-size:11px" data-act="filterReset">Reset</button></div>
        ${[['brightness', 'Brightness'], ['contrast', 'Contrast'], ['saturation', 'Saturation'], ['vibrance', 'Vibrance'], ['hue', 'Hue']].map(([k, l]) => `<div class="label" style="font-weight:400">${l}</div>${slider(`f_${k}`, -1, 1, 0.01, v[k], pct)}`).join('')}
        <div class="label" style="font-weight:400">Blur</div>${slider('f_blur', 0, 1, 0.01, v.blur, pct)}
        <div class="label" style="font-weight:400">Grain</div>${slider('f_noise', 0, 400, 5, v.noise)}
        <div class="label" style="font-weight:400">Pixelate</div>${slider('f_pixelate', 0, 40, 1, v.pixelate)}
        <div class="row" style="margin-top:6px"><button class="btn icon ${v.grayscale ? 'active' : ''}" data-act="ftoggle" data-v="grayscale">B&amp;W</button><button class="btn icon ${v.sepia ? 'active' : ''}" data-act="ftoggle" data-v="sepia">Sepia</button><button class="btn icon ${v.invert ? 'active' : ''}" data-act="ftoggle" data-v="invert">Invert</button></div></div>
      <div class="group"><div class="label">Crop</div>
        <button class="btn block" data-act="cropMode" style="margin-bottom:6px" title="Or double-click the image">Adjust crop…</button>
        ${[['cropL', 'Left'], ['cropR', 'Right'], ['cropT', 'Top'], ['cropB', 'Bottom']].map(([k, l]) => `<div class="label" style="font-weight:400">${l}</div>${slider(k, 0, 0.45, 0.01, o[k] || 0, pct)}`).join('')}</div>
      <div class="group"><div class="label">Shape mask</div><div class="effects">${['none', 'rounded', 'circle'].map((m) => `<button data-act="mask" data-v="${m}" class="${(o.mask || 'none') === m ? 'active' : ''}">${m[0].toUpperCase()}${m.slice(1)}</button>`).join('')}</div>
        ${o.mask === 'rounded' ? `<div class="label" style="font-weight:400;margin-top:6px">Corner radius</div>${slider('maskRadius', 0, Math.round(Math.min(o.getScaledWidth(), o.getScaledHeight()) / 2), 1, round(o.maskRadius ?? Math.min(o.getScaledWidth(), o.getScaledHeight()) * 0.08))}` : ''}</div>
      <div class="group"><div class="label">Image</div>
        <button class="btn block" data-act="replaceImg" style="margin-bottom:6px">Replace image…</button>
        <button class="btn block" data-act="setBg">Set as background</button>
        <input type="file" id="replaceInput" accept="image/*" hidden></div>
      <div class="group"><div class="label">Border</div>${colorRow('stroke', o.stroke || '#000000', 'Border colour')}${slider('strokeWidth', 0, Math.round(Math.min(o.width, o.height) / 10), 1, round(o.strokeWidth || 0))}</div>`;
  }
  function chartProps(o) {
    return `<div class="group"><div class="label">Chart type</div><div class="effects">${['bar', 'line', 'pie', 'donut'].map((t) => `<button data-act="chartType" data-v="${t}" class="${o.chartType === t ? 'active' : ''}">${t[0].toUpperCase()}${t.slice(1)}</button>`).join('')}</div></div>
      <div class="group"><div class="label">Data (label, value)</div><textarea id="chartEdit" rows="7" style="width:100%">${esc(o.chartData)}</textarea>
      <button class="btn primary block" data-act="chartUpdate" style="margin-top:6px">Update chart</button></div>
      <div class="group"><div class="label">Ungroup</div><button class="btn block" data-act="ungroup">Ungroup to edit pieces</button></div>`;
  }
  function shadowProps(o) {
    const s = o.shadow;
    return `<div class="group"><div class="label">Shadow <label style="font-weight:400"><input type="checkbox" data-prop="shadowOn" ${s ? 'checked' : ''}> On</label></div>
      ${s ? `${colorRow('shadowColor', s.color, 'Shadow colour')}
        <div class="label" style="font-weight:400">Blur</div>${slider('shadowBlur', 0, 200, 1, round(s.blur))}
        <div class="label" style="font-weight:400">Offset X</div>${slider('shadowX', -100, 100, 1, round(s.offsetX))}
        <div class="label" style="font-weight:400">Offset Y</div>${slider('shadowY', -100, 100, 1, round(s.offsetY))}` : ''}</div>`;
  }
  function renderPageProps() {
    const bg = canvas.backgroundColor;
    props.innerHTML = `<h3>Page ${current + 1} of ${pages.length}</h3>
      <div class="group"><div class="label">Background</div>
        <div class="row"><input type="color" data-prop="pageBg" value="${toHex(bg)}"><span style="font-size:13px;color:#6b6f80">${typeof bg === 'object' && bg ? 'Gradient' : 'Colour'}</span>
        <button class="btn" style="margin-left:auto" data-act="openTab" data-v="background">More…</button></div></div>
      <div class="group"><div class="label">Page</div>
        <div class="row"><button class="btn" style="flex:1" data-act="pageDup">Duplicate</button><button class="btn danger" style="flex:1" data-act="pageDel">Delete</button></div>
        <div class="row"><button class="btn" style="flex:1" data-act="pageMove" data-v="-1" ${current === 0 ? 'disabled' : ''}>← Move</button><button class="btn" style="flex:1" data-act="pageMove" data-v="1" ${current === pages.length - 1 ? 'disabled' : ''}>Move →</button></div></div>
      <div class="group"><div class="label">Design size</div><div class="hint">${W} × ${H} px</div><button class="btn block" style="margin-top:6px" data-act="resize">Resize design…</button></div>
      <div class="group"><div class="label">Keyboard shortcuts</div><div class="kbd">
        <b>T</b><span>Add text</span><b>R / C / L</b><span>Rectangle / circle / line</span>
        <b>Ctrl+Z / Ctrl+Shift+Z</b><span>Undo / redo</span><b>Ctrl+C / V / D</b><span>Copy / paste / duplicate</span>
        <b>Ctrl+G / Shift+G</b><span>Group / ungroup</span><b>Ctrl+A</b><span>Select all</span><b>Del</b><span>Delete</span>
        <b>Arrows</b><span>Nudge (Shift = 10px)</span><b>Ctrl+] / [</b><span>Forward / backward</span>
        <b>Ctrl+scroll</b><span>Zoom</span><b>Alt+drag</b><span>Move without snapping</span><b>Shift+rotate</b><span>Snap to 15°</span></div></div>`;
  }

  function updatePosFields() {
    const o = active();
    if (!o || o.type === 'activeSelection') return;
    const b = o.getBoundingRect(true, true);
    const vals = { x: round(b.left), y: round(b.top), w: round(o.getScaledWidth()), h: round(o.getScaledHeight()), angle: round(o.angle || 0) };
    for (const [k, v] of Object.entries(vals)) {
      const el = props.querySelector(`[data-pos="${k}"]`);
      if (el && document.activeElement !== el) el.value = v;
    }
  }

  // Apply a property change to the active object(s). Returns true if the panel needs re-rendering.
  async function setProp(prop, value, el) {
    const objs = targets();
    const o = active();
    const textApply = (t, key, val) => {
      if (t.isEditing && t.selectionStart !== t.selectionEnd) t.setSelectionStyles({ [key]: val });
      else { t.set(key, val); if (t.removeStyle) t.removeStyle(key); }
      t.initDimensions && t.initDimensions();
    };
    const fillAll = (obj, val) => {
      if (obj.type === 'group' || obj.type === 'activeSelection') obj.getObjects().forEach((c) => fillAll(c, val));
      else if (obj.customType === 'icon' || obj.customType === 'drawing' || obj.type === 'line') obj.set('stroke', val);
      else if (isText(obj)) textApply(obj, 'fill', val);
      else if (obj.fill !== '' && obj.fill !== null) obj.set('fill', val);
      else if (obj.stroke) obj.set('stroke', val);
      obj.dirty = true;
    };
    switch (prop) {
      case 'pageBg': setBackground(value); return false;
      case 'opacity': objs.forEach((x) => x.set('opacity', +value)); break;
      case 'fill': objs.forEach((x) => { fillAll(x, value); x.gradColors = null; }); if (o.type === 'group') o.dirty = true; break;
      case 'fillType':
        objs.forEach((x) => {
          if (value === 'none') x.set('fill', '');
          else if (value === 'solid') x.set('fill', toHex(x.gradColors ? x.gradColors[0] : x.fill) || '#7c3aed');
          else { x.gradColors = [toHex(x.fill), '#06b6d4']; x.gradAngle = x.gradAngle ?? 135; x.set('fill', linearGradient(x.gradColors[0], x.gradColors[1], x.gradAngle)); }
        });
        canvas.requestRenderAll();
        return true;
      case 'grad0': case 'grad1': case 'gradAngle':
        objs.forEach((x) => {
          const gc = x.gradColors || [toHex(x.fill), '#06b6d4'];
          if (prop === 'grad0') gc[0] = value;
          if (prop === 'grad1') gc[1] = value;
          if (prop === 'gradAngle') x.gradAngle = +value;
          x.gradColors = gc;
          x.set('fill', linearGradient(gc[0], gc[1], x.gradAngle ?? 135));
        });
        break;
      case 'stroke': objs.forEach((x) => x.set('stroke', value)); break;
      case 'strokeWidth': objs.forEach((x) => { x.set('strokeWidth', +value); if (!x.stroke && +value > 0) x.set('stroke', '#000000'); }); break;
      case 'dash': objs.forEach((x) => { const sw = Math.max(1, x.strokeWidth || 1); x.set('strokeDashArray', value === 'dashed' ? [sw * 3, sw * 2] : value === 'dotted' ? [0.01, sw * 2] : null); x.set('strokeLineCap', value === 'dotted' ? 'round' : 'butt'); }); break;
      case 'cornerR': objs.forEach((x) => x.set({ rx: +value, ry: +value, cornerR: +value })); break;
      case 'fontFamily':
        await ensureFont(value, o.fontWeight, o.fontStyle);
        await ensureFont(value, 700, 'normal');
        objs.forEach((x) => isText(x) && textApply(x, 'fontFamily', value));
        break;
      case 'fontSize': objs.forEach((x) => isText(x) && textApply(x, 'fontSize', clamp(+value, 1, 4000))); break;
      case 'charSpacing': objs.forEach((x) => isText(x) && textApply(x, 'charSpacing', +value)); break;
      case 'lineHeight': objs.forEach((x) => isText(x) && x.set('lineHeight', +value)); break;
      case 'shadowOn':
        objs.forEach((x) => { x.shadow = value ? new fabric.Shadow({ color: 'rgba(0,0,0,0.35)', blur: 20, offsetX: 8, offsetY: 8 }) : null; x.dirty = true; });
        canvas.requestRenderAll();
        return true;
      case 'shadowColor': case 'shadowBlur': case 'shadowX': case 'shadowY':
        objs.forEach((x) => {
          if (!x.shadow) return;
          const key = { shadowColor: 'color', shadowBlur: 'blur', shadowX: 'offsetX', shadowY: 'offsetY' }[prop];
          x.shadow[key] = key === 'color' ? value : +value;
          x.dirty = true;
        });
        break;
      case 'cropL': case 'cropR': case 'cropT': case 'cropB':
        o[prop] = +value;
        applyCrop(o);
        break;
      case 'maskRadius': o.maskRadius = +value; applyMask(o); break;
      case 'qrText': case 'qrColor': {
        const text = prop === 'qrText' ? value : o.qrText;
        const color = prop === 'qrColor' ? value : o.qrColor;
        if (el && el.type === 'text' && prop === 'qrText') { if (!value.trim()) return false; }
        replaceGroup(o, makeQR(text, color));
        return false;
      }
      default:
        if (prop.startsWith('f_')) {
          const k = prop.slice(2);
          o.filterVals = { ...FILTER_DEFAULTS, ...(o.filterVals || {}), [k]: +value };
          applyImageFilters(o);
        }
    }
    objs.forEach((x) => { x.dirty = true; x.setCoords(); });
    canvas.requestRenderAll();
    return false;
  }

  props.addEventListener('input', async (e) => {
    const el = e.target;
    const prop = el.dataset.prop;
    if (!prop || el.type === 'checkbox' || el.tagName === 'SELECT' || prop === 'qrText' || prop === 'qrColor') return;
    const out = props.querySelector(`[data-out="${prop}"]`);
    if (out) {
      const v = +el.value;
      out.textContent = ['opacity', 'cropL', 'cropR', 'cropT', 'cropB'].includes(prop) || /^f_(brightness|contrast|saturation|vibrance|hue|blur)$/.test(prop) ? `${Math.round(v * 100)}${prop === 'opacity' ? '%' : ''}` : prop === 'gradAngle' ? `${v}°` : el.value;
    }
    if (el.type === 'number' && prop === 'fontSize') return; // applied on change
    await setProp(prop, el.value, el);
  });
  props.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.dataset.pos) return applyPos(el.dataset.pos, +el.value);
    const prop = el.dataset.prop;
    if (!prop) return;
    if (el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'number' || prop === 'qrText' || prop === 'qrColor') {
      const rerender = await setProp(prop, el.type === 'checkbox' ? el.checked : el.value, el);
      if (rerender) renderProps();
    }
    if (prop !== 'pageBg') commit();
  });
  function applyPos(k, v) {
    const o = active();
    if (!o || Number.isNaN(v)) return;
    const b = o.getBoundingRect(true, true);
    if (k === 'x') o.left += v - b.left;
    if (k === 'y') o.top += v - b.top;
    if (k === 'w' && v > 0) { if (isText(o)) o.set('width', v / o.scaleX); else o.set('scaleX', v / o.width); }
    if (k === 'h' && v > 0 && !isText(o)) o.set('scaleY', v / o.height);
    if (k === 'angle') o.rotate(v);
    o.setCoords();
    canvas.requestRenderAll();
    commit();
    updatePosFields();
  }

  props.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, v = b.dataset.v;
    const o = active();
    const texts = targets().filter(isText);
    const toggleText = (key, on, off) => {
      texts.forEach((t) => {
        const cur = t.isEditing && t.selectionStart !== t.selectionEnd ? (t.getSelectionStyles()[0] || {})[key] ?? t[key] : t[key];
        const isOn = key === 'fontWeight' ? (cur === 'bold' || cur >= 600) : cur === on;
        const val = isOn ? off : on;
        if (t.isEditing && t.selectionStart !== t.selectionEnd) t.setSelectionStyles({ [key]: val });
        else { t.set(key, val); t.removeStyle && t.removeStyle(key); }
        t.initDimensions();
      });
    };
    switch (act) {
      case 'duplicate': duplicate(); break;
      case 'delete': removeSelected(); break;
      case 'lock': setLocked(o, !o.locked); canvas.requestRenderAll(); commit(); renderProps(); break;
      case 'group': group(); break;
      case 'ungroup': ungroup(); break;
      case 'align': alignToPage(v); break;
      case 'alignobj': alignObjects(v); break;
      case 'distribute': distribute(v); break;
      case 'layer': layer(v); break;
      case 'flip': o.set(`flip${v}`, !o[`flip${v}`]); canvas.requestRenderAll(); commit(); break;
      case 'swatch': {
        await setProp(b.dataset.target, b.dataset.color);
        const inp = props.querySelector(`input[data-prop="${b.dataset.target}"]`);
        if (inp) inp.value = toHex(b.dataset.color);
        commit();
        break;
      }
      case 'bold':
        if (texts[0]) { await ensureFont(texts[0].fontFamily, 700, texts[0].fontStyle); }
        toggleText('fontWeight', 700, 400); break;
      case 'italic':
        if (texts[0]) { await ensureFont(texts[0].fontFamily, texts[0].fontWeight, 'italic'); }
        toggleText('fontStyle', 'italic', 'normal'); break;
      case 'underline': toggleText('underline', true, false); break;
      case 'strike': toggleText('linethrough', true, false); break;
      case 'talign': texts.forEach((t) => t.set('textAlign', v)); break;
      case 'case':
        texts.forEach((t) => {
          const f = { upper: (s) => s.toUpperCase(), lower: (s) => s.toLowerCase(), title: (s) => s.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()) }[v];
          t.set('text', f(t.text));
          t.initDimensions();
        });
        break;
      case 'list':
        texts.forEach((t) => {
          const lines = t.text.split('\n');
          const all = lines.every((l) => l.startsWith('• '));
          t.set('text', lines.map((l) => (all ? l.replace(/^• /, '') : `• ${l}`)).join('\n'));
          t.initDimensions();
        });
        break;
      case 'effect': texts.forEach((t) => applyEffect(t, v)); break;
      case 'filterPreset': o.filterVals = { ...FILTER_DEFAULTS, ...FILTER_PRESETS[v] }; applyImageFilters(o); break;
      case 'filterReset': o.filterVals = { ...FILTER_DEFAULTS }; applyImageFilters(o); break;
      case 'ftoggle': o.filterVals = { ...FILTER_DEFAULTS, ...(o.filterVals || {}) }; o.filterVals[v] = !o.filterVals[v]; applyImageFilters(o); break;
      case 'mask': o.mask = v; if (v === 'rounded' && o.maskRadius == null) o.maskRadius = Math.min(o.getScaledWidth(), o.getScaledHeight()) * 0.08; applyMask(o); break;
      case 'replaceImg': {
        const input = $('#replaceInput');
        input.onchange = async () => {
          const [u] = await uploadFiles(input.files);
          if (!u || u.kind !== 'image') return;
          const w = o.getScaledWidth();
          o.setSrc(u.url, () => {
            o.set({ origW: o.width, origH: o.height, cropL: 0, cropR: 0, cropT: 0, cropB: 0, cropX: 0, cropY: 0, name: u.name });
            o.scaleToWidth(w);
            applyMask(o);
            applyImageFilters(o);
            canvas.requestRenderAll();
            commit();
            renderProps();
          }, { crossOrigin: 'anonymous' });
        };
        input.click();
        return;
      }
      case 'setBg': setBackgroundImage(o.getSrc()); canvas.remove(o); break;
      case 'cropMode': startCrop(o); return;
      case 'chartType': replaceGroup(o, makeChart(v, o.chartData, o.chartColors || CHART_COLORS)); return;
      case 'chartUpdate': replaceGroup(o, makeChart(o.chartType, $('#chartEdit').value, o.chartColors || CHART_COLORS)); return;
      case 'pageDup': duplicatePage(); return;
      case 'pageDel': if (confirm('Delete this page?')) deletePage(); return;
      case 'pageMove': movePage(current, current + +v); renderProps(); return;
      case 'resize': openResize(); return;
      case 'openTab': $(`#rail [data-tab="${v}"]`).click(); return;
      default: return;
    }
    canvas.requestRenderAll();
    commit();
    if (['bold', 'italic', 'underline', 'strike', 'talign', 'effect', 'ftoggle', 'mask', 'filterPreset', 'filterReset'].includes(act)) renderProps();
  });

  // ------------------------------------------------------------------ resize / magic resize
  function scalePageJSON(json, nw, nh, scaleContent) {
    const j = JSON.parse(JSON.stringify(json || blankPage()));
    const s = Math.min(nw / W, nh / H);
    const dx = (nw - W * s) / 2, dy = (nh - H * s) / 2;
    if (scaleContent) {
      (j.objects || []).forEach((o) => {
        o.left = o.left * s + dx;
        o.top = o.top * s + dy;
        o.scaleX = (o.scaleX || 1) * s;
        o.scaleY = (o.scaleY || 1) * s;
      });
    }
    if (j.background && typeof j.background === 'object' && j.background.coords && j.background.gradientUnits !== 'percentage') {
      const c = j.background.coords;
      j.background.coords = { ...c, x1: (c.x1 * nw) / W, x2: (c.x2 * nw) / W, y1: (c.y1 * nh) / H, y2: (c.y2 * nh) / H };
    }
    if (j.backgroundImage) {
      const bi = j.backgroundImage;
      const k = Math.max(nw / bi.width, nh / bi.height);
      Object.assign(bi, { scaleX: k, scaleY: k, originX: 'center', originY: 'center', left: nw / 2, top: nh / 2 });
    }
    return j;
  }
  function openResize() {
    const { back, close } = modal(`<h3>Resize design</h3>
      <label>Preset</label><select id="rzPreset" style="width:100%;margin-bottom:12px"><option value="">Custom</option>${P.SIZES.map((s) => `<option value="${s.w}x${s.h}">${esc(s.name)} — ${s.w}×${s.h}</option>`).join('')}</select>
      <div class="row"><div><label>Width</label><input type="number" id="rzW" value="${W}" min="1" max="10000"></div><div><label>Height</label><input type="number" id="rzH" value="${H}" min="1" max="10000"></div></div>
      <label style="display:flex;gap:6px;align-items:center;color:#1b1d26"><input type="checkbox" id="rzScale" checked> Scale content to fit the new size</label>
      <label style="display:flex;gap:6px;align-items:center;color:#1b1d26;margin-top:6px"><input type="checkbox" id="rzCopy"> Create a resized copy (keep this design as is)</label>
      <div class="actions"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>Resize</button></div>`, async (e, closeFn, root) => {
      if (e.target.matches('[data-x]')) closeFn();
      if (!e.target.matches('[data-ok]')) return;
      const nw = clamp(+root.querySelector('#rzW').value, 1, 10000), nh = clamp(+root.querySelector('#rzH').value, 1, 10000);
      const scaleContent = root.querySelector('#rzScale').checked;
      const copy = root.querySelector('#rzCopy').checked;
      saveCurrentPage();
      const newPages = pages.map((p) => scalePageJSON(p, nw, nh, scaleContent));
      closeFn();
      if (copy) {
        await save();
        const d = await api('/api/designs', { method: 'POST', body: JSON.stringify({ name: `${design.name} (${nw}×${nh})`, width: nw, height: nh, pages: newPages }) });
        window.open(`/editor/${d.id}`, '_blank');
        return;
      }
      pages = newPages;
      W = nw; H = nh;
      design.width = W; design.height = H;
      history = [];
      pageThumbs = [];
      fitZoom();
      await loadPage(current);
      canvas.renderAll();
      renderPages();
      renderProps();
      renderDrawer();
      markDirty();
      generateAllThumbs();
    });
    back.querySelector('#rzPreset').onchange = (e) => {
      if (!e.target.value) return;
      const [w, h] = e.target.value.split('x');
      back.querySelector('#rzW').value = w;
      back.querySelector('#rzH').value = h;
    };
    void close;
  }
  $('#resizeBtn').onclick = openResize;

  // ------------------------------------------------------------------ export
  const exportMenu = $('#exportMenu');
  $('#exportBtn').onclick = (e) => { e.stopPropagation(); exportMenu.hidden = !exportMenu.hidden; };
  exportMenu.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => { exportMenu.hidden = true; closeContextMenu(); });

  function download(href, filename) {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  const safeName = () => (design.name || 'design').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'design';
  const dataURLtoBlob = async (url) => (await fetch(url)).blob();

  // WEBP is the default download format. Browsers that can't encode it (e.g. Safari) start on PNG instead.
  const DEFAULT_FORMAT = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    return c.toDataURL('image/webp').startsWith('data:image/webp') ? 'webp' : 'png';
  })();
  $('#exFormat').value = DEFAULT_FORMAT;
  $('#quickDlBtn').title = `Download ${DEFAULT_FORMAT.toUpperCase()} at original size (all pages)`;

  // "Download Options" uses the choices in its menu; "Download Now" always uses the defaults.
  $('#exGo').onclick = () => runExport({
    fmt: $('#exFormat').value, scale: +$('#exScale').value, transparent: $('#exTransparent').checked, which: $('#exPages').value,
  });
  $('#quickDlBtn').onclick = () => runExport({ fmt: DEFAULT_FORMAT, scale: 1, transparent: false, which: 'all' });

  async function runExport({ fmt, scale, transparent: wantTransparent, which }) {
    const transparent = wantTransparent && (fmt === 'png' || fmt === 'webp');
    saveCurrentPage();
    const idx = which === 'current' ? [current] : pages.map((_, i) => i);
    exportMenu.hidden = true;
    const base = safeName();
    toast('Preparing download…', 1500);
    try {
      if (fmt === 'json') {
        const blob = new Blob([JSON.stringify({ layerly: 1, name: design.name, width: W, height: H, pages })], { type: 'application/json' });
        download(URL.createObjectURL(blob), `${base}.layerly.json`);
        return;
      }
      if (fmt === 'pdf') {
        await loadScript('/vendor/jspdf.umd.min.js');
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ orientation: W > H ? 'l' : 'p', unit: 'px', format: [W, H], hotfixes: ['px_scaling'], compress: true });
        for (let n = 0; n < idx.length; n++) {
          if (n > 0) pdf.addPage([W, H], W > H ? 'l' : 'p');
          const url = await renderPage(pageJSON(idx[n]), { format: 'jpeg', quality: 0.95, multiplier: Math.max(scale, 1) });
          pdf.addImage(url, 'JPEG', 0, 0, W, H, undefined, 'FAST');
        }
        pdf.save(`${base}.pdf`);
        return;
      }
      const files = [];
      for (const i of idx) {
        const json = pageJSON(i);
        if (fmt === 'svg') {
          const svg = await withStaticCanvas(json, (sc) => sc.toSVG({ width: W * scale, height: H * scale, viewBox: { x: 0, y: 0, width: W, height: H } }));
          files.push({ name: `${base}-${i + 1}.svg`, blob: new Blob([svg], { type: 'image/svg+xml' }) });
        } else {
          const url = await renderPage(json, { format: fmt, quality: 0.92, multiplier: scale, transparent });
          // Browsers that can't encode WEBP (e.g. Safari) silently return a PNG instead.
          if (fmt === 'webp' && !url.startsWith('data:image/webp')) {
            throw new Error('this browser can’t save WEBP images. Try Chrome, Edge or Firefox, or choose PNG');
          }
          files.push({ name: `${base}-${i + 1}.${fmt === 'jpeg' ? 'jpg' : fmt}`, blob: await dataURLtoBlob(url) });
        }
      }
      if (files.length === 1) download(URL.createObjectURL(files[0].blob), files[0].name.replace(/-1\./, '.'));
      else {
        await loadScript('/vendor/jszip.min.js');
        const zip = new window.JSZip();
        files.forEach((f) => zip.file(f.name, f.blob));
        download(URL.createObjectURL(await zip.generateAsync({ type: 'blob' })), `${base}.zip`);
      }
    } catch (err) {
      console.error(err);
      toast(`Export failed: ${err.message}`, 4000);
    }
  }
  $('#importJsonBtn').onclick = () => $('#importJson').click();
  $('#importJson').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data.pages || !data.width) throw new Error('Not a Layerly project file');
      const d = await api('/api/designs', { method: 'POST', body: JSON.stringify({ name: data.name, width: data.width, height: data.height, pages: data.pages }) });
      location.href = `/editor/${d.id}`;
    } catch (err) { toast(err.message); }
  };

  // ------------------------------------------------------------------ present mode
  $('#presentBtn').onclick = async () => {
    saveCurrentPage();
    const m = Math.min(innerWidth / W, innerHeight / H) * (window.devicePixelRatio || 1);
    const imgs = [];
    toast('Starting presentation…', 1000);
    for (let i = 0; i < pages.length; i++) imgs.push(await renderPage(pages[i], { format: 'jpeg', quality: 0.9, multiplier: m }));
    let i = current;
    const el = document.createElement('div');
    el.className = 'present';
    el.innerHTML = '<img alt=""><div class="counter"></div><button class="btn close">✕ Exit</button>';
    document.body.appendChild(el);
    const show = () => { $('img', el).src = imgs[i]; $('.counter', el).textContent = `${i + 1} / ${imgs.length}`; };
    const exit = () => { document.removeEventListener('keydown', key, true); el.remove(); if (document.fullscreenElement) document.exitFullscreen(); };
    const key = (e) => {
      e.stopPropagation();
      if (['ArrowRight', ' ', 'PageDown', 'Enter'].includes(e.key)) { i = Math.min(imgs.length - 1, i + 1); show(); }
      if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { i = Math.max(0, i - 1); show(); }
      if (e.key === 'Escape') exit();
      e.preventDefault();
    };
    document.addEventListener('keydown', key, true);
    el.onclick = (e) => { if (e.target.closest('.close')) return exit(); i = Math.min(imgs.length - 1, i + 1); show(); };
    el.requestFullscreen && el.requestFullscreen().catch(() => {});
    document.addEventListener('fullscreenchange', function fsc() { if (!document.fullscreenElement && el.isConnected) { document.removeEventListener('fullscreenchange', fsc); exit(); } });
    show();
  };

  // ------------------------------------------------------------------ keyboard, clipboard, context menu
  const typing = () => {
    const a = document.activeElement;
    const o = active();
    return (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable) && !a.closest('.canvas-container')) || (o && o.isEditing);
  };
  document.addEventListener('keydown', async (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 's') { e.preventDefault(); save(); return; }
    if (cropMode) {
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); finishCrop(e.key === 'Enter'); }
      return;
    }
    if (readOnly) return;
    const o = active();
    if (o && o.isEditing && mod && ['b', 'i', 'u'].includes(k)) {
      e.preventDefault();
      props.querySelector(`[data-act="${{ b: 'bold', i: 'italic', u: 'underline' }[k]}"]`)?.click();
      return;
    }
    if (typing()) return;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return; }
    if (mod && k === 'd') { e.preventDefault(); duplicate(); return; }
    if (mod && k === 'g') { e.preventDefault(); e.shiftKey ? ungroup() : group(); return; }
    if (mod && k === 'a') {
      e.preventDefault();
      const objs = canvas.getObjects().filter((x) => x.selectable && x.visible);
      canvas.discardActiveObject();
      if (objs.length) canvas.setActiveObject(objs.length === 1 ? objs[0] : new fabric.ActiveSelection(objs, { canvas }));
      canvas.requestRenderAll();
      return;
    }
    if (mod && (e.key === ']' || e.key === '[')) { e.preventDefault(); layer(e.key === ']' ? (e.shiftKey ? 'front' : 'forward') : (e.shiftKey ? 'back' : 'backward')); return; }
    if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); applyZoom(zoom * 1.2); return; }
    if (mod && e.key === '-') { e.preventDefault(); applyZoom(zoom / 1.2); return; }
    if (mod && e.key === '0') { e.preventDefault(); fitZoom(); return; }
    if (mod && k === 'b') { e.preventDefault(); props.querySelector('[data-act="bold"]')?.click(); return; }
    if (mod && k === 'i') { e.preventDefault(); props.querySelector('[data-act="italic"]')?.click(); return; }
    if (mod && k === 'u') { e.preventDefault(); props.querySelector('[data-act="underline"]')?.click(); return; }
    if (mod) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); return; }
    if (e.key === 'Escape') { canvas.discardActiveObject(); canvas.isDrawingMode = false; canvas.requestRenderAll(); if (activeTab === 'draw') DRAWERS.draw(); return; }
    if (e.key.startsWith('Arrow') && o) {
      e.preventDefault();
      if (o.locked) return;
      const d = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowLeft') o.left -= d;
      if (e.key === 'ArrowRight') o.left += d;
      if (e.key === 'ArrowUp') o.top -= d;
      if (e.key === 'ArrowDown') o.top += d;
      o.setCoords();
      canvas.requestRenderAll();
      commit();
      updatePosFields();
      return;
    }
    if (k === 't') { addObject(await makeText({ text: 'Your text here', fontFamily: 'Inter', size: 0.05 })); return; }
    if (k === 'r') { addObject(makeShape(P.SHAPES[0])); return; }
    if (k === 'c') { addObject(makeShape(P.SHAPES.find((s) => s.id === 'circle'))); return; }
    if (k === 'l') { addObject(makeShape(P.SHAPES.find((s) => s.id === 'line'))); }
  });

  document.addEventListener('copy', (e) => {
    if (typing()) return;
    const json = serializeSelection();
    if (!json) return;
    internalClipboard = json;
    pasteOffset = 0;
    e.clipboardData.setData('text/plain', `layerly:${JSON.stringify(json)}`);
    e.preventDefault();
  });
  document.addEventListener('cut', (e) => {
    if (typing()) return;
    const json = serializeSelection();
    if (!json) return;
    internalClipboard = json;
    pasteOffset = -20;
    e.clipboardData.setData('text/plain', `layerly:${JSON.stringify(json)}`);
    e.preventDefault();
    removeSelected();
  });
  document.addEventListener('paste', async (e) => {
    if (typing() || readOnly) return;
    const dt = e.clipboardData;
    const files = [...(dt.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      const added = await uploadFiles(files);
      for (const u of added) addObject(await makeImage(u.url, { name: u.name }));
      return;
    }
    const text = dt.getData('text/plain');
    if (text && text.startsWith('layerly:')) {
      e.preventDefault();
      try { pasteOffset += 20; await pasteObjects(JSON.parse(text.slice(8)), pasteOffset); } catch { /* ignore */ }
      return;
    }
    if (text && text.trim()) {
      e.preventDefault();
      addObject(await makeText({ text: text.trim().slice(0, 5000), fontFamily: 'Inter', size: 0.035 }));
      return;
    }
    if (internalClipboard) { pasteOffset += 20; pasteObjects(internalClipboard, pasteOffset); }
  });

  let ctxMenu = null;
  function closeContextMenu() { if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; } }
  canvas.upperCanvasEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    closeContextMenu();
    const t = canvas.findTarget(e, false);
    if (t && !targets().includes(t)) canvas.setActiveObject(t);
    canvas.requestRenderAll();
    const o = active();
    const items = o ? [
      ['Copy', () => { internalClipboard = serializeSelection(); pasteOffset = 0; }],
      ['Paste', () => internalClipboard && pasteObjects(internalClipboard, (pasteOffset += 20))],
      ['Duplicate', duplicate],
      ['Delete', removeSelected],
      null,
      ['Bring to front', () => layer('front')], ['Bring forward', () => layer('forward')],
      ['Send backward', () => layer('backward')], ['Send to back', () => layer('back')],
      null,
      o.type === 'activeSelection' ? ['Group', group] : o.type === 'group' ? ['Ungroup', ungroup] : null,
      o.type !== 'activeSelection' ? [o.locked ? 'Unlock' : 'Lock', () => { setLocked(o, !o.locked); commit(); renderProps(); }] : null,
      ['Align to page centre', () => { alignToPage('hcenter'); alignToPage('vcenter'); }],
    ] : [
      ['Paste', () => internalClipboard && pasteObjects(internalClipboard, (pasteOffset += 20))],
      ['Add text', async () => addObject(await makeText({ text: 'Your text here', fontFamily: 'Inter', size: 0.05 }))],
      ['Duplicate page', duplicatePage], ['Add page', () => addPage()],
    ];
    ctxMenu = document.createElement('div');
    ctxMenu.className = 'menu';
    ctxMenu.style.cssText = `position:fixed;left:${Math.min(e.clientX, innerWidth - 200)}px;top:${Math.min(e.clientY, innerHeight - 380)}px`;
    const fns = [];
    ctxMenu.innerHTML = items.map((it) => (it === null ? '<hr style="border:none;border-top:1px solid #eee;margin:4px 0">' : it ? `<button data-i="${fns.push(it[1]) - 1}">${esc(it[0])}</button>` : '')).join('');
    ctxMenu.onclick = (ev) => { const b = ev.target.closest('[data-i]'); if (b) { fns[+b.dataset.i](); closeContextMenu(); } };
    document.body.appendChild(ctxMenu);
  });

  // ------------------------------------------------------------------ name
  $('#designName').addEventListener('change', (e) => { design.name = e.target.value.trim() || 'Untitled design'; document.title = `${design.name} — Layerly`; markDirty(); });
  $('#designName').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

  async function generateAllThumbs() {
    for (let i = 0; i < pages.length; i++) {
      if (i === current) { updateCurrentThumb(); continue; }
      pageThumbs[i] = await renderPage(pages[i] || blankPage(), { format: 'jpeg', quality: 0.7, multiplier: thumbMultiplier(160) });
      const el = $(`.page-thumb[data-i="${i}"]`);
      if (el) el.style.backgroundImage = `url(${pageThumbs[i]})`;
    }
  }

  // ------------------------------------------------------------------ sharing / roles
  function setupRole() {
    role = design.role || 'owner';
    readOnly = role === 'view';
    const owner = (design.owner && design.owner.username) || 'someone';
    if (role !== 'owner') {
      const bar = document.createElement('div');
      bar.className = `role-banner ${role}`;
      bar.innerHTML = readOnly
        ? `<span><b>${esc(owner)}</b> shared this design with you. You can view and download it.</span><button class="btn" id="copyBtn">Make a copy to edit</button>`
        : `<span><b>${esc(owner)}</b> shared this design with you. You can edit it — your changes are saved for everyone it is shared with.</span>`;
      document.querySelector('.topbar').after(bar);
      document.body.classList.add('has-banner');
      const copyBtn = $('#copyBtn');
      if (copyBtn) {
        copyBtn.onclick = async () => {
          const copy = await api(`/api/designs/${designId}/duplicate`, { method: 'POST' });
          location.href = `/editor/${copy.id}`;
        };
      }
    }
    if (readOnly) {
      document.body.classList.add('read-only');
      canvas.selection = false;
      $('#designName').readOnly = true;
      ['#resizeBtn', '#undoBtn', '#redoBtn', '#addPageBtn', '#importJsonBtn'].forEach((sel) => { const el = $(sel); if (el) el.hidden = true; });
    }
    if (role === 'owner') {
      const btn = document.createElement('button');
      btn.className = 'btn ghost';
      btn.id = 'shareBtn';
      btn.title = 'Share with other people on this Layerly';
      const label = () => { const n = (design.shares || []).length; btn.textContent = n ? `Share · ${n}` : 'Share'; btn.title = window.LayerlyShare ? LayerlyShare.describe(design.shares) : ''; };
      label();
      btn.onclick = async () => {
        const updated = await LayerlyShare.open(design);
        if (updated) { design.shares = updated.shares; label(); toast(LayerlyShare.describe(updated.shares)); }
      };
      $('#presentBtn').before(btn);
    }
  }

  // ------------------------------------------------------------------ init
  async function init() {
    try {
      design = await api(`/api/designs/${encodeURIComponent(designId)}`);
    } catch {
      document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif">Design not found. <a href="/">Back to home</a></div>';
      return;
    }
    W = design.width; H = design.height;
    pages = (design.pages && design.pages.length ? design.pages : [null]).map((p) => p || blankPage());
    $('#designName').value = design.name;
    document.title = `${design.name} — Layerly`;
    setupRole();
    const [fontsRes, brandRes, uploadsRes] = await Promise.all([api('/api/fonts').catch(() => []), api('/api/brand').catch(() => brand), api('/api/uploads').catch(() => [])]);
    bundledFonts = fontsRes;
    brand = brandRes;
    uploads = uploadsRes;
    // Your own fonts, plus the owner's fonts when the design was shared with you.
    await Promise.all([...uploads.filter((u) => u.kind === 'font'), ...(design.customFonts || [])].map(registerUploadedFont));
    fitZoom();
    await loadPage(0);
    const tplId = params.get('template');
    if (tplId && pages.length === 1 && !canvas.getObjects().length) {
      const tpl = TPL.list.find((t) => t.id === tplId);
      if (tpl) await applyTemplate(tpl);
      window.history.replaceState(null, '', location.pathname);
    }
    renderPages();
    renderProps();
    renderDrawer();
    setStatus('All changes saved');
    generateAllThumbs();
  }
  init();
})();
