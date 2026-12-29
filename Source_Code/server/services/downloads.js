'use strict';
/**
 * Titles people take along on their phone or computer, for a trip without Orion.
 *
 * Nobody may until an admin allows it for that person, and then only so many: at once on their devices, and in 30 days, so that
 * nobody carries the library away one title after the other. What the person may not watch, they can't take either.
 * A copy lasts two weeks without seeing Orion. Orion makes the copies one at a time and forgets them when they are fetched.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { KeptFile } = require('./kept-file');
const { ratingRank } = require('./media-access');

const DAY = 24 * 60 * 60 * 1000;
const LASTS = 14 * DAY, COUNTED = 30 * DAY, REMEMBERED = 90 * DAY;
const WAITS = 3 * DAY;                               // a finished copy, for the device to fetch it
const ROOM = 20e9;                                   // bytes always left free on the disk
const KINDS = ['any', 'movies', 'shows'];
const NONE = { on: false, most: 10, monthly: 20, kinds: 'any', rating: '', genres: [] };
const need = (right, complaint) => { if (!right) throw new Error(complaint); };
const within = (value, least, most, otherwise) => (Number.isFinite(Number(value)) ? Math.min(most, Math.max(least, Math.round(Number(value)))) : otherwise);
const nameOf = (item, series) => { const name = item.episodeTitle || item.title || ''; return name && name !== series ? ` · ${name}` : ''; };
const two = number => String(number || 0).padStart(2, '0');

class Downloads {
  /** find(id) → { item, kind: 'movies' | 'shows' }; sees(user, id); make(item, file, onPercent) writes the copy; room() → free bytes. */
  constructor({ file, dir, people, find, sees, make, room = async () => { const { bavail, bsize } = await fs.promises.statfs(dir); return bavail * bsize; }, now = Date.now, log = console.warn }) {
    Object.assign(this, { dir, people, find, sees, make, room, now, log, busy: null, percent: 0 });
    this.kept = new KeptFile(file, { rules: {}, titles: [] });
    fs.mkdirSync(dir, { recursive: true });
  }

  ruleOf(userId) { return { ...NONE, ...this.kept.read().rules[userId] }; }

  setRule(userId, asked) {
    need(this.people().some(({ id }) => id === userId), 'There is no such person.');
    const all = this.kept.read(), old = { ...NONE, ...all.rules[userId] };
    all.rules[userId] = {
      on: asked.on === undefined ? old.on : asked.on === true, most: within(asked.most, 1, 200, old.most), monthly: within(asked.monthly, 1, 1000, old.monthly), kinds: KINDS.includes(asked.kinds) ? asked.kinds : old.kinds,
      rating: typeof asked.rating === 'string' ? asked.rating.slice(0, 10) : old.rating, genres: Array.isArray(asked.genres) ? asked.genres.map(String).slice(0, 60) : old.genres,
    };
    this.kept.write(all);
  }

  /** Why this person can't take this title, or ''. */
  refusal(user, rule, found) {
    if (!rule.on) return 'Downloads are not switched on for you. Ask the person who runs Orion.';
    if (!found || !this.sees(user, found)) return 'This title is not shared with you.';
    if (rule.kinds !== 'any' && rule.kinds !== found.kind) return rule.kinds === 'movies' ? 'You may download movies only.' : 'You may download episodes only.';
    if (rule.rating && ratingRank(found.item.contentRating) > ratingRank(rule.rating)) return `You may download titles up to ${rule.rating} only.`;
    if (rule.genres.length && !(found.item.genres || []).some(genre => rule.genres.includes(genre))) return `You may download only ${rule.genres.join(', ')}.`;
    return '';
  }

  isHeld(title) { return !title.gone && title.seen > this.now() - LASTS; }
  file(title) { return path.join(this.dir, `${crypto.createHash('md5').update(String(title.item)).digest('hex')}.mp4`); }

  add(user, { id, device, deviceName }) {
    const rule = this.ruleOf(user.id), found = this.find(String(id || '')), no = this.refusal(user, rule, found), now = this.now();
    need(!no, no);
    need(device, 'Downloads work in Orion’s own apps.');
    const all = this.kept.read(), own = all.titles.filter(title => title.user === user.id), known = own.find(title => this.isHeld(title) && title.item === String(id) && title.device === device);
    if (known && known.state !== 'failed') return;
    need(own.filter(title => this.isHeld(title) && title !== known).length < rule.most, `You have ${rule.most} titles on your devices, which is the most you may have. Remove one first.`);
    need(own.filter(title => title.at > now - COUNTED && title !== known).length < rule.monthly, `You have downloaded ${rule.monthly} titles in 30 days, which is the most you may.`);
    const { item, kind } = found, series = item.seriesTitle || '';
    if (known) all.titles.splice(all.titles.indexOf(known), 1);
    all.titles.push({
      id: crypto.randomUUID(), user: user.id, device, deviceName: String(deviceName || 'App').slice(0, 60), item: String(id), kind, at: now, seen: now, state: 'waiting',
      title: kind === 'shows' && series ? series : item.title || '', sub: kind === 'shows' && series ? `S${two(item.seasonNum || item.season)}E${two(item.episodeNum || item.episode)}${nameOf(item, series)}` : String(item.year || ''),
      picture: item.thumbnail || '',
    });
    this.kept.write(all);
    void this.work();
  }

  /** What this person has on this device and on others. A look from the device itself counts as "seen". */
  mine(user, device) {
    const all = this.kept.read(), rule = this.ruleOf(user.id), now = this.now();
    let changed = false;
    for (const title of all.titles) {
      if (title.user !== user.id || title.gone) continue;
      if (this.refusal(user, rule, this.find(title.item)) || title.seen <= now - LASTS) { title.gone = now; changed = true; }          // no longer allowed, or not seen for too long
      else if (device && title.device === device && title.seen < now - 60000) { title.seen = now; changed = true; }
    }
    if (changed) this.kept.write(all);
    const own = all.titles.filter(title => title.user === user.id);
    return { rule, used: own.filter(title => this.isHeld(title)).length, monthly: own.filter(({ at }) => at > now - COUNTED).length, titles: own.filter(title => this.isHeld(title)).reverse().map(title => this.told(title, device)) };
  }

  told({ id, item, kind, title, sub, picture, state: kept, deviceName, device, seen, size, problem }, here) {
    const state = kept === 'waiting' && this.busy === item ? 'preparing' : kept;        // somebody else's wish for the same title
    return { id, item, kind, title, sub, picture, state, deviceName, size: size || 0, problem: problem || '', isHere: device === here, until: seen + LASTS, percent: state === 'preparing' ? this.percent : state === 'waiting' ? 0 : 100 };
  }

  change(id, user, work) {
    const all = this.kept.read(), title = all.titles.find(other => other.id === id && !other.gone && (!user || other.user === user.id));
    need(title, 'That download is gone.');
    work(title);
    this.kept.write(all);
    void this.tidy();
  }

  got(user, id) { this.change(id, user, title => { title.state = 'got'; }); }
  remove(user, id) { this.change(id, user, title => { title.gone = this.now(); }); }

  /** The finished copy, for the person who asked for it. */
  copyOf(user, id) {
    const title = this.kept.read().titles.find(other => other.id === id && other.user === user.id && this.isHeld(other));
    need(title && ['ready', 'got'].includes(title.state) && !this.refusal(user, this.ruleOf(user.id), this.find(title.item)) && fs.existsSync(this.file(title)), 'That download is gone.');
    return this.file(title);
  }

  /** For the admin: everybody's rules and what was taken, the latest first. */
  overview() {
    const { titles } = this.kept.read(), people = this.people(), nameOf = id => people.find(user => user.id === id)?.name;
    return {
      people: people.map(({ id, name, role }) => ({ id, name, role, rule: this.ruleOf(id), used: titles.filter(title => title.user === id && this.isHeld(title)).length, monthly: titles.filter(title => title.user === id && title.at > this.now() - COUNTED).length })),
      titles: titles.filter(({ user }) => nameOf(user)).slice(-200).reverse().map(title => ({ ...this.told(title), at: title.at, person: nameOf(title.user), isHeld: this.isHeld(title) })),
    };
  }

  setState(item, change) {
    const all = this.kept.read();
    for (const title of all.titles) if (title.item === item && ['waiting', 'preparing'].includes(title.state)) Object.assign(title, change);
    this.kept.write(all);
  }

  /** Makes the copies, one after the other. */
  async work() {
    if (this.busy) return;
    for (;;) {
      const next = this.kept.read().titles.find(title => this.isHeld(title) && ['waiting', 'preparing'].includes(title.state));
      if (!next) return;
      const file = this.file(next), { item } = next;
      Object.assign(this, { busy: item, percent: 0 });
      try {
        if (!fs.existsSync(file)) {
          need(await this.room() > ROOM, 'The server’s disk is too full.');
          const found = this.find(item);
          need(found, 'The title is no longer in the library.');
          this.setState(item, { state: 'preparing' });
          await this.make(found.item, `${file}.part`, percent => { this.percent = Math.min(99, Math.max(0, Math.round(percent))); });
          await fs.promises.rename(`${file}.part`, file);
        }
        this.setState(item, { state: 'ready', size: (await fs.promises.stat(file)).size, readyAt: this.now() });
      } catch (error) {
        this.log(`[Downloads] ${item}: ${error.message}`);
        await fs.promises.rm(`${file}.part`, { force: true });
        this.setState(item, { state: 'failed', problem: /^The (server|title)/.test(error.message) ? error.message : 'This file could not be prepared.' });
      } finally { this.busy = null; }
    }
  }

  /** Copies nobody waits for any more, old lines and people who are gone. */
  async tidy() {
    const all = this.kept.read(), now = this.now(), ids = new Set(this.people().map(({ id }) => id));
    const kept = all.titles.filter(title => ids.has(title.user) && (this.isHeld(title) || title.at > now - REMEMBERED)), rules = Object.fromEntries(Object.entries(all.rules).filter(([id]) => ids.has(id)));
    if (kept.length !== all.titles.length || Object.keys(rules).length !== Object.keys(all.rules).length) this.kept.write({ rules, titles: kept });
    const wanted = new Set(kept.filter(title => this.isHeld(title) && (title.state === 'waiting' || title.state === 'preparing' || (title.state === 'ready' && (title.readyAt || now) > now - WAITS))).map(title => path.basename(this.file(title))));
    for (const name of await fs.promises.readdir(this.dir)) if (!wanted.has(name.replace(/\.part$/, ''))) await fs.promises.rm(path.join(this.dir, name), { force: true });
  }

  start() {
    const look = () => this.tidy().then(() => this.work()).catch(error => this.log(`[Downloads] ${error.message}`));
    void look();
    setInterval(look, 60 * 60 * 1000).unref();
    return this;
  }
}

module.exports = { Downloads };
