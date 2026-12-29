'use strict';
/**
 * Orion API authentication.
 *
 * Protects the control plane (/api/*) with a bearer token issued at login.
 *
 * At home, reading is open: TVs and players such as TiviMate or VLC cannot
 * send an Authorization header. From outside the home everything needs a
 * sign-in; services/outside-access.js sees to that before any route runs.
 *
 * Escape hatch: set ORION_DISABLE_AUTH=1 to bypass everything. Use this if
 * a UI build ships without token support and you lock yourself out.
 */

const { DATA_DIR } = require('./platform');
const crypto = require('crypto');

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const NEVER_EXPIRES = null; // survives the JSON token file, unlike Infinity

// token -> { userId, name, role, expires }
const _tokens = new Map();

/** The one rule for whether a sign-in still counts. */
function isLive(rec, now = Date.now()) {
  return rec.expires === NEVER_EXPIRES || now < rec.expires;
}

// Endpoints reachable without a token. Paths are relative to /api.
const PUBLIC_PATHS = [
  '/health',
  '/setup/status',
  '/setup/init',
  '/auth/login',
  '/auth/reset',      // the link in the email is the proof
  '/auth/invitation', '/auth/join',      // and so is the link of an invitation
  '/library/probe/status',
  '/users'           // GET only — login screen needs names + avatars
];

function isPublic(pathname, method) {
  for (const p of PUBLIC_PATHS) {
    if (pathname === p || pathname.startsWith(p + '?')) {
      // /users is public for GET only; POST/PUT/DELETE require auth
      if (p === '/users' && method !== 'GET') return false;
      return true;
    }
  }
  return false;
}

function issueToken(user) {
  const token = crypto.randomBytes(32).toString('hex');
  _tokens.set(token, {
    userId: user.id,
    name: user.name,
    role: user.role,
    expires: Date.now() + TOKEN_TTL_MS
  });
  persist();   // fix-10: save immediately, not just on the timer
  return token;
}

/** A TV has no keyboard to sign in with, so its sign-in lasts until revoked. */
function keepSignedIn(token) {
  const rec = lookup(token);
  if (!rec || rec.expires === NEVER_EXPIRES) return;
  rec.expires = NEVER_EXPIRES;
  persist();
}

function revokeToken(token) {
  return _tokens.delete(token);
}

/** Ends the one sign-in with this fingerprint (sha256 of its token). */
function revokeSigned(sign) {
  for (const token of _tokens.keys()) if (crypto.createHash('sha256').update(token).digest('hex') === sign) _tokens.delete(token);
  persist();
}

function revokeAllForUser(userId) {
  for (const [t, v] of _tokens) if (v.userId === userId) _tokens.delete(t);
  persist();
}

/** A changed role counts at once, also for sign-ins made before it. */
function setRole(userId, role) {
  for (const rec of _tokens.values()) if (rec.userId === userId) rec.role = role;
  persist();
}

function lookup(token) {
  const rec = _tokens.get(token);
  if (!rec) return null;
  if (!isLive(rec)) { _tokens.delete(token); return null; }
  return rec;
}

/** Persist tokens across restarts via the caller's saveDB mechanism. */
function serialize() {
  return Array.from(_tokens.entries())
    .filter(([, v]) => isLive(v));
}
function restore(entries) {
  if (!Array.isArray(entries)) return 0;
  let n = 0;
  for (const [t, v] of entries) {
    if (v && isLive(v)) { _tokens.set(t, v); n++; }
  }
  return n;
}

function middleware(req, res, next) {
  if (process.env.ORION_DISABLE_AUTH === '1') return next();

  // req.path here is relative to the /api mount point.
  if (isPublic(req.path, req.method)) return next();

  // Reads are open; mutations require a token. This closes the real
  // risk (a hostile page silently reconfiguring the server) without
  // breaking the many GETs the UI performs before login.
  // Set ORION_STRICT_AUTH=1 to require a token for reads as well.
  if (process.env.ORION_STRICT_AUTH !== '1' &&
      (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS')) {
    return next();
  }

  // Internal scheduler calls: loopback only, never proxied from outside.
  if (req.headers['x-orion-internal'] === '1') {
    const ip = req.ip || req.connection?.remoteAddress || '';
    if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') {
      return next();
    }
  }

  const hdr = req.headers.authorization || '';
  const token = hdr.startsWith('Bearer ')
    ? hdr.slice(7).trim()
    : (req.query.token || '');

  const rec = token ? lookup(token) : null;
  if (!rec) {
    return res.status(401).json({ error: 'Authentication required', code: 'NO_AUTH' });
  }

  req.orionUser = rec;
  next();
}

/** Drop expired tokens hourly. */
setInterval(() => {
  const now = Date.now();
  for (const [t, v] of _tokens) if (!isLive(v, now)) _tokens.delete(t);
}, 60 * 60 * 1000).unref?.();

// ── Persistence (fix-10) ─────────────────────────────────────────
// Without this every restart invalidates all sessions, which during
// active development means being logged out constantly.
const _fsMod = require('fs');
const _pathMod = require('path');

function _tokenStorePath() {
  const dir = DATA_DIR;
  return _pathMod.join(dir, 'auth-tokens.json');
}

function persist() {
  try {
    const file = _tokenStorePath();
    _fsMod.mkdirSync(_pathMod.dirname(file), { recursive: true });
    _fsMod.writeFileSync(file, JSON.stringify(serialize()), { mode: 0o600 });
  } catch (e) {
    console.error('[Auth] could not persist tokens:', e.message);
  }
}

function loadPersisted() {
  try {
    const file = _tokenStorePath();
    if (!_fsMod.existsSync(file)) return 0;
    const n = restore(JSON.parse(_fsMod.readFileSync(file, 'utf8')));
    if (n) console.log('[Auth] restored ' + n + ' active session(s)');
    return n;
  } catch (e) {
    console.error('[Auth] could not load tokens:', e.message);
    return 0;
  }
}

// Restore at module load, and flush periodically so a hard kill loses
// at most a few minutes of newly-issued tokens.
loadPersisted();
const _flush = setInterval(persist, 5 * 60 * 1000);
_flush.unref?.();
process.on('SIGTERM', persist);
process.on('SIGINT', persist);

/** Who is asking. Reads from the home network pass without a sign-in, so there the token still has to be looked at. */
const asker = req => req.orionUser || lookup(String(req.headers.authorization || '').replace(/^Bearer /, '').trim());
const adminOnly = (req, res, next) => (asker(req)?.role === 'admin' ? next() : res.status(403).json({ error: 'Admin only' }));

module.exports = { asker, adminOnly,
  middleware,
  persist,
  loadPersisted,
  issueToken,
  keepSignedIn,
  revokeToken,
  revokeAllForUser,
  revokeSigned,
  setRole,
  lookup,
  serialize,
  restore,
  PUBLIC_PATHS,
  TOKEN_TTL_MS
};
