'use strict';

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PASSWORD = process.env.LAYERLY_PASSWORD || '';

const DESIGNS_DIR = path.join(DATA_DIR, 'designs');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const BRAND_FILE = path.join(DATA_DIR, 'brand.json');
for (const d of [DATA_DIR, DESIGNS_DIR, UPLOADS_DIR]) fs.mkdirSync(d, { recursive: true });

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
  process.setgroups([gid]);
  process.setgid(gid);
  process.setuid(uid);
  console.log(`Running as ${uid}:${gid}`);
}

const app = express();
app.disable('x-powered-by');

// Health check for Docker / uptime monitors (no auth, no data).
app.get('/healthz', (req, res) => res.json({ ok: true }));

// Optional single-user password protection (HTTP Basic auth).
if (PASSWORD) {
  app.use((req, res, next) => {
    const header = req.headers.authorization || '';
    const [scheme, encoded] = header.split(' ');
    if (scheme === 'Basic' && encoded) {
      const pass = Buffer.from(encoded, 'base64').toString().split(':').slice(1).join(':');
      const a = Buffer.from(pass);
      const b = Buffer.from(PASSWORD);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="Layerly"');
    res.status(401).send('Authentication required');
  });
}

app.use(express.json({ limit: '50mb' }));

const isId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
const newId = () => crypto.randomBytes(9).toString('base64url');
const designPath = (id) => path.join(DESIGNS_DIR, `${id}.json`);

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

// ---------- Designs ----------
app.get('/api/designs', (req, res) => {
  const list = fs.readdirSync(DESIGNS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJSON(path.join(DESIGNS_DIR, f), null))
    .filter(Boolean)
    .map(({ id, name, width, height, thumbnail, updatedAt, createdAt, pages }) => ({
      id, name, width, height, thumbnail, updatedAt, createdAt, pageCount: (pages || []).length,
    }))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  res.json(list);
});

app.post('/api/designs', (req, res) => {
  const { name, width, height, pages } = req.body || {};
  const now = Date.now();
  const design = {
    id: newId(),
    name: String(name || 'Untitled design').slice(0, 200),
    width: Math.max(1, Math.min(10000, Number(width) || 1080)),
    height: Math.max(1, Math.min(10000, Number(height) || 1080)),
    pages: Array.isArray(pages) && pages.length ? pages : [null],
    thumbnail: null,
    createdAt: now,
    updatedAt: now,
  };
  writeJSON(designPath(design.id), design);
  res.status(201).json(design);
});

app.get('/api/designs/:id', (req, res) => {
  if (!isId(req.params.id)) return res.status(400).end();
  const d = readJSON(designPath(req.params.id), null);
  if (!d) return res.status(404).json({ error: 'Not found' });
  res.json(d);
});

app.put('/api/designs/:id', (req, res) => {
  if (!isId(req.params.id)) return res.status(400).end();
  const existing = readJSON(designPath(req.params.id), null);
  if (!existing) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  const updated = {
    ...existing,
    name: b.name !== undefined ? String(b.name).slice(0, 200) : existing.name,
    width: b.width !== undefined ? Number(b.width) : existing.width,
    height: b.height !== undefined ? Number(b.height) : existing.height,
    pages: Array.isArray(b.pages) ? b.pages : existing.pages,
    thumbnail: b.thumbnail !== undefined ? b.thumbnail : existing.thumbnail,
    updatedAt: Date.now(),
  };
  writeJSON(designPath(updated.id), updated);
  res.json({ ok: true, updatedAt: updated.updatedAt });
});

app.post('/api/designs/:id/duplicate', (req, res) => {
  if (!isId(req.params.id)) return res.status(400).end();
  const d = readJSON(designPath(req.params.id), null);
  if (!d) return res.status(404).json({ error: 'Not found' });
  const now = Date.now();
  const copy = { ...d, id: newId(), name: `${d.name} (copy)`, createdAt: now, updatedAt: now };
  writeJSON(designPath(copy.id), copy);
  res.status(201).json(copy);
});

app.delete('/api/designs/:id', (req, res) => {
  if (!isId(req.params.id)) return res.status(400).end();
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

const uploadsIndex = path.join(DATA_DIR, 'uploads.json');

app.get('/api/uploads', (req, res) => res.json(readJSON(uploadsIndex, [])));

app.post('/api/uploads', upload.array('files', 20), (req, res) => {
  const index = readJSON(uploadsIndex, []);
  const added = (req.files || []).map((f) => ({
    id: path.parse(f.filename).name,
    file: f.filename,
    url: `/uploads/${f.filename}`,
    name: f.originalname.slice(0, 200),
    kind: FONT_EXT.includes(path.extname(f.filename)) ? 'font' : 'image',
    size: f.size,
    createdAt: Date.now(),
  }));
  writeJSON(uploadsIndex, [...added, ...index]);
  res.status(201).json(added);
});

app.delete('/api/uploads/:id', (req, res) => {
  if (!isId(req.params.id)) return res.status(400).end();
  const index = readJSON(uploadsIndex, []);
  const item = index.find((u) => u.id === req.params.id);
  if (item) fs.rmSync(path.join(UPLOADS_DIR, path.basename(item.file)), { force: true });
  writeJSON(uploadsIndex, index.filter((u) => u.id !== req.params.id));
  res.json({ ok: true });
});

// ---------- Brand kit ----------
app.get('/api/brand', (req, res) => res.json(readJSON(BRAND_FILE, { colors: [], fonts: [] })));
app.put('/api/brand', (req, res) => {
  const b = req.body || {};
  const brand = {
    colors: (Array.isArray(b.colors) ? b.colors : []).filter((c) => /^#[0-9a-fA-F]{3,8}$/.test(c)).slice(0, 50),
    fonts: (Array.isArray(b.fonts) ? b.fonts : []).map(String).slice(0, 20),
  };
  writeJSON(BRAND_FILE, brand);
  res.json(brand);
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
app.get('/fonts.css', (req, res) => {
  res.type('text/css').set('Cache-Control', 'public, max-age=86400');
  res.send(bundledFonts.flatMap((f) => f.files.map((file) => `@import url("/fontsource/${f.pkg}/${file}");`)).join('\n'));
});
app.use('/fontsource', express.static(FONTSOURCE_DIR, { maxAge: '7d' }));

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
app.use('/uploads', express.static(UPLOADS_DIR, {
  setHeaders: (res) => res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'"),
}));
app.use('/vendor/fabric.min.js', (req, res) => res.sendFile(require.resolve('fabric/dist/fabric.min.js')));
app.use('/vendor/jspdf.umd.min.js', (req, res) => res.sendFile(require.resolve('jspdf/dist/jspdf.umd.min.js')));
app.use('/vendor/jszip.min.js', (req, res) => res.sendFile(require.resolve('jszip/dist/jszip.min.js')));
app.use('/vendor/qrcode.js', (req, res) => res.sendFile(require.resolve('qrcode-generator/qrcode.js')));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/editor/:id', (req, res) => res.sendFile(path.join(__dirname, 'public', 'editor.html')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Server error' });
});

app.listen(PORT, () => {
  console.log(`Layerly running at http://localhost:${PORT}`);
  console.log(`Data directory: ${DATA_DIR}${PASSWORD ? ' (password protected)' : ''}`);
});
