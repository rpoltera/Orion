'use strict';
/**
 * Orion Users Routes
 * /api/auth/*, /api/users/*, /api/groups/*, /api/setup/*
 */

const express = require('express');
const crypto  = require('crypto');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const orionAuth = require('../auth');
const { PasswordResets, isAddress, asPhone } = require('../services/password-resets');
const { Invitations, LONGEST_NAME } = require('../services/invitations');
const { TwoStep } = require('../services/two-step');
const {
  resolveAccess,
  collectionVisibleToUser,
  itemVisibleToUser,
  customLibraryVisibleToUser,
} = require('../services/media-access');

const SHORTEST_PASSWORD = 8;
const OWN_PROFILE = ['name', 'avatar'];                 // what somebody who is no admin can change about themself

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

/** What somebody typed: the password and, with two-step sign-in, the code. A TV has no box for the code, so there it follows the password. */
function credentialsOf({ code }, typed, stored, guarded) {
  if (verifyPin(typed, stored)) return { right: true, typedPassword: typed, code };
  const [, password, behind] = (guarded && !code && /^(.+?)\s*(\d{6})$/s.exec(typed)) || [];
  return { right: Boolean(password) && verifyPin(password, stored), typedPassword: password, code: behind };
}

/** True when the stored hash uses the old scheme and should be upgraded. */
function needsUpgrade(stored) {
  return !!stored && !String(stored).startsWith('scrypt$');
}

// Brute force protection
const _loginAttempts = new Map();
/** Behind a tunnel every visitor has the tunnel's address; count each one apart. */
const addressOf = req => req.visitorAddress || req.ip;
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

module.exports = function usersRoutes({
  db, io, saveDB, PATHS, outsideCheck,
  resets = new PasswordResets({ file: path.join(PATHS.DATA_DIR, 'password-mail.json') }),
  invitations = new Invitations({ file: path.join(PATHS.DATA_DIR, 'invitations.json'), post: resets, address: () => outsideCheck?.best || '' }),
  twoStep = new TwoStep({ file: path.join(PATHS.DATA_DIR, 'two-step.json') }),
  signIns = { note() {} },
}) {
  const router = express.Router();

  /** A user as others may see them; only an admin sees how to reach them. */
  const shown = ({ password, pin, reset, email, phone, ...user }, toAdmin = false) => (toAdmin ? { ...user, email: email || '', phone: phone || '' } : user);
  /** What is wrong with a new email address or mobile number, or ''. */
  const contactProblem = ({ email, phone }) => (email && !isAddress(email) ? 'That is not an email address' : phone && !asPhone(phone) ? 'That is not a mobile number. Start with + and the country code outside the US.' : '');
  const { asker, adminOnly } = orionAuth;
  const byAdmin = req => asker(req)?.role === 'admin';
  const tooShort = password => String(password || '').length < SHORTEST_PASSWORD;
  const TOO_SHORT = { error: `The password needs at least ${SHORTEST_PASSWORD} characters` };
  /** A new password ends every sign-in made with the old one. */
  const setPassword = (user, password) => {
    user.password = hashPin(String(password));
    delete user.pin;
    delete user.reset;
    delete user.mustChangePassword;      // from before passwords were for admins only
    orionAuth.revokeAllForUser(user.id);
    saveDB();
  };

  const isTaken = name => db.users.some(user => user.name.toLowerCase() === name.toLowerCase());
  const addUser = ({ name, password, role, avatar, groupIds, mediaAccess, maxRating, kid, email, phone }) => {
    const user = {
      id: uuidv4(), name, password: hashPin(String(password)),
      role: role || 'user',
      avatar: avatar || '👤',
      groupIds: groupIds || [],
      mediaAccess: mediaAccess || { all: false, movies: [], tvShows: [], music: [], musicVideos: [], collections: [], customLibraries: [], liveChannels: [], iptvChannels: [] },
      maxRating: maxRating || null,
      kid: Boolean(kid) && role !== 'admin',
      email: email || '',
      phone: asPhone(phone),
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    saveDB();
    return user;
  };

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
    const ip = addressOf(req);
    const bf = checkBruteForce(ip);
    if (bf.locked) return res.status(429).json({ error: `Too many failed attempts. Try again in ${bf.remaining}s` });
    const { name, password, pin } = req.body;
    const credential = password || pin;
    if (!name || !credential) return res.status(400).json({ error: 'Username and password required' });
    const user = db.users.find(u => u.name.toLowerCase() === name.toLowerCase());
    if (!user) { recordLoginFailure(ip); return res.status(401).json({ error: 'Invalid username or password' }); }
    const storedHash = user.password || user.pin, guarded = twoStep.isOn(user.id);
    const { right, typedPassword, code } = credentialsOf(req.body, String(credential), storedHash, guarded);
    if (!right) { recordLoginFailure(ip); return res.status(401).json({ error: 'Invalid username or password' }); }
    if (guarded && !code) return res.status(401).json({ error: 'Type the 6-digit code from your authenticator app. On a TV, put it right after your password.', code: 'TWO_STEP' });
    if (guarded && !twoStep.accepts(user.id, code)) { recordLoginFailure(ip); return res.status(401).json({ error: 'That code is not right, or it was used already. Type the newest one.', code: 'TWO_STEP' }); }

    // Transparent upgrade: re-hash legacy sha256 credentials with scrypt.
    if (needsUpgrade(storedHash)) {
      user.password = hashPin(typedPassword);
      delete user.pin;
      try { saveDB(); } catch (_) {}
      console.log('[Auth] Upgraded password hash for user:', user.name);
    }
    recordLoginSuccess(ip);
    const token = orionAuth.issueToken(user);
    signIns.note(user, token, req);
    res.json({ ok: true, token, user: shown(user) });
  });

  // The owner chose how: an admin has a link sent, which only the user gets, or an admin sets the new password.
  // ── Passwords ────────────────────────────────────────────────────────────────
  router.post('/auth/reset', (req, res) => {
    const bf = checkBruteForce(addressOf(req));
    if (bf.locked) return res.status(429).json({ error: `Too many failed attempts. Try again in ${bf.remaining}s` });
    const user = resets.owner(db.users, req.body.token);
    if (!user) { recordLoginFailure(addressOf(req)); return res.status(400).json({ error: 'This link was already used or is too old. Ask for a new one.' }); }
    if (tooShort(req.body.password)) return res.status(400).json(TOO_SHORT);
    setPassword(user, req.body.password);
    recordLoginSuccess(addressOf(req));
    res.json({ ok: true, name: user.name });
  });

  // ── Invitations ──────────────────────────────────────────────────────────────
  const INVITATION_OVER = { error: 'This invitation is over. Ask for a new one.' };
  router.get('/invitations', adminOnly, (_, res) => res.json(invitations.shown()));

  router.post('/invitations', adminOnly, async (req, res) => {
    try { res.json(await invitations.create(req.body, asker(req).name)); } catch (error) { res.status(400).json({ error: error.message }); }
  });

  router.post('/invitations/:id/renew', adminOnly, async (req, res) => {
    try { res.json(await invitations.renew(req.params.id)); } catch (error) { res.status(400).json({ error: error.message }); }
  });

  router.delete('/invitations/:id', adminOnly, (req, res) => { invitations.cancel(req.params.id); res.json({ ok: true }); });

  router.post('/auth/invitation', (req, res) => {
    const welcome = invitations.welcome(req.body.token);
    return welcome ? res.json(welcome) : res.status(404).json(INVITATION_OVER);
  });

  router.post('/auth/join', (req, res) => {
    const bf = checkBruteForce(addressOf(req));
    if (bf.locked) return res.status(429).json({ error: `Too many failed attempts. Try again in ${bf.remaining}s` });
    const invitation = invitations.find(req.body.token);
    if (!invitation || invitation.joined) { recordLoginFailure(addressOf(req)); return res.status(404).json(INVITATION_OVER); }
    const name = String(req.body.name || '').trim();
    if (name.length < 2 || name.length > LONGEST_NAME) return res.status(400).json({ error: `Choose a name with 2 to ${LONGEST_NAME} characters` });
    if (tooShort(req.body.password)) return res.status(400).json(TOO_SHORT);
    if (isTaken(name)) return res.status(409).json({ error: 'Somebody here has that name already. Choose another one.' });
    invitations.use(invitation.id, name);          // before anything else: a link makes one user
    const { access: mediaAccess, maxRating, email, phone } = invitation;
    const user = addUser({ name, password: req.body.password, role: 'user', mediaAccess, maxRating, email, phone });
    recordLoginSuccess(addressOf(req));
    const token = orionAuth.issueToken(user);
    signIns.note(user, token, req, true);
    res.json({ ok: true, token, user: shown(user) });
  });

  router.get('/password-mail', adminOnly, (_, res) => res.json(resets.shown()));

  router.put('/password-mail', adminOnly, (req, res) => {
    try { res.json(resets.save(req.body)); } catch (error) { res.status(400).json({ error: error.message }); }
  });

  router.post('/password-mail/test', adminOnly, async (req, res) => {
    try { await resets.test(req.body.way, req.body.to); res.json({ ok: true }); } catch (error) { res.status(502).json({ error: error.message }); }
  });

  router.post('/users/:id/reset-link', adminOnly, async (req, res) => {
    const user = db.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Not found' });
    try { const way = await resets.sendLink(user, req.body.way); saveDB(); res.json({ ok: true, way }); } catch (error) { res.status(502).json({ error: error.message }); }
  });

  router.post('/users/:id/password', adminOnly, (req, res) => {
    const user = db.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Not found' });
    const own = user.id === asker(req).userId;
    if (!own && !resets.byAdmin) return res.status(403).json({ error: 'Send them a reset link instead' });
    if (own && !verifyPin(String(req.body.current || ''), user.password || user.pin)) return res.status(403).json({ error: 'That is not your current password' });
    if (tooShort(req.body.password)) return res.status(400).json(TOO_SHORT);
    setPassword(user, req.body.password);
    res.json({ ok: true, ...(own && { token: orionAuth.issueToken(user) }) });
  });

  // ── Content ratings ───────────────────────────────────────────────────────────
  router.get('/content-ratings', (_, res) => res.json({ ratings: RATING_ORDER }));

  const _isAdmin = (req) => (req.orionUser && req.orionUser.role === 'admin');

  // ── Users ─────────────────────────────────────────────────────────────────────
  router.get('/users', (req, res) => { const toAdmin = byAdmin(req); res.json({ users: db.users.map(u => shown(u, toAdmin)) }); });

  router.get('/users/:id', (req, res) => {
    const user = db.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'Not found' });
    res.json(shown(user, byAdmin(req)));
  });

  router.post('/users', (req, res) => {
    if (!_isAdmin(req)) return res.status(403).json({ error: 'Admin only' });
    const { name, password, pin } = req.body;
    const credential = password || pin;
    if (!name || !credential) return res.status(400).json({ error: 'name and password required' });
    const problem = contactProblem(req.body);
    if (problem) return res.status(400).json({ error: problem });
    if (isTaken(name)) return res.status(409).json({ error: 'User already exists' });
    res.json(shown(addUser({ ...req.body, password: credential }), true));
  });

  router.put('/users/:id', (req, res) => {
    if (!_isAdmin(req) && req.orionUser?.userId !== req.params.id) return res.status(403).json({ error: 'You can only change your own profile' });
    const idx = db.users.findIndex(u => u.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    // Passwords and links have their own ways above.
    const { id: _, password, pin, reset, mustChangePassword, ...asked } = req.body;
    const updates = _isAdmin(req) ? asked : Object.fromEntries(OWN_PROFILE.filter(key => key in asked).map(key => [key, asked[key]]));
    const problem = contactProblem(updates);
    if (problem) return res.status(400).json({ error: problem });
    if ('phone' in updates) updates.phone = asPhone(updates.phone);
    const was = db.users[idx];
    if (was.role === 'admin' && updates.role && updates.role !== 'admin' && db.users.filter(u => u.role === 'admin').length <= 1)
      return res.status(403).json({ error: 'Orion needs at least one admin' });
    db.users[idx] = { ...was, ...updates };
    if (db.users[idx].role !== was.role) orionAuth.setRole(was.id, db.users[idx].role);
    saveDB();
    res.json(shown(db.users[idx], _isAdmin(req)));
  });

  router.delete('/users/:id', (req, res) => {
    if (!_isAdmin(req)) return res.status(403).json({ error: 'Admin only' });
    const target = db.users.find(u => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Not found' });
    if (target.role === 'admin' && db.users.filter(u => u.role === 'admin').length <= 1)
      return res.status(403).json({ error: 'Cannot delete the last admin' });
    db.users = db.users.filter(u => u.id !== req.params.id);
    orionAuth.revokeAllForUser(target.id);
    twoStep.turnOff(target.id);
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
module.exports.verifyPin = verifyPin;
