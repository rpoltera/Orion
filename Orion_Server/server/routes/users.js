'use strict';
/**
 * Orion Users Routes
 * /api/auth/*, /api/users/*, /api/groups/*, /api/setup/*
 */

const express = require('express');
const crypto  = require('crypto');
const { v4: uuidv4 } = require('uuid');
const orionAuth = require('../auth');
const {
  resolveAccess,
  collectionVisibleToUser,
  itemVisibleToUser,
  customLibraryVisibleToUser,
} = require('../services/media-access');

const RATING_ORDER = ['G','TV-G','TV-Y','TV-Y7','PG','TV-PG','PG-13','TV-14','R','TV-MA','NC-17','NR','UNRATED'];

// ── Password hashing ─────────────────────────────────────────────
// Format: scrypt$<saltHex>$<hashHex>
// Legacy format (bare 64-char hex) is sha256 with a fixed salt; still
// verified for backward compatibility and upgraded on next login.
const _LEGACY_SALT = 'orion_salt_2024';
const SCRYPT_KEYLEN = 64;

function _legacyHash(pin) {
  return crypto.createHash('sha256').update(pin + _LEGACY_SALT).digest('hex');
}

/** Hash a new password. Always scrypt with a fresh random salt. */
function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, SCRYPT_KEYLEN).toString('hex');
  return 'scrypt$' + salt + '$' + hash;
}

/** Constant-time compare of two hex strings of equal length. */
function _safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/** Verify a supplied password against a stored hash of either format. */
function verifyPin(pin, stored) {
  if (!stored) return false;
  if (String(stored).startsWith('scrypt$')) {
    const parts = String(stored).split('$');
    if (parts.length !== 3) return false;
    const [, salt, expected] = parts;
    let actual;
    try {
      actual = crypto.scryptSync(String(pin), salt, SCRYPT_KEYLEN).toString('hex');
    } catch (_) { return false; }
    return _safeEqual(actual, expected);
  }
  // Legacy sha256
  return _safeEqual(_legacyHash(String(pin)), stored);
}

/** True when the stored hash uses the old scheme and should be upgraded. */
function needsUpgrade(stored) {
  return !!stored && !String(stored).startsWith('scrypt$');
}

// Brute force protection
const _loginAttempts = new Map();
function checkBruteForce(ip) {
  const a = _loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
  if (Date.now() < a.lockedUntil) return { locked: true, remaining: Math.ceil((a.lockedUntil - Date.now()) / 1000) };
  return { locked: false };
}
function recordLoginFailure(ip) {
  const a = _loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
  a.count++;
  if (a.count >= 10) a.lockedUntil = Date.now() + 15 * 60 * 1000;
  else if (a.count >= 5) a.lockedUntil = Date.now() + 60 * 1000;
  _loginAttempts.set(ip, a);
}
function recordLoginSuccess(ip) { _loginAttempts.delete(ip); }
setInterval(() => { const now = Date.now(); for (const [k,v] of _loginAttempts) if (now > v.lockedUntil + 60000 && v.count < 5) _loginAttempts.delete(k); }, 60 * 60 * 1000);

module.exports = function usersRoutes({ db, io, saveDB }) {
  const router = express.Router();

  // ── Setup ────────────────────────────────────────────────────────────────────
  router.get('/setup/status', (_, res) => res.json({ needsSetup: db.users.length === 0 }));

  router.post('/setup/init', (req, res) => {
    if (db.users.length > 0) return res.status(403).json({ error: 'Setup already completed' });
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
    if (username.length < 2) return res.status(400).json({ error: 'Username must be at least 2 characters' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    const admin = {
      id: uuidv4(), name: username, password: hashPin(password),
      role: 'admin', avatar: '👑', groupIds: [],
      mediaAccess: { all: true, movies: [], tvShows: [], music: [], musicVideos: [], collections: [], customLibraries: [], liveChannels: [], iptvChannels: [] },
      createdAt: new Date().toISOString(),
    };
    db.users.push(admin);
    saveDB();
    console.log(`[Setup] Admin account created for: ${username}`);
    const token = orionAuth.issueToken(admin);
    res.json({ ok: true, token, user: { ...admin, password: undefined } });
  });

  // ── Auth ──────────────────────────────────────────────────────────────────────
  router.post('/auth/login', (req, res) => {
    const ip = req.ip;
    const bf = checkBruteForce(ip);
    if (bf.locked) return res.status(429).json({ error: `Too many failed attempts. Try again in ${bf.remaining}s` });
    const { name, password, pin } = req.body;
    const credential = password || pin;
    if (!name || !credential) return res.status(400).json({ error: 'Username and password required' });
    const user = db.users.find(u => u.name.toLowerCase() === name.toLowerCase());
    if (!user) { recordLoginFailure(ip); return res.status(401).json({ error: 'Invalid username or password' }); }
    const storedHash = user.password || user.pin;
    if (!verifyPin(String(credential), storedHash)) { recordLoginFailure(ip); return res.status(401).json({ error: 'Invalid username or password' }); }

    // Transparent upgrade: re-hash legacy sha256 credentials with scrypt.
    if (needsUpgrade(storedHash)) {
      user.password = hashPin(String(credential));
      delete user.pin;
      try { saveDB(); } catch (_) {}
      console.log('[Auth] Upgraded password hash for user:', user.name);
    }
    recordLoginSuccess(ip);
    const token = orionAuth.issueToken(user);
    res.json({ ok: true, token, user: { ...user, password: undefined, pin: undefined } });
  });

  // ── Content ratings ───────────────────────────────────────────────────────────
  router.get('/content-ratings', (_, res) => res.json({ ratings: RATING_ORDER }));

  const _isAdmin = (req) => (req.orionUser && req.orionUser.role === 'admin');

  // ── Users ─────────────────────────────────────────────────────────────────────
  router.get('/users', (_, res) => res.json({ users: db.users.map(u => ({ ...u, pin: undefined, password: undefined })) }));

  router.get('/users/:id', (req, res) => {
    const user = db.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Not found' });
    res.json({ ...user, pin: undefined, password: undefined });
  });

  router.post('/users', (req, res) => {
    const { name, password, pin, role, avatar, groupIds, mediaAccess, maxRating } = req.body;
    const credential = password || pin;
    if (!name || !credential) return res.status(400).json({ error: 'name and password required' });
    if (db.users.find(u => u.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'User already exists' });
    const user = {
      id: uuidv4(), name, password: hashPin(String(credential)),
      // role/groupIds are security-relevant: only admins may set them
      role: _isAdmin(req) ? (role || 'user') : 'user',
      avatar: avatar || '👤',
      groupIds: _isAdmin(req) ? (groupIds || []) : [],
      mediaAccess: _isAdmin(req) ? (mediaAccess || { all: false, movies: [], tvShows: [], music: [], musicVideos: [], collections: [], customLibraries: [], liveChannels: [], iptvChannels: [] }) : { all: false, movies: [], tvShows: [], music: [], musicVideos: [], collections: [], customLibraries: [], liveChannels: [], iptvChannels: [] },
      maxRating: maxRating || null,
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    saveDB();
    res.json({ ...user, password: undefined });
  });

  router.put('/users/:id', (req, res) => {
    const idx = db.users.findIndex(u => u.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    const { password, pin, ...updates } = req.body;
    const credential = password || pin;
    // Self-service password change is fine; role/group/mediaAccess changes require admin
    if (!_isAdmin(req)) {
      delete updates.role;
      delete updates.groupIds;
      delete updates.mediaAccess;
      delete updates.maxRating;
    }
    if (credential) updates.password = hashPin(String(credential));
    db.users[idx] = { ...db.users[idx], ...updates };
    saveDB();
    res.json({ ...db.users[idx], password: undefined, pin: undefined });
  });

  router.delete('/users/:id', (req, res) => {
    if (!_isAdmin(req)) return res.status(403).json({ error: 'Admin only' });
    const target = db.users.find(u => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Not found' });
    if (target.role === 'admin' && db.users.filter(u => u.role === 'admin').length <= 1)
      return res.status(403).json({ error: 'Cannot delete the last admin' });
    db.users = db.users.filter(u => u.id !== req.params.id);
    saveDB();
    res.json({ ok: true });
  });

  router.put('/users/:id/access', (req, res) => {
    if (!_isAdmin(req)) return res.status(403).json({ error: 'Admin only' });
    const user = db.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Not found' });
    user.mediaAccess = { ...user.mediaAccess, ...req.body };
    saveDB();
    res.json({ ok: true, mediaAccess: user.mediaAccess });
  });

  router.get('/users/:id/library', (req, res) => {
    const user = db.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Not found' });
    const access = resolveAccess(db, user);
    res.json({
      movies:      (db.movies || []).filter(m => itemVisibleToUser(db, m, 'movies', user, access)),
      tvShows:     (db.tvShows || []).filter(m => itemVisibleToUser(db, m, 'tvShows', user, access)),
      music:       (db.music || []).filter(m => itemVisibleToUser(db, m, 'music', user, access)),
      musicVideos: (db.musicVideos || []).filter(m => itemVisibleToUser(db, m, 'musicVideos', user, access)),
      collections: (db.collections || []).filter(c => collectionVisibleToUser(c, user, access)),
      customLibraries: (db.customLibraries || []).filter(l => customLibraryVisibleToUser(l, user, access, db)),
    });
  });

  // ── Groups ────────────────────────────────────────────────────────────────────
  router.get('/groups', (_, res) => res.json({ groups: db.groups || [] }));

  router.post('/groups', (req, res) => {
    if (!_isAdmin(req)) return res.status(403).json({ error: 'Admin only' });
    const { name, color, mediaAccess } = req.body;
    if (!name) return res.status(400).json({ error: 'name required' });
    const group = {
      id: uuidv4(), name, color: color || '#0063e5',
      mediaAccess: mediaAccess || { all: false, movies: [], tvShows: [], music: [], musicVideos: [], collections: [], customLibraries: [], liveChannels: [], iptvChannels: [] },
      createdAt: new Date().toISOString(),
    };
    if (!db.groups) db.groups = [];
    db.groups.push(group);
    saveDB();
    res.json(group);
  });

  router.put('/groups/:id', (req, res) => {
    if (!_isAdmin(req)) return res.status(403).json({ error: 'Admin only' });
    const idx = (db.groups || []).findIndex(g => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    db.groups[idx] = { ...db.groups[idx], ...req.body };
    saveDB();
    res.json(db.groups[idx]);
  });

  router.put('/groups/:id/access', (req, res) => {
    if (!_isAdmin(req)) return res.status(403).json({ error: 'Admin only' });
    const group = (db.groups || []).find(g => g.id === req.params.id);
    if (!group) return res.status(404).json({ error: 'Not found' });
    group.mediaAccess = { ...group.mediaAccess, ...req.body };
    saveDB();
    res.json({ ok: true, mediaAccess: group.mediaAccess });
  });

  router.delete('/groups/:id', (req, res) => {
    if (!_isAdmin(req)) return res.status(403).json({ error: 'Admin only' });
    db.groups = (db.groups || []).filter(g => g.id !== req.params.id);
    db.users.forEach(u => { u.groupIds = (u.groupIds || []).filter(id => id !== req.params.id); });
    saveDB();
    res.json({ ok: true });
  });

  return router;
};
