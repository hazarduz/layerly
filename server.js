'use strict';

const express = require('express');
const compression = require('compression');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { readJSON, writeJSON, newId, isId } = require('./lib/store');
const { createAuth } = require('./lib/auth');
const { hasDocker, SOCKET } = require('./lib/docker');
const updater = require('./lib/updater');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const TRUST_PROXY = process.env.TRUST_PROXY || '';

const DESIGNS_DIR = path.join(DATA_DIR, 'designs');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const BRAND_DIR = path.join(DATA_DIR, 'brand');
const PREFS_DIR = path.join(DATA_DIR, 'prefs');
const THUMBS_DIR = path.join(UPLOADS_DIR, 'thumbs');
const LEGACY_BRAND_FILE = path.join(DATA_DIR, 'brand.json');
for (const d of [DATA_DIR, DESIGNS_DIR, UPLOADS_DIR, THUMBS_DIR, BRAND_DIR, PREFS_DIR]) fs.mkdirSync(d, { recursive: true });

// When started as root (e.g. in Docker) with PUID/PGID set, give the data folder to that
// user and drop root privileges, so a bind-mounted folder is always writable.
if (process.getuid && process.getuid() === 0 && process.env.PUID) {
  const uid = parseInt(process.env.PUID, 10);
  const gid = parseInt(process.env.PGID || process.env.PUID, 10);
  const chownTree = (p) => {
    try { fs.lchownSync(p, uid, gid); } catch (e) { console.warn(`Could not change owner of ${p}: ${e.message}`); }
    let st;
    try { st = fs.lstatSync(p); } catch { return; }
    if (st.isDirectory()) for (const f of fs.readdirSync(p)) chownTree(path.join(p, f));
  };
  chownTree(DATA_DIR);
  const groups = [gid];
  // Keep access to the Docker socket (for one-click updates) through its group.
  try { if (hasDocker()) groups.push(fs.statSync(SOCKET).gid); } catch { /* no socket */ }
  process.setgroups([...new Set(groups)]);
  process.setgid(gid);
  process.setuid(uid);
  console.log(`Running as ${uid}:${gid}`);
}

const app = express();
app.disable('x-powered-by');

// Health check for Docker / uptime monitors (no auth, no data).
app.get('/healthz', (req, res) => res.json({ ok: true }));

// Gzip text responses (scripts, styles, JSON). Images are already compressed and are skipped.
app.use(compression());

if (TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(TRUST_PROXY) ? parseInt(TRUST_PROXY, 10) : TRUST_PROXY);
if (process.env.LAYERLY_PASSWORD) {
  console.warn('LAYERLY_PASSWORD is no longer used: Layerly now has user accounts. Remove it from your settings.');
}

app.use(express.json({ limit: '50mb' }));

const designPath = (id) => path.join(DESIGNS_DIR, `${id}.json`);
const uploadsIndex = path.join(DATA_DIR, 'uploads.json');
const brandPath = (userId) => path.join(BRAND_DIR, `${userId}.json`);
const prefsPath = (userId) => path.join(PREFS_DIR, `${userId}.json`);
const designFiles = () => fs.readdirSync(DESIGNS_DIR).filter((f) => f.endsWith('.json'));
const allDesigns = () => designFiles().map((f) => readJSON(path.join(DESIGNS_DIR, f), null)).filter(Boolean);

// Listing designs only needs their names, owners and thumbnails, not every page of every design.
// Keep that small part in memory and re-read a file only when it has changed on disk.
const designCache = new Map(); // file -> { mtimeMs, size, meta, thumb: { type, data } | null }
function cachedDesign(file) {
  let st;
  try { st = fs.statSync(path.join(DESIGNS_DIR, file)); } catch { designCache.delete(file); return null; }
  const hit = designCache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit;
  const d = readJSON(path.join(DESIGNS_DIR, file), null);
  if (!d) { designCache.delete(file); return null; }
  const { pages, thumbnail, ...meta } = d;
  meta.pages = { length: Array.isArray(pages) ? pages.length : 0 };
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(thumbnail || '');
  meta.hasThumb = !!m;
  const entry = { mtimeMs: st.mtimeMs, size: st.size, meta, thumb: m ? { type: m[1], data: Buffer.from(m[2], 'base64') } : null };
  designCache.set(file, entry);
  return entry;
}
function designMetas() {
  const files = designFiles();
  const live = new Set(files);
  for (const f of designCache.keys()) if (!live.has(f)) designCache.delete(f);
  return files.map(cachedDesign).filter(Boolean).map((e) => e.meta);
}

// ---------- Accounts ----------
const auth = createAuth(DATA_DIR);

// Data created before accounts existed belongs to the first admin.
function adoptOrphans(user) {
  let n = 0;
  for (const d of allDesigns()) {
    if (!d.ownerId) { d.ownerId = user.id; writeJSON(designPath(d.id), d); n++; }
  }
  const index = readJSON(uploadsIndex, []);
  if (index.some((u) => !u.ownerId)) writeJSON(uploadsIndex, index.map((u) => (u.ownerId ? u : { ...u, ownerId: user.id })));
  if (fs.existsSync(LEGACY_BRAND_FILE) && !fs.existsSync(brandPath(user.id))) fs.renameSync(LEGACY_BRAND_FILE, brandPath(user.id));
  if (n) console.log(`Moved ${n} existing design(s) to ${user.username}`);
}
auth.setHooks({
  onFirstAdmin: adoptOrphans,
  onUserDeleted(user) {
    for (const d of allDesigns()) if (d.ownerId === user.id) fs.rmSync(designPath(d.id), { force: true });
    const index = readJSON(uploadsIndex, []);
    for (const u of index) {
      if (u.ownerId !== user.id) continue;
      fs.rmSync(path.join(UPLOADS_DIR, path.basename(u.file)), { force: true });
      if (u.thumb) fs.rmSync(path.join(THUMBS_DIR, path.basename(u.thumb)), { force: true });
    }
    writeJSON(uploadsIndex, index.filter((u) => u.ownerId !== user.id));
    fs.rmSync(brandPath(user.id), { force: true });
    fs.rmSync(prefsPath(user.id), { force: true });
    for (const d of allDesigns()) {
      if (d.shares && d.shares[user.id]) { delete d.shares[user.id]; writeJSON(designPath(d.id), d); }
    }
  },
  countDesigns() {
    const c = {};
    for (const d of designMetas()) c[d.ownerId] = (c[d.ownerId] || 0) + 1;
    return c;
  },
});
if (auth.firstAdmin()) adoptOrphans(auth.firstAdmin());

app.use(auth.sessionMiddleware);
app.use(auth.sameOrigin);
auth.routes(app);

// Everything under /api below needs a logged-in user.
app.use('/api', auth.requireUser);
app.use('/uploads', auth.requireUser);

// ---------- Designs & sharing ----------
// A design has an owner and optional shares: { <userId>: 'view' | 'edit' }.
const ROLES = ['view', 'edit'];
function accessOf(d, user) {
  if (!d || !user) return null;
  if (d.ownerId === user.id) return 'owner';
  const r = d.shares && d.shares[user.id];
  return ROLES.includes(r) ? r : null;
}
const canEdit = (role) => role === 'owner' || role === 'edit';
const userName = (id) => (auth.userById(id) || {}).username || 'Someone';

// Loads a design the current user may open (optionally needing a role), or answers 404/403.
function loadDesign(req, res, need = 'view') {
  if (!isId(req.params.id)) { res.status(400).end(); return null; }
  const d = readJSON(designPath(req.params.id), null);
  const role = accessOf(d, req.user);
  if (!role) { res.status(404).json({ error: 'Not found' }); return null; }
  if (need === 'edit' && !canEdit(role)) { res.status(403).json({ error: 'You can only view this design.' }); return null; }
  if (need === 'owner' && role !== 'owner') { res.status(403).json({ error: 'Only the owner can do this.' }); return null; }
  return { d, role };
}

function summary(d, user) {
  const role = accessOf(d, user);
  return {
    id: d.id, name: d.name, width: d.width, height: d.height,
    thumbnail: (d.hasThumb ?? !!d.thumbnail) ? `/api/designs/${d.id}/thumb?v=${d.updatedAt}` : null,
    updatedAt: d.updatedAt, createdAt: d.createdAt, pageCount: (d.pages || []).length,
    role, owner: { id: d.ownerId, username: userName(d.ownerId) },
    updatedBy: d.updatedBy ? userName(d.updatedBy) : null,
    shares: role === 'owner' ? Object.entries(d.shares || {}).map(([userId, r]) => ({ userId, username: userName(userId), role: r })) : undefined,
  };
}

// Fonts the owner uploaded, so everyone who opens a shared design sees the right type.
function ownerFonts(ownerId) {
  return readJSON(uploadsIndex, [])
    .filter((u) => u.ownerId === ownerId && u.kind === 'font')
    .map((u) => ({ family: u.family || fontFamilyFromName(u.name), url: u.url }));
}
function fontFamilyFromName(n) {
  return String(n).replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9 _-]/g, ' ').trim() || 'Custom Font';
}

// Other people on this Layerly (for the share menus).
app.get('/api/users', (req, res) => {
  res.json(auth.listUsers().filter((u) => u.id !== req.user.id).map(({ id, username }) => ({ id, username }))
    .sort((a, b) => a.username.localeCompare(b.username)));
});

// ?scope=mine (default) | shared | all
app.get('/api/designs', (req, res) => {
  const scope = req.query.scope || 'mine';
  const list = designMetas()
    .filter((d) => {
      const role = accessOf(d, req.user);
      if (scope === 'mine') return role === 'owner';
      if (scope === 'shared') return role === 'view' || role === 'edit';
      return !!role;
    })
    .map((d) => summary(d, req.user))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  res.json(list);
});

app.post('/api/designs', (req, res) => {
  const { name, width, height, pages } = req.body || {};
  const now = Date.now();
  const design = {
    id: newId(),
    ownerId: req.user.id,
    name: String(name || 'Untitled design').slice(0, 200),
    width: Math.max(1, Math.min(10000, Number(width) || 1080)),
    height: Math.max(1, Math.min(10000, Number(height) || 1080)),
    pages: Array.isArray(pages) && pages.length ? pages : [null],
    thumbnail: null,
    shares: {},
    createdAt: now,
    updatedAt: now,
    updatedBy: req.user.id,
  };
  writeJSON(designPath(design.id), design);
  res.status(201).json(design);
});

app.get('/api/designs/:id', (req, res) => {
  const r = loadDesign(req, res);
  if (!r) return;
  const { shares, ...rest } = r.d;
  res.json({ ...rest, ...summary(r.d, req.user), pages: r.d.pages, customFonts: ownerFonts(r.d.ownerId) });
});

// The design's preview picture. Its URL changes whenever the design is saved, so browsers keep it.
app.get('/api/designs/:id/thumb', (req, res) => {
  if (!isId(req.params.id)) return res.status(400).end();
  const e = cachedDesign(`${req.params.id}.json`);
  if (!e || !accessOf(e.meta, req.user)) return res.status(404).end();
  if (!e.thumb) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=31536000, immutable').type(e.thumb.type).send(e.thumb.data);
});

app.put('/api/designs/:id', (req, res) => {
  const r = loadDesign(req, res, 'edit');
  if (!r) return;
  const existing = r.d;
  const b = req.body || {};
  // Someone else saved since this editor loaded the design: don't silently overwrite their work.
  if (b.baseUpdatedAt !== undefined && !b.force && existing.updatedAt !== b.baseUpdatedAt && existing.updatedBy !== req.user.id) {
    return res.status(409).json({ error: 'conflict', updatedAt: existing.updatedAt, updatedBy: userName(existing.updatedBy) });
  }
  const updated = {
    ...existing,
    name: b.name !== undefined ? String(b.name).slice(0, 200) : existing.name,
    width: b.width !== undefined ? Number(b.width) : existing.width,
    height: b.height !== undefined ? Number(b.height) : existing.height,
    pages: Array.isArray(b.pages) ? b.pages : existing.pages,
    thumbnail: b.thumbnail !== undefined ? b.thumbnail : existing.thumbnail,
    updatedAt: Date.now(),
    updatedBy: req.user.id,
  };
  writeJSON(designPath(updated.id), updated);
  res.json({ ok: true, updatedAt: updated.updatedAt });
});

// Owner sets who else can view or edit: { shares: { <userId>: 'view' | 'edit' | null } }
app.put('/api/designs/:id/shares', (req, res) => {
  const r = loadDesign(req, res, 'owner');
  if (!r) return;
  const incoming = (req.body || {}).shares;
  if (!incoming || typeof incoming !== 'object') return res.status(400).json({ error: 'shares must be an object' });
  // Merges: { userId: 'view' | 'edit' } sets access, { userId: null } removes it, people not listed keep theirs.
  const next = { ...(r.d.shares || {}) };
  for (const [userId, role] of Object.entries(incoming)) {
    if (userId === req.user.id || !auth.userById(userId)) continue;
    if (ROLES.includes(role)) next[userId] = role;
    else delete next[userId];
  }
  r.d.shares = next;
  writeJSON(designPath(r.d.id), r.d);
  res.json(summary(r.d, req.user));
});

// A person a design was shared with can take it off their own list.
app.delete('/api/designs/:id/shares/me', (req, res) => {
  const r = loadDesign(req, res);
  if (!r) return;
  if (r.role === 'owner') return res.status(400).json({ error: 'You own this design.' });
  delete r.d.shares[req.user.id];
  writeJSON(designPath(r.d.id), r.d);
  res.json({ ok: true });
});

// Anyone who can open a design can make their own copy of it.
app.post('/api/designs/:id/duplicate', (req, res) => {
  const r = loadDesign(req, res);
  if (!r) return;
  const now = Date.now();
  const d = r.d;
  const name = r.role === 'owner' ? `${d.name} (copy)` : `${d.name} (from ${userName(d.ownerId)})`;
  const copy = { ...d, id: newId(), ownerId: req.user.id, name, shares: {}, createdAt: now, updatedAt: now, updatedBy: req.user.id };
  writeJSON(designPath(copy.id), copy);
  res.status(201).json(copy);
});

app.delete('/api/designs/:id', (req, res) => {
  if (!loadDesign(req, res, 'owner')) return;
  fs.rmSync(designPath(req.params.id), { force: true });
  res.json({ ok: true });
});

// ---------- Uploads (images & fonts) ----------
const ALLOWED = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp',
  'image/svg+xml': '.svg', 'font/ttf': '.ttf', 'font/otf': '.otf', 'font/woff': '.woff',
  'font/woff2': '.woff2', 'application/x-font-ttf': '.ttf', 'application/font-woff': '.woff',
  'application/octet-stream': null,
};
const FONT_EXT = ['.ttf', '.otf', '.woff', '.woff2'];

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (req, file, cb) => {
      let ext = path.extname(file.originalname).toLowerCase();
      if (!/^\.[a-z0-9]{2,5}$/.test(ext)) ext = ALLOWED[file.mimetype] || '';
      cb(null, `${newId()}${ext}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const okMime = Object.prototype.hasOwnProperty.call(ALLOWED, file.mimetype);
    const okExt = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', ...FONT_EXT].includes(ext);
    cb(null, okMime && okExt);
  },
});

app.get('/api/uploads', (req, res) => res.json(readJSON(uploadsIndex, []).filter((u) => u.ownerId === req.user.id)));

app.post('/api/uploads', upload.array('files', 20), (req, res) => {
  const index = readJSON(uploadsIndex, []);
  const added = (req.files || []).map((f) => ({
    id: path.parse(f.filename).name,
    ownerId: req.user.id,
    file: f.filename,
    url: `/uploads/${f.filename}`,
    name: f.originalname.slice(0, 200),
    kind: FONT_EXT.includes(path.extname(f.filename)) ? 'font' : 'image',
    family: FONT_EXT.includes(path.extname(f.filename)) ? fontFamilyFromName(f.originalname) : undefined,
    size: f.size,
    createdAt: Date.now(),
  }));
  writeJSON(uploadsIndex, [...added, ...index]);
  res.status(201).json(added);
});

// A small preview of an uploaded image, made by the browser, so panels of uploads don't have to
// download every full-size photo. Saved as uploads/thumbs/<id>.<ext>.
const THUMB_TYPES = { 'image/webp': '.webp', 'image/jpeg': '.jpg', 'image/png': '.png' };
const isThumbData = (b) => b.length > 12 && (
  (b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8)
  || (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'));
const removeThumb = (u) => { if (u.thumb) fs.rmSync(path.join(THUMBS_DIR, path.basename(u.thumb)), { force: true }); };
app.post('/api/uploads/:id/thumb', express.raw({ type: Object.keys(THUMB_TYPES), limit: '2mb' }), (req, res) => {
  if (!isId(req.params.id)) return res.status(400).end();
  const ext = THUMB_TYPES[(req.get('content-type') || '').split(';')[0].trim()];
  if (!ext || !Buffer.isBuffer(req.body) || !isThumbData(req.body)) return res.status(400).json({ error: 'Send a PNG, JPEG or WebP picture.' });
  const index = readJSON(uploadsIndex, []);
  const item = index.find((u) => u.id === req.params.id && u.ownerId === req.user.id && u.kind === 'image');
  if (!item) return res.status(404).json({ error: 'Not found' });
  removeThumb(item);
  const file = `${item.id}${ext}`;
  fs.writeFileSync(path.join(THUMBS_DIR, file), req.body);
  item.thumb = `/uploads/thumbs/${file}`;
  writeJSON(uploadsIndex, index);
  res.json({ thumb: item.thumb });
});

app.delete('/api/uploads/:id', (req, res) => {
  if (!isId(req.params.id)) return res.status(400).end();
  const index = readJSON(uploadsIndex, []);
  const item = index.find((u) => u.id === req.params.id && u.ownerId === req.user.id);
  if (!item) return res.status(404).json({ error: 'Not found' });
  fs.rmSync(path.join(UPLOADS_DIR, path.basename(item.file)), { force: true });
  removeThumb(item);
  writeJSON(uploadsIndex, index.filter((u) => u.id !== item.id));
  res.json({ ok: true });
});

// ---------- Brand kit ----------
// { colors: ['#hex'], fonts: ['Family'], logos: ['<uploadId>'],
//   textStyles: { heading|subheading|body: { fontFamily, fontWeight, fontStyle, size, color, charSpacing, uppercase } } }
// size is in px for a 1080 px wide page; the editor scales it to the design.
const TEXT_STYLE_KEYS = ['heading', 'subheading', 'body'];
const DEFAULT_TEXT_STYLES = {
  heading: { fontFamily: 'Inter', fontWeight: 700, fontStyle: 'normal', size: 80, color: '#1b1d26', charSpacing: 0, uppercase: false },
  subheading: { fontFamily: 'Inter', fontWeight: 600, fontStyle: 'normal', size: 48, color: '#1b1d26', charSpacing: 0, uppercase: false },
  body: { fontFamily: 'Inter', fontWeight: 400, fontStyle: 'normal', size: 30, color: '#1b1d26', charSpacing: 0, uppercase: false },
};
const HEX = /^#[0-9a-fA-F]{3,8}$/;
function cleanTextStyle(t, fallback) {
  t = t && typeof t === 'object' ? t : {};
  return {
    fontFamily: String(t.fontFamily || fallback.fontFamily).slice(0, 100),
    fontWeight: [400, 500, 600, 700, 800].includes(Number(t.fontWeight)) ? Number(t.fontWeight) : fallback.fontWeight,
    fontStyle: t.fontStyle === 'italic' ? 'italic' : 'normal',
    size: Math.max(6, Math.min(600, Number(t.size) || fallback.size)),
    color: HEX.test(t.color) ? t.color : fallback.color,
    charSpacing: Math.max(-200, Math.min(1000, Number(t.charSpacing) || 0)),
    uppercase: !!t.uppercase,
  };
}
function readBrand(userId) {
  const raw = readJSON(brandPath(userId), {});
  const uploads = readJSON(uploadsIndex, []).filter((u) => u.ownerId === userId);
  const textStyles = {};
  for (const k of TEXT_STYLE_KEYS) textStyles[k] = cleanTextStyle((raw.textStyles || {})[k], DEFAULT_TEXT_STYLES[k]);
  return {
    colors: Array.isArray(raw.colors) ? raw.colors : [],
    fonts: Array.isArray(raw.fonts) ? raw.fonts : [],
    logos: (Array.isArray(raw.logos) ? raw.logos : [])
      .map((id) => uploads.find((u) => u.id === id && u.kind === 'image'))
      .filter(Boolean)
      .map((u) => ({ id: u.id, url: u.url, thumb: u.thumb, name: u.name })),
    textStyles,
  };
}
app.get('/api/brand', (req, res) => res.json(readBrand(req.user.id)));
app.put('/api/brand', (req, res) => {
  const b = req.body || {};
  const current = readBrand(req.user.id);
  const myImages = new Set(readJSON(uploadsIndex, []).filter((u) => u.ownerId === req.user.id && u.kind === 'image').map((u) => u.id));
  const brand = {
    colors: Array.isArray(b.colors) ? [...new Set(b.colors.filter((c) => HEX.test(c)).map((c) => c.toLowerCase()))].slice(0, 50) : current.colors,
    fonts: Array.isArray(b.fonts) ? [...new Set(b.fonts.map(String).map((f) => f.slice(0, 100)))].slice(0, 30) : current.fonts,
    logos: Array.isArray(b.logos) ? [...new Set(b.logos.map((l) => (typeof l === 'object' && l ? l.id : l)).filter((id) => myImages.has(id)))].slice(0, 30) : current.logos.map((l) => l.id),
    textStyles: {},
  };
  for (const k of TEXT_STYLE_KEYS) brand.textStyles[k] = cleanTextStyle((b.textStyles || {})[k] || current.textStyles[k], DEFAULT_TEXT_STYLES[k]);
  writeJSON(brandPath(req.user.id), brand);
  res.json(readBrand(req.user.id));
});

// ---------- Fonts (self-hosted via @fontsource) ----------
const FONTSOURCE_DIR = path.join(__dirname, 'node_modules', '@fontsource');
const FONT_CATEGORIES = {
  'bebas-neue': 'display', anton: 'display', 'archivo-black': 'display', 'abril-fatface': 'display',
  oswald: 'display', lobster: 'script', pacifico: 'script', 'dancing-script': 'script', caveat: 'script',
  'permanent-marker': 'script', 'playfair-display': 'serif', merriweather: 'serif', 'roboto-slab': 'serif',
  'dm-serif-display': 'serif',
};
const bundledFonts = (() => {
  let dirs = [];
  try { dirs = fs.readdirSync(FONTSOURCE_DIR); } catch { /* none */ }
  return dirs.map((pkg) => {
    const dir = path.join(FONTSOURCE_DIR, pkg);
    const meta = readJSON(path.join(dir, 'package.json'), {});
    const css = fs.existsSync(path.join(dir, '400.css')) ? fs.readFileSync(path.join(dir, '400.css'), 'utf8') : '';
    const m = css.match(/font-family:\s*'([^']+)'/);
    const files = ['400.css', '700.css', '400-italic.css', '700-italic.css'].filter((f) => fs.existsSync(path.join(dir, f)));
    return m && { pkg, family: m[1], files, category: FONT_CATEGORIES[pkg] || 'sans-serif', version: meta.version };
  }).filter(Boolean).sort((a, b) => a.family.localeCompare(b.family));
})();
app.get('/api/fonts', (req, res) => res.json(bundledFonts.map(({ family, category, files }) => ({
  family, category, bold: files.includes('700.css'), italic: files.includes('400-italic.css'),
}))));
// One stylesheet for every bundled font (instead of dozens of @imports the browser fetches one by one).
// Browsers still only download a font file when text on the page uses it.
let fontsCss = null;
app.get('/fonts.css', (req, res) => {
  if (fontsCss === null) {
    fontsCss = bundledFonts.flatMap((f) => f.files.map((file) => fs.readFileSync(path.join(FONTSOURCE_DIR, f.pkg, file), 'utf8')
      .replace(/url\(\.\/files\//g, `url(/fontsource/${f.pkg}/files/`))).join('\n');
  }
  res.type('text/css').set('Cache-Control', cacheFor(req, 86400)).send(fontsCss);
});
app.use('/fontsource', express.static(FONTSOURCE_DIR, { maxAge: '30d' }));

// ---------- Stock photos (optional, Unsplash) ----------
const UNSPLASH_KEY = process.env.UNSPLASH_ACCESS_KEY || '';
app.get('/api/photos', async (req, res) => {
  if (!UNSPLASH_KEY) return res.json({ enabled: false, results: [] });
  const q = String(req.query.q || '').slice(0, 100) || 'nature';
  const page = Math.max(1, Math.min(50, parseInt(req.query.page, 10) || 1));
  try {
    const r = await fetch(`https://api.unsplash.com/search/photos?per_page=30&page=${page}&query=${encodeURIComponent(q)}`, {
      headers: { Authorization: `Client-ID ${UNSPLASH_KEY}`, 'Accept-Version': 'v1' },
    });
    if (!r.ok) return res.status(502).json({ enabled: true, error: `Unsplash error ${r.status}`, results: [] });
    const data = await r.json();
    res.json({
      enabled: true,
      results: (data.results || []).map((p) => ({
        id: p.id, thumb: p.urls.small, full: p.urls.regular, alt: p.alt_description || '',
        author: p.user && p.user.name, authorUrl: p.user && p.user.links && p.user.links.html,
        downloadLocation: p.links && p.links.download_location,
      })),
    });
  } catch (e) {
    res.status(502).json({ enabled: true, error: 'Could not reach Unsplash', results: [] });
  }
});
app.post('/api/photos/track', async (req, res) => {
  const loc = String((req.body || {}).downloadLocation || '');
  if (UNSPLASH_KEY && loc.startsWith('https://api.unsplash.com/')) {
    fetch(loc, { headers: { Authorization: `Client-ID ${UNSPLASH_KEY}` } }).catch(() => {});
  }
  res.json({ ok: true });
});

// ---------- Static ----------
// Uploaded files never change (a new upload gets a new name), so browsers can keep them.
app.use('/uploads', express.static(UPLOADS_DIR, {
  setHeaders: (res) => res.set({
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    'Cache-Control': 'private, max-age=31536000, immutable',
  }),
}));
const vendor = (file) => (req, res) => res.set('Cache-Control', cacheFor(req, 86400)).sendFile(require.resolve(file), { cacheControl: false });
app.get('/vendor/fabric.min.js', vendor('fabric/dist/fabric.min.js'));
app.get('/vendor/jspdf.umd.min.js', vendor('jspdf/dist/jspdf.umd.min.js'));
app.get('/vendor/jszip.min.js', vendor('jszip/dist/jszip.min.js'));
app.get('/vendor/qrcode.js', vendor('qrcode-generator/qrcode.js'));
// Pages link their own CSS and JS with ?v=<version>, so after an update browsers fetch the new
// files instead of mixing a new page with old cached styles. A file asked for with the current
// version can be kept for good; anything else is checked with the server each time.
function cacheFor(req, fallbackSeconds) {
  if (req.query.v === updater.VERSION) return 'public, max-age=31536000, immutable';
  return fallbackSeconds ? `public, max-age=${fallbackSeconds}` : 'no-cache';
}
const pageCache = {};
const page = (name) => (req, res) => {
  if (!pageCache[name]) {
    pageCache[name] = fs.readFileSync(path.join(__dirname, 'public', name), 'utf8')
      .replace(/((?:href|src)="\/(?:(?:css|js|vendor)\/[^"?]+|fonts\.css))"/g, `$1?v=${updater.VERSION}"`);
  }
  res.type('html').set('Cache-Control', 'no-cache').send(pageCache[name]);
};
app.get('/', auth.requirePage, page('index.html'));
app.get('/editor/:id', auth.requirePage, page('editor.html'));
app.get('/settings', auth.requirePage, page('settings.html'));
app.get('/account', (req, res) => res.redirect('/settings'));
app.get('/login', (req, res, next) => (req.user ? res.redirect('/') : next()), page('login.html'));
app.get('/invite/:code', page('login.html'));
// ---------- Preferences (per person, e.g. the home page's section order) ----------
const HOME_SECTIONS = ['presets', 'designs', 'shared', 'templates'];
const pickSections = (v) => [...new Set((Array.isArray(v) ? v : []).filter((k) => HOME_SECTIONS.includes(k)))];
app.get('/api/prefs', (req, res) => res.json(readJSON(prefsPath(req.user.id), {})));
app.put('/api/prefs/updates', auth.requireAdmin, (req, res) => {
  const prefs = readJSON(prefsPath(req.user.id), {});
  prefs.updates = { autoCheck: !(req.body && req.body.autoCheck === false) };
  writeJSON(prefsPath(req.user.id), prefs);
  res.json(prefs.updates);
});
app.put('/api/prefs/home', (req, res) => {
  const b = req.body || {};
  const prefs = readJSON(prefsPath(req.user.id), {});
  prefs.home = { order: pickSections(b.order), collapsed: pickSections(b.collapsed) };
  writeJSON(prefsPath(req.user.id), prefs);
  res.json(prefs.home);
});

// ---------- Updates (admins) ----------
const updates = updater.createUpdater(DATA_DIR);
const asyncRoute = (fn) => (req, res) => fn(req, res).catch((e) => res.status(e.status && e.status < 500 ? e.status : 502).json({ error: e.message }));
app.get('/api/update/check', auth.requireAdmin, asyncRoute(async (req, res) => {
  res.json(await updater.checkForUpdate({ force: req.query.force === '1' }));
}));
app.get('/api/update/status', auth.requireAdmin, asyncRoute(async (req, res) => res.json(await updates.status())));
app.post('/api/update/apply', auth.requireAdmin, asyncRoute(async (req, res) => {
  res.json(await updates.apply(String((req.body && req.body.version) || '')));
}));

app.get(['/index.html', '/editor.html', '/settings.html', '/login.html'], (req, res) => res.redirect('/'));
app.use(express.static(path.join(__dirname, 'public'), {
  index: false,
  // Always check for a newer copy (a quick "not modified" when nothing changed).
  setHeaders: (res, file) => { if (/\.(css|js|html)$/.test(file)) res.set('Cache-Control', cacheFor(res.req, 0)); },
}));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Server error' });
});

(async () => {
  const admin = await auth.bootstrapAdmin(process.env.LAYERLY_ADMIN_USERNAME, process.env.LAYERLY_ADMIN_PASSWORD)
    .catch((e) => { console.error(`Could not create admin from LAYERLY_ADMIN_USERNAME/PASSWORD: ${e.message}`); return null; });
  if (admin) console.log(`Created admin account "${admin.username}"`);
  app.listen(PORT, () => {
    console.log(`Layerly v${updater.VERSION} running at http://localhost:${PORT} (updates: ${updater.mode() === 'docker' ? 'one-click' : 'by redeploying'})`);
    console.log(`Data directory: ${DATA_DIR}`);
    if (!auth.hasUsers()) console.log('No accounts yet: open the app in your browser to create the admin account.');
    // Tidy up after a one-click update (the helper finishes after this container has started).
    setTimeout(() => updates.collectHelpers().catch(() => {}), 20000);
  });
})();
