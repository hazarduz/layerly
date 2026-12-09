'use strict';

// In-app updates: checks GitHub Releases for newer versions and, when the Docker
// socket is mounted, installs them with one click through a short-lived helper
// container (Layerly can't replace its own container while it is running).
const os = require('os');
const path = require('path');
const { readJSON, writeJSON } = require('./store');
const { docker, demuxLogs, hasDocker, SOCKET } = require('./docker');

const VERSION = require('../package.json').version;
const REPO = process.env.UPDATE_REPO || 'hazarduz/layerly';
const HELPER_LABEL = 'layerly.update-helper';

const mode = () => (hasDocker() ? 'docker' : 'manual');

function parseVersion(s) {
  const m = String(s).match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
}
function cmpVersion(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

// Every check asks GitHub straight away, so a new release shows up on the next page load. Layerly
// sends the ETag of the last answer: GitHub replies "not modified" (304), which doesn't count
// towards its limit of 60 checks an hour per network, unless the list of releases changed.
let cache = null; // { at, etag, releases }
const MIN_GAP_MS = 15000; // several admins / tabs loading at once share one request

function toRelease(r) {
  const v = parseVersion(r.tag_name);
  return v && !r.draft && !r.prerelease
    ? { v, version: v.join('.'), name: r.name || r.tag_name, notes: (r.body || '').trim(), publishedAt: r.published_at, url: r.html_url }
    : null;
}

async function fetchReleases() {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'Layerly-Updater' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  if (cache && cache.etag) headers['If-None-Match'] = cache.etag;
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, { headers, signal: AbortSignal.timeout(20000) });
  if (res.status === 304 && cache) return { ...cache, at: Date.now() };
  if (res.status === 404) throw new Error(`Couldn't find releases for ${REPO} on GitHub.`);
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = new Date(Number(res.headers.get('x-ratelimit-reset')) * 1000);
    const when = Number.isNaN(reset.getTime()) ? 'within the hour' : `after ${reset.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
    throw new Error(`GitHub's limit on update checks from your network was reached. Try again ${when}.`);
  }
  if (!res.ok) throw new Error(`GitHub returned ${res.status}`);
  const releases = (await res.json()).map(toRelease).filter(Boolean).sort((a, b) => cmpVersion(b.v, a.v));
  return { at: Date.now(), etag: res.headers.get('etag'), releases };
}

/** Returns { current, latest, changes[], mode }: changes = every release newer than the running one, newest first. */
async function checkForUpdate({ force = false } = {}) {
  if (force || !cache || Date.now() - cache.at > MIN_GAP_MS) {
    try {
      cache = await fetchReleases();
    } catch (e) {
      if (!cache) throw e; // otherwise keep using the last answer (e.g. GitHub briefly unreachable)
    }
  }
  const cur = parseVersion(VERSION) || [0, 0, 0];
  const changes = cache.releases.filter((r) => cmpVersion(r.v, cur) > 0).map(({ v, ...r }) => r);
  return { current: cur.join('.'), latest: changes[0] || null, changes, mode: mode() };
}

/** Layerly's own container (its hostname is the container ID unless a hostname was set). */
async function ownContainer() {
  for (const id of [os.hostname(), process.env.LAYERLY_CONTAINER, 'layerly'].filter(Boolean)) {
    try { return await docker('GET', `/containers/${encodeURIComponent(id)}/json`); } catch { /* try the next name */ }
  }
  throw new Error("Layerly couldn't find its own container in Docker. If you gave it a custom hostname, set LAYERLY_CONTAINER to the container's name.");
}

function createUpdater(dataDir) {
  const stateFile = path.join(dataDir, 'update.json');
  const getLast = () => readJSON(stateFile, null);
  const setLast = (v) => writeJSON(stateFile, v);

  /** Reads the result of finished update helpers, removes them, and reports whether one is still running. */
  async function collectHelpers() {
    if (mode() !== 'docker') return { running: false, last: getLast() };
    let running = false;
    const list = await docker('GET', `/containers/json?all=true&filters=${encodeURIComponent(JSON.stringify({ label: [HELPER_LABEL] }))}`).catch(() => []);
    for (const c of list || []) {
      const justCreated = c.State === 'created' && Date.now() / 1000 - c.Created < 60;
      if (c.State === 'running' || justCreated) { running = true; continue; }
      const logs = demuxLogs(await docker('GET', `/containers/${c.Id}/logs?stdout=true&stderr=true&tail=200`).catch(() => ''));
      const line = logs.split('\n').reverse().find((l) => l.startsWith('RESULT '));
      let result = { ok: false, message: 'The update helper stopped without saying why.' };
      try { if (line) result = JSON.parse(line.slice(7)); } catch { /* keep default */ }
      const steps = logs.split('\n').filter((l) => l.startsWith('[update] ')).map((l) => l.slice(9));
      setLast({ ...result, steps, version: VERSION, finishedAt: new Date().toISOString() });
      await docker('DELETE', `/containers/${c.Id}?force=true`).catch(() => {});
    }
    return { running, last: getLast() };
  }

  async function status() {
    return { version: VERSION, mode: mode(), ...(await collectHelpers()) };
  }

  /** Starts a helper container (from the image Layerly runs now) that pulls the new image and recreates Layerly. */
  async function apply(targetVersion) {
    if (mode() !== 'docker') throw new Error('One-click updates need the Docker socket. Update by redeploying instead (see the steps in the update window).');
    const { running } = await collectHelpers();
    if (running) throw new Error('An update is already in progress.');
    const self = await ownContainer();
    const socketOnHost = ((self.Mounts || []).find((m) => m.Destination === SOCKET) || {}).Source || SOCKET;
    const env = [`TARGET_CONTAINER=${self.Id}`, `DOCKER_SOCKET=${SOCKET}`];
    for (const k of ['REGISTRY_USERNAME', 'REGISTRY_TOKEN']) if (process.env[k]) env.push(`${k}=${process.env[k]}`);
    const helperBody = (image) => ({
      Image: image,
      Cmd: ['node', 'scripts/self-update.js'],
      User: '0:0',
      Env: env,
      Labels: { [HELPER_LABEL]: 'true' },
      Healthcheck: { Test: ['NONE'] },
      HostConfig: { Binds: [`${socketOnHost}:${SOCKET}`], NetworkMode: 'none', RestartPolicy: { Name: 'no' } },
    });
    const name = `layerly-update-${Date.now()}`;
    let helper;
    try {
      helper = await docker('POST', `/containers/create?name=${name}`, helperBody(self.Image));
    } catch (e) {
      if (e.status !== 404) throw e;
      // That exact image is no longer addressable by ID (e.g. its tag moved): use the image name instead.
      helper = await docker('POST', `/containers/create?name=${name}`, helperBody(self.Config.Image));
    }
    setLast({ ok: null, message: 'Updating…', target: targetVersion, startedAt: new Date().toISOString() });
    await docker('POST', `/containers/${helper.Id}/start`);
    return { message: `Downloading v${targetVersion}. Layerly will restart in a moment.` };
  }

  return { status, apply, collectHelpers };
}

module.exports = { VERSION, REPO, mode, parseVersion, cmpVersion, checkForUpdate, createUpdater };
