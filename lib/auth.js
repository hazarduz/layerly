'use strict';

/*
 * User accounts, sessions and invites.
 *
 * Files in DATA_DIR:
 *   users.json     [{ id, username, role: 'admin'|'user', passwordHash, createdAt }]
 *   sessions.json  { <sha256(token)>: { userId, expires } }
 *   invites.json   [{ code, createdBy, createdAt, expires, usedBy, usedAt }]
 */

const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const { readJSON, writeJSON, newId } = require('./store');

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 30;
const COOKIE = 'layerly_session';
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;
const MIN_PASSWORD = 8;

function createAuth(dataDir) {
  const usersFile = path.join(dataDir, 'users.json');
  const sessionsFile = path.join(dataDir, 'sessions.json');
  const invitesFile = path.join(dataDir, 'invites.json');

  let users = readJSON(usersFile, []);
  let sessions = readJSON(sessionsFile, {});
  let invites = readJSON(invitesFile, []);

  const now = () => Date.now();
  const saveUsers = () => writeJSON(usersFile, users);
  const saveSessions = () => writeJSON(sessionsFile, sessions);
  const saveInvites = () => writeJSON(invitesFile, invites);

  // Drop expired sessions and invites on start.
  for (const [k, s] of Object.entries(sessions)) if (s.expires < now()) delete sessions[k];
  saveSessions();

  // ---------- passwords ----------
  async function hashPassword(password) {
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password, salt, 64);
    return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
  }
  const DUMMY_HASH = `scrypt$${crypto.randomBytes(16).toString('base64')}$${crypto.randomBytes(64).toString('base64')}`;
  async function verifyPassword(password, stored) {
    const [scheme, saltB64, hashB64] = String(stored || DUMMY_HASH).split('$');
    if (scheme !== 'scrypt') return false;
    const expected = Buffer.from(hashB64, 'base64');
    const actual = await scrypt(String(password), Buffer.from(saltB64, 'base64'), expected.length);
    return crypto.timingSafeEqual(actual, expected);
  }

  // ---------- validation ----------
  function validateCredentials(username, password) {
    if (!USERNAME_RE.test(String(username || ''))) return 'Username must be 3–32 characters: letters, numbers, dot, dash or underscore.';
    if (String(password || '').length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
    if (String(password).length > 200) return 'Password is too long.';
    return null;
  }
  const findByName = (username) => users.find((u) => u.username.toLowerCase() === String(username || '').toLowerCase());
  const findById = (id) => users.find((u) => u.id === id);
  const publicUser = (u) => u && { id: u.id, username: u.username, role: u.role, createdAt: u.createdAt };

  async function createUser(username, password, role = 'user') {
    const err = validateCredentials(username, password);
    if (err) throw Object.assign(new Error(err), { status: 400 });
    if (findByName(username)) throw Object.assign(new Error('That username is already taken.'), { status: 409 });
    const user = { id: newId(), username: String(username), role: role === 'admin' ? 'admin' : 'user', passwordHash: await hashPassword(password), createdAt: now() };
    users.push(user);
    saveUsers();
    return user;
  }

  // ---------- sessions ----------
  const tokenKey = (token) => crypto.createHash('sha256').update(token).digest('hex');
  function createSession(res, req, userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expires = now() + SESSION_DAYS * 864e5;
    sessions[tokenKey(token)] = { userId, expires };
    saveSessions();
    setCookie(res, req, token, SESSION_DAYS * 86400);
  }
  function setCookie(res, req, value, maxAge) {
    const parts = [`${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
    if (req.secure) parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
  }
  function readToken(req) {
    const header = req.headers.cookie || '';
    for (const part of header.split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === COOKIE) return v.join('=');
    }
    return null;
  }
  function destroySession(req, res) {
    const token = readToken(req);
    if (token) { delete sessions[tokenKey(token)]; saveSessions(); }
    setCookie(res, req, '', 0);
  }
  function destroyUserSessions(userId, exceptReq) {
    const keep = exceptReq && readToken(exceptReq) ? tokenKey(readToken(exceptReq)) : null;
    for (const [k, s] of Object.entries(sessions)) if (s.userId === userId && k !== keep) delete sessions[k];
    saveSessions();
  }

  // Attaches req.user when a valid session cookie is present.
  function sessionMiddleware(req, res, next) {
    const token = readToken(req);
    if (token) {
      const s = sessions[tokenKey(token)];
      if (s && s.expires > now()) req.user = findById(s.userId) || null;
      else if (s) { delete sessions[tokenKey(token)]; saveSessions(); }
    }
    next();
  }

  // Blocks state-changing requests made by other websites.
  function sameOrigin(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    let host;
    try { host = new URL(origin).host; } catch { return res.status(403).json({ error: 'Bad origin' }); }
    const allowed = [req.headers.host, req.headers['x-forwarded-host']].filter(Boolean).flatMap((h) => h.split(',').map((x) => x.trim()));
    if (!allowed.includes(host)) return res.status(403).json({ error: 'Cross-site request blocked' });
    next();
  }

  const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please log in' }));
  const requireAdmin = (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in' });
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
    next();
  };
  // For HTML pages: redirect to the login (or first-run setup) page.
  const requirePage = (req, res, next) => {
    if (req.user) return next();
    res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  };

  // ---------- brute-force protection ----------
  const failures = new Map();
  const WINDOW = 15 * 60 * 1000, MAX_FAILS = 10;
  function tooManyAttempts(req) {
    const f = failures.get(req.ip);
    if (!f || f.since + WINDOW < now()) return false;
    return f.count >= MAX_FAILS;
  }
  function recordFailure(req) {
    const f = failures.get(req.ip);
    if (!f || f.since + WINDOW < now()) failures.set(req.ip, { count: 1, since: now() });
    else f.count++;
  }

  // ---------- invites ----------
  function createInvite(createdBy, days = 7) {
    const invite = { code: crypto.randomBytes(18).toString('base64url'), createdBy, createdAt: now(), expires: now() + days * 864e5, usedBy: null, usedAt: null };
    invites.push(invite);
    saveInvites();
    return invite;
  }
  const findInvite = (code) => invites.find((i) => i.code === code && !i.usedBy && i.expires > now());

  // ---------- routes ----------
  function routes(app) {
    const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
      if (e.status) return res.status(e.status).json({ error: e.message });
      next(e);
    });

    app.get('/api/auth/state', (req, res) => res.json({ setupNeeded: users.length === 0, user: publicUser(req.user) || null }));

    app.post('/api/auth/setup', wrap(async (req, res) => {
      if (users.length) return res.status(409).json({ error: 'Setup is already done. Please log in.' });
      const { username, password } = req.body || {};
      const user = await createUser(username, password, 'admin');
      onFirstAdmin(user);
      createSession(res, req, user.id);
      res.status(201).json({ user: publicUser(user) });
    }));

    app.post('/api/auth/login', wrap(async (req, res) => {
      if (tooManyAttempts(req)) return res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });
      const { username, password } = req.body || {};
      const user = findByName(username);
      const ok = await verifyPassword(password || '', user && user.passwordHash);
      if (!user || !ok) {
        recordFailure(req);
        return res.status(401).json({ error: 'Wrong username or password.' });
      }
      failures.delete(req.ip);
      createSession(res, req, user.id);
      res.json({ user: publicUser(user) });
    }));

    app.post('/api/auth/logout', (req, res) => { destroySession(req, res); res.json({ ok: true }); });

    app.get('/api/auth/invite/:code', (req, res) => {
      const inv = findInvite(req.params.code);
      if (!inv) return res.status(404).json({ error: 'This invite link is invalid, used or expired.' });
      const by = findById(inv.createdBy);
      res.json({ ok: true, invitedBy: by ? by.username : null, expires: inv.expires });
    });

    app.post('/api/auth/register', wrap(async (req, res) => {
      if (tooManyAttempts(req)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
      const { code, username, password } = req.body || {};
      const inv = findInvite(String(code || ''));
      if (!inv) { recordFailure(req); return res.status(404).json({ error: 'This invite link is invalid, used or expired.' }); }
      const user = await createUser(username, password, 'user');
      inv.usedBy = user.id;
      inv.usedAt = now();
      saveInvites();
      createSession(res, req, user.id);
      res.status(201).json({ user: publicUser(user) });
    }));

    app.post('/api/account/password', requireUser, wrap(async (req, res) => {
      const { current, next: pw } = req.body || {};
      if (!(await verifyPassword(current || '', req.user.passwordHash))) return res.status(400).json({ error: 'Your current password is wrong.' });
      const err = validateCredentials(req.user.username, pw);
      if (err) return res.status(400).json({ error: err });
      req.user.passwordHash = await hashPassword(pw);
      saveUsers();
      destroyUserSessions(req.user.id, req);
      res.json({ ok: true });
    }));

    // ----- admin -----
    app.get('/api/admin/users', requireAdmin, (req, res) => {
      const counts = countDesigns();
      res.json(users.map((u) => ({ ...publicUser(u), designs: counts[u.id] || 0 })));
    });
    app.post('/api/admin/users', requireAdmin, wrap(async (req, res) => {
      const { username, password, role } = req.body || {};
      const user = await createUser(username, password, role);
      res.status(201).json(publicUser(user));
    }));
    app.patch('/api/admin/users/:id', requireAdmin, wrap(async (req, res) => {
      const user = findById(req.params.id);
      if (!user) return res.status(404).json({ error: 'User not found' });
      const { role, password } = req.body || {};
      if (role !== undefined) {
        const nextRole = role === 'admin' ? 'admin' : 'user';
        if (user.role === 'admin' && nextRole !== 'admin' && users.filter((u) => u.role === 'admin').length === 1) {
          return res.status(400).json({ error: 'There must be at least one admin.' });
        }
        user.role = nextRole;
      }
      if (password !== undefined) {
        const err = validateCredentials(user.username, password);
        if (err) return res.status(400).json({ error: err });
        user.passwordHash = await hashPassword(password);
        destroyUserSessions(user.id);
      }
      saveUsers();
      res.json(publicUser(user));
    }));
    app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
      const user = findById(req.params.id);
      if (!user) return res.status(404).json({ error: 'User not found' });
      if (user.id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account.' });
      users = users.filter((u) => u.id !== user.id);
      saveUsers();
      destroyUserSessions(user.id);
      onUserDeleted(user);
      res.json({ ok: true });
    });

    app.get('/api/admin/invites', requireAdmin, (req, res) => {
      res.json(invites.filter((i) => i.expires > now() || i.usedBy).slice(-50).reverse().map((i) => ({
        code: i.code, createdAt: i.createdAt, expires: i.expires,
        createdBy: (findById(i.createdBy) || {}).username || null,
        usedBy: i.usedBy ? (findById(i.usedBy) || { username: '(deleted user)' }).username : null, usedAt: i.usedAt,
      })));
    });
    app.post('/api/admin/invites', requireAdmin, (req, res) => {
      const days = Math.max(1, Math.min(30, parseInt((req.body || {}).days, 10) || 7));
      const inv = createInvite(req.user.id, days);
      res.status(201).json({ code: inv.code, expires: inv.expires });
    });
    app.delete('/api/admin/invites/:code', requireAdmin, (req, res) => {
      invites = invites.filter((i) => i.code !== req.params.code);
      saveInvites();
      res.json({ ok: true });
    });
  }

  // Hooks the server fills in (data ownership lives there).
  let onFirstAdmin = () => {};
  let onUserDeleted = () => {};
  let countDesigns = () => ({});

  async function bootstrapAdmin(username, password) {
    if (users.length || !username || !password) return null;
    const user = await createUser(username, password, 'admin');
    onFirstAdmin(user);
    return user;
  }

  return {
    sessionMiddleware, sameOrigin, requireUser, requireAdmin, requirePage, routes, bootstrapAdmin,
    hasUsers: () => users.length > 0,
    listUsers: () => users.map(publicUser),
    userById: (id) => publicUser(findById(id)),
    firstAdmin: () => users.find((u) => u.role === 'admin') || null,
    setHooks(h) {
      if (h.onFirstAdmin) onFirstAdmin = h.onFirstAdmin;
      if (h.onUserDeleted) onUserDeleted = h.onUserDeleted;
      if (h.countDesigns) countDesigns = h.countDesigns;
    },
  };
}

module.exports = { createAuth };
