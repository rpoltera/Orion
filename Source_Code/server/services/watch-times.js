'use strict';
/**
 * Watch times: when a device, or a person on it, may not play anything.
 *
 * Each TV is recognised by the id its app sends, by its sign-in, or by its address at home, in that order, so a new address
 * does not free it. The server's own clock decides. A rule closes certain hours, or allows so many minutes a day. Looking around stays possible; playing stops, also what is already on.
 */
const fs = require('fs');
const { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } = require('crypto');
const { chosenScreen, screenFor, inOneLine } = require('./watch-screen');

const MINUTE = 60 * 1000, DAY = 24 * 60 * MINUTE;
const FORGOTTEN_AFTER = 90 * DAY;
const WARN_MINUTES = 10;
/** Closed for now, which is neither a sign-in problem (401, 403) nor a fault of the server (5xx). */
const CLOSED = 423;
const LOOPBACK = /^(127\.|::1$|$)/;
const PIECE_OF = /^\/api\/hls\/([^/]+)\/.+/i;
const MOST_SESSIONS = 2000;
const APP_ID = /^[\w-]{8,64}$/;
const PIN = /^\d{4,8}$/;
const STOPPED_FOR = 90 * 1000;           // long enough for every player to notice
const WRONG_PINS = 5, PIN_REST = 5 * MINUTE;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Everything that brings a picture or sound, by whichever player. */
const PLAYING = [
  /^\/api\/(playback|hls)\/start\/?$/i, /^\/api\/hls\/[^/]+\/.+/i, /^\/api\/stream(\/|$)/i, /^\/api\/audio\//i,
  /^\/api\/roku\/(playback|stream|iptv)\/[^/]+/i, /^\/api\/roku\/scenes\/[^/]+\/.+/i,
  /^\/api\/sf\/channels\/[^/]+\/(watch|live-proxy)\/?$/i, /^\/api\/(cinema\/clip\/|clips\/stream|trailer-file|tv-trailer-file)/i,
  /^\/sf\/(stream|hls|presegs|preseg-file|preseg-channel)\//i,
];

/** Previews while looking around do not use up a daily limit. */
const PREVIEW = /^\/api\/(roku\/scenes|cinema\/clip|clips\/stream|trailer-file|tv-trailer-file)/i;
const STILL_PLAYING = 45 * 1000;         // a player asks for its next piece more often than this

const minutesOf = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
const dayOf = moment => `${moment.getFullYear()}-${moment.getMonth() + 1}-${moment.getDate()}`;
const midnightAfter = moment => new Date(moment.getFullYear(), moment.getMonth(), moment.getDate() + 1);
const asList = value => (Array.isArray(value) ? [...new Set(value.map(String))] : null);
const signOf = token => (token ? createHash('sha256').update(token).digest('hex').slice(0, 24) : '');

function kindOf(agent) {
  const text = String(agent || '');
  return /Roku/i.test(text) ? 'Roku' : /web0s|webos/i.test(text) ? 'LG TV' : /TiviMate/i.test(text) ? 'TiviMate' : /iPhone|iPad/.test(text) ? 'iPhone or iPad' : /Android/i.test(text) ? 'Android'
    : /Windows/i.test(text) ? 'Windows browser' : /Macintosh/i.test(text) ? 'Mac browser' : /Linux/i.test(text) ? 'Linux browser' : 'Player';
}

/** One rule: "not on these devices, for these people, on these days, between these times" or, with a limit, "no more than so many minutes a day". */
class Rule {
  constructor({ id, name, devices, people, days, from, until, limit, screen, on = true }) {
    this.id = id || randomUUID();
    this.name = String(name || '').trim().slice(0, 60);
    this.devices = devices === 'all' ? 'all' : asList(devices);
    this.people = people === 'everyone' || people === 'kids' ? people : asList(people);
    this.days = Array.isArray(days) ? [...new Set(days.map(Number))].filter(day => day >= 0 && day <= 6).sort() : [];
    this.limit = Math.round(Number(limit)) || 0;
    this.screen = chosenScreen(screen);
    Object.assign(this, { from, until, on: on !== false });
  }

  problem() {
    if (this.devices !== 'all' && !this.devices?.length) return 'Choose at least one device';
    if (this.people !== 'everyone' && this.people !== 'kids' && !this.people?.length) return 'Choose who it is for';
    if (!this.days.length) return 'Choose at least one day';
    if (this.limit) return this.limit >= 5 && this.limit < 1440 ? '' : 'Choose a time between 5 minutes and 24 hours';
    if (!CLOCK.test(this.from) || !CLOCK.test(this.until)) return 'Choose both times';
    return '';
  }

  concerns(device, user) {
    if (this.devices !== 'all' && !this.devices.includes(device?.id)) return false;
    if (this.people === 'everyone') return true;
    return Boolean(user) && (this.people === 'kids' ? Boolean(user.kid) : this.people.includes(user.id));
  }

  /** Whose minutes count together: a person's on all devices, or for everyone the device's. */
  counted(device, user) { return this.people === 'everyone' ? `device:${device?.id}` : `user:${user?.id}`; }

  /** When the stretch that covers this moment ends, or null. used: minutes watched on that day. One that goes past midnight belongs to the day it began. */
  endOf(moment, used = 0) {
    if (this.limit) return this.days.includes(moment.getDay()) && used >= this.limit ? midnightAfter(moment) : null;
    const from = minutesOf(this.from), until = minutesOf(this.until);
    for (const back of [0, 1]) {
      const at = (minutes, days = 0) => new Date(moment.getFullYear(), moment.getMonth(), moment.getDate() - back + days, 0, minutes);
      const start = at(from), end = at(until, until <= from ? 1 : 0);
      if (this.days.includes(start.getDay()) && start <= moment && moment < end) return end;
    }
    return null;
  }
}

class WatchTimes {
  constructor({ file, people = () => [], now = () => new Date(), log = () => {} }) {
    Object.assign(this, { file, people, now, log, playing: new Map() });
    this.devices = new Map(); this.rules = []; this.passes = {}; this.unsaved = false;
    this.stopped = new Map(); this.sessions = new Map();
    this.pin = ''; this.wrong = new Map();
    this.used = { day: '', seconds: {} }; this.counted = 0;
    try {
      const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const device of kept.devices || []) this.devices.set(device.id, device);
      this.rules = (kept.rules || []).map(rule => new Rule(rule));
      this.passes = kept.passes || {};
      this.pin = kept.pin || '';
      if (kept.used?.seconds) this.used = kept.used;
    } catch (error) { if (error.code !== 'ENOENT') log(error.message); }
  }

  save() {
    this.unsaved = false;
    const kept = { devices: [...this.devices.values()], rules: this.rules, passes: this.passes, used: this.used, pin: this.pin };
    fs.writeFileSync(`${this.file}.new`, JSON.stringify(kept, null, 1), { mode: 0o600 });
    fs.renameSync(`${this.file}.new`, this.file);
  }

  /** Devices known from before watch times existed. */
  startWith(earlier) {
    if (this.devices.size) return;
    for (const { ip, name, userAgent, lastSeen } of Object.values(earlier || {})) {
      if (LOOPBACK.test(ip || '') || /curl|python|node/i.test(userAgent) || lastSeen < this.now() - FORGOTTEN_AFTER) continue;
      this.devices.set(`at-${ip}`, { id: `at-${ip}`, name: name || '', called: '', kind: kindOf(userAgent), address: ip, sign: '', userId: '', lastSeen });
    }
  }

  // ── Which device, and who is on it ─────────────────────────────────────────
  /** What a request says about where it comes from. */
  static traits(req, user, token) {
    const appId = String(req.headers['x-orion-device'] || req.query?.device || '');
    return {
      appId: APP_ID.test(appId) ? `app-${appId}` : '', called: String(req.headers['x-orion-device-name'] || '').replace(/[^\p{L}\p{N} .,'"()_-]/gu, '').trim().slice(0, 60),
      address: String(req.visitorAddress || req.socket?.remoteAddress || '').replace(/^::ffff:/, ''), atHome: !req.fromOutside, sign: signOf(token), userId: user?.id || '', agent: req.headers['user-agent'],
    };
  }

  find({ appId, sign, address, atHome }) {
    const all = [...this.devices.values()];
    return (appId && this.devices.get(appId)) || (!appId && sign && all.find(device => device.sign === sign)) || (atHome && all.find(device => device.address === address && !(appId && device.id.startsWith('app-')))) || null;
  }

  /** The device behind a request; new ones are added. */
  meet(traits) {
    const { appId, called, sign, userId, agent } = traits;
    const address = traits.atHome ? traits.address : '';
    if (!appId && (LOOPBACK.test(address) && !sign)) return null;
    let device = this.find(traits);
    if (!device) {
      const id = appId || (address ? `at-${address}${this.devices.has(`at-${address}`) ? `-${randomUUID().slice(0, 8)}` : ''}` : `in-${sign}`);
      device = { id, name: '', called: '', kind: kindOf(agent), address, sign: '', userId: '', lastSeen: 0 };
      this.devices.set(id, device); this.unsaved = true;
    } else if (appId && device.id !== appId) this.rename(device, appId);          // the same TV with a newer app
    if (address && device.address !== address) {
      for (const other of this.devices.values()) if (other !== device && other.address === address) other.address = '';
      device.address = address; this.unsaved = true;
    }
    for (const [key, value] of Object.entries({ sign, userId, called })) if (value && device[key] !== value) { device[key] = value; this.unsaved = true; }
    device.lastSeen = this.now().getTime();
    return device;
  }

  rename(device, id) {
    this.devices.delete(device.id);
    for (const rule of this.rules) if (Array.isArray(rule.devices)) rule.devices = rule.devices.map(known => (known === device.id ? id : known));
    if (this.passes[device.id]) { this.passes[id] = this.passes[device.id]; delete this.passes[device.id]; }
    device.id = id; this.devices.set(id, device); this.unsaved = true;
  }

  // ── How long today ─────────────────────────────────────────────────────────
  /** Minutes watched on the day of this moment. */
  minutesUsed(key, moment = this.now()) { return this.used.day === dayOf(moment) ? (this.used.seconds[key] || 0) / 60 : 0; }

  /** Adds the time since the last count to every device that is really playing, and to whoever is on it. */
  count() {
    const now = this.now(), day = dayOf(now), passed = Math.min((now - this.counted) / 1000, 60);
    this.counted = now.getTime();
    if (this.used.day !== day) this.used = { day, seconds: {} };
    if (!(passed > 0)) return;
    for (const [res, entry] of this.playing) {                 // a film in one piece: it plays while bytes keep going out
      const sent = res.socket?.bytesWritten || 0;
      if (entry.watching && sent !== entry.sent) { entry.sent = sent; if (entry.device) entry.device.playedAt = now.getTime(); }
    }
    for (const device of this.devices.values()) {
      if (!(now - device.playedAt < STILL_PLAYING)) continue;
      for (const key of [`device:${device.id}`, device.userId && `user:${device.userId}`]) if (key) this.used.seconds[key] = Math.round((this.used.seconds[key] || 0) + passed);
      this.unsaved = true;
    }
  }

  // ── Whose pieces ───────────────────────────────────────────────────────────
  /** Pieces of a film carry no name, and two devices may share an address: what started them tells. */
  rememberSession(res, device) {
    const json = res.json;
    res.json = body => {
      if (body?.sessionId) {
        this.sessions.delete(body.sessionId); this.sessions.set(body.sessionId, device.id);
        if (this.sessions.size > MOST_SESSIONS) this.sessions.delete(this.sessions.keys().next().value);
      }
      return json.call(res, body);
    };
  }

  // ── May it play? ───────────────────────────────────────────────────────────
  /** { rule, until } while playing is closed, or null. ahead: minutes from now that it would have gone on playing. */
  closed(device, user, moment = this.now(), ahead = 0) {
    if (ahead === 0 && this.isStopped(device)) return { stopped: true, until: new Date(this.stopped.get(device.id)) };
    const who = user || this.people().find(({ id }) => id === device?.userId) || null;
    if (device && this.passes[device.id] > moment.getTime()) return null;
    let found = null, at = moment;
    for (let step = 0; step < 20; step++) {                 // one rule may take over from another
      const next = this.rules.filter(rule => rule.on && rule.concerns(device, who)).map(rule => ({ rule, until: rule.endOf(at, this.minutesUsed(rule.counted(device, who), at) + (at === moment ? ahead : 0)) })).filter(({ until }) => until).sort((a, b) => b.until - a.until)[0];
      if (!next) break;
      found = { rule: found?.rule || next.rule, until: next.until }; at = next.until;
    }
    return found;
  }

  /** When it plays again, in words. */
  again({ until, stopped }) {
    if (stopped) return '';
    const today = this.now().toDateString() === until.toDateString();
    const clock = until.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return `Orion plays again ${today ? 'at' : `${until.toLocaleDateString('en-US', { weekday: 'long' })} at`} ${clock}.`;
  }

  /** What is shown while playing is closed. */
  screen(closed) { return screenFor(closed, this.again(closed)); }

  /** The same in one line. */
  words(closed) {
    if (closed.rule?.screen && !closed.stopped) return inOneLine(this.screen(closed));
    const over = closed.stopped ? 'An admin stopped this.' : closed.rule?.limit ? 'Today\u2019s watch time is used up.' : 'Watch time is over.';
    return [over, this.again(closed)].filter(Boolean).join(' ');
  }

  /** For a player: open or not, and how long still. */
  state(device, user) {
    const closed = this.closed(device, user);
    if (closed) return { open: false, minutesLeft: 0, message: this.words(closed), until: closed.until.toISOString(), screen: this.screen(closed) };
    for (let left = 1; left <= WARN_MINUTES; left++) {
      if (this.closed(device, user, new Date(this.now().getTime() + left * MINUTE), left)) return { open: true, minutesLeft: left, message: `Watch time ends in ${left} minute${left === 1 ? '' : 's'}.` };
    }
    return { open: true, minutesLeft: null, message: '' };
  }

  // ── The PIN to leave a kid's profile ───────────────────────────────────────
  /** An empty one removes it. */
  setPin(pin) {
    if (pin && !PIN.test(pin)) throw new Error('The PIN needs 4 to 8 digits');
    const salt = randomBytes(16).toString('hex');
    this.pin = pin ? `${salt}$${scryptSync(String(pin), salt, 32).toString('hex')}` : '';
    this.wrong.clear(); this.save();
  }

  needsPin(user) { return Boolean(this.pin && user?.kid); }

  /** '' when the PIN is right, else what to say. */
  checkPin(user, pin) {
    const now = this.now().getTime(), tries = this.wrong.get(user.id) || { count: 0, at: 0 };
    if (tries.count >= WRONG_PINS && now - tries.at < PIN_REST) return 'Too many wrong PINs. Try again in 5 minutes.';
    const [salt, kept] = this.pin.split('$');
    if (timingSafeEqual(scryptSync(String(pin || ''), salt, 32), Buffer.from(kept, 'hex'))) { this.wrong.delete(user.id); return ''; }
    this.wrong.set(user.id, { count: tries.count >= WRONG_PINS ? 1 : tries.count + 1, at: now });
    return 'That is not the PIN.';
  }

  // ── Stopped by an admin ────────────────────────────────────────────────────
  isStopped(device) { return Boolean(device) && this.stopped.get(device.id) > this.now().getTime(); }

  /** Ends what a device is playing now; it may start something again a little later. */
  stop(id) {
    if (!this.devices.has(id)) return false;
    this.stopped.set(id, this.now().getTime() + STOPPED_FOR); this.endPlaying();
    return true;
  }

  // ── In front of the players ────────────────────────────────────────────────
  middleware(userOf) {
    return (req, res, next) => {
      const plays = PLAYING.some(address => address.test(req.path)) && req.method !== 'DELETE';
      if (!plays && !req.headers['x-orion-device']) return next();
      const user = userOf(req);
      const token = String(req.headers.authorization || '').replace(/^Bearer /i, '').trim() || (typeof req.query.token === 'string' ? req.query.token : '') || req.signInToken || '';
      const started = this.devices.get(this.sessions.get(PIECE_OF.exec(req.path)?.[1]));
      const device = started || this.meet(WatchTimes.traits(req, user, user && token));
      if (started) started.lastSeen = this.now().getTime();
      req.device = device;
      if (!plays) return next();
      const closed = this.closed(device, user);
      if (device && !closed) this.rememberSession(res, device);
      if (closed) return res.status(CLOSED).set('Cache-Control', 'no-store').json({ error: this.words(closed), code: 'WATCH_TIME', screen: this.screen(closed) });
      const watching = !PREVIEW.test(req.path);
      if (device && watching) device.playedAt = this.now().getTime();
      this.playing.set(res, { device, user, watching });
      res.once('close', () => this.playing.delete(res));
      next();
    };
  }

  /** Ends what is still coming in once the time is over: a film sent in one piece asks for nothing more. */
  endPlaying() {
    for (const [res, { device, user }] of this.playing) if (this.closed(device, user)) { this.playing.delete(res); res.destroy(); }
  }

  watch() {
    setInterval(() => { try { this.count(); this.endPlaying(); if (this.unsaved) this.save(); } catch (error) { this.log(error.message); } }, 10 * 1000).unref();
    return this;
  }

  // ── For the page ───────────────────────────────────────────────────────────
  shown() {
    const now = this.now().getTime();
    for (const [id, device] of this.devices) if (device.lastSeen < now - FORGOTTEN_AFTER && !device.name && !this.rules.some(({ devices }) => devices.includes?.(id))) this.devices.delete(id);
    const devices = [...this.devices.values()].sort((a, b) => b.lastSeen - a.lastSeen).map(({ sign, ...device }) => {
      const closed = this.closed(device, null);
      return { ...device, playing: [...this.playing.values()].some(entry => entry.device?.id === device.id), closed: closed ? this.words(closed) : '', pass: this.passes[device.id] > now ? this.passes[device.id] : 0 };
    });
    return { devices, rules: this.rules, hasPin: Boolean(this.pin), used: this.used.day === dayOf(this.now()) ? Object.fromEntries(Object.entries(this.used.seconds).map(([key, seconds]) => [key, Math.round(seconds / 60)])) : {}, clock: this.now().toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' }) };
  }

  saveRule(asked) {
    const rule = new Rule(asked); const problem = rule.problem();
    if (problem) throw new Error(problem);
    const at = this.rules.findIndex(({ id }) => id === rule.id);
    if (at < 0) this.rules.push(rule); else this.rules[at] = rule;
    this.save(); this.endPlaying();
    return rule;
  }

  removeRule(id) { this.rules = this.rules.filter(rule => rule.id !== id); this.save(); }

  nameDevice(id, name) { const device = this.devices.get(id); if (!device) return false; device.name = String(name || '').trim().slice(0, 60); this.save(); return true; }

  /** Lets a device play for some minutes although a rule is on; 0 takes that back. */
  letPlay(id, minutes) {
    if (!this.devices.has(id)) return false;
    const given = Math.min(Math.max(Number(minutes) || 0, 0), 12 * 60);
    if (given) this.passes[id] = this.now().getTime() + given * MINUTE; else delete this.passes[id];
    this.save(); this.endPlaying();
    return true;
  }
}

module.exports = { kindOf, WatchTimes, Rule };
