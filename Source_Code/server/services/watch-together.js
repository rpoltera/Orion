'use strict';
/**
 * Watching together: people in different places see the same title at the same moment.
 *
 * Everybody plays their own copy at their own quality. A room only keeps where the film is; whoever has the remote tells it
 * play, pause and jumps, and the players of the others follow. It also passes on what their cameras need to find each other;
 * the pictures go straight from one to the other, or as small stills through here when that is not possible. Nothing is kept.
 */
const crypto = require('crypto');

const ROOMS = 50, PEOPLE = 20;
const GONE_AFTER = 45 * 1000;           // a player asks at least every 25 seconds
const ENDED_KEPT = 60 * 1000;           // long enough for every player to hear that it is over
const MAX_WAIT = 25 * 1000;
const INVITED_FOR = 15 * 60 * 1000;     // then an unanswered invitation is forgotten
const CALLS_KEPT = 200, STILL_SIZE = 80 * 1024;
const CLIP = /^[\w-]{1,80}$/;

const failure = (message, status) => Object.assign(new Error(message), { status });
const seconds = value => Math.max(0, Number(value) || 0);

class Room {
  constructor(code, now) {
    Object.assign(this, { code, now, mediaId: '', playing: false, at: 0, since: now(), everyone: false, version: 0, moves: 0, movedBy: '', ended: '', endedAt: 0, clip: null, clipSince: 0 });
    this.people = new Map(); this.host = ''; this.waiting = new Set(); this.invited = new Map();      // user → { by, at }
  }

  position() { return this.playing ? this.at + (this.now() - this.since) / 1000 : this.at; }

  enter(name) {
    if (this.ended) throw failure(this.ended, 410);
    if (this.people.size >= PEOPLE) throw failure('This party is full.', 409);
    const id = crypto.randomBytes(12).toString('hex');
    this.people.set(id, { name: name || 'Guest', lastSeen: this.now(), tag: crypto.randomBytes(4).toString('hex'), camera: false, faces: false, stills: false, still: null, calls: [] });
    if (!this.host) this.host = id;
    this.changed();
    return id;
  }

  // ── Invitations ────────────────────────────────────────────────────────────
  invite(id, users) {
    const by = this.person(id).name;
    for (const user of users) this.invited.set(user, { by, at: this.now() });
  }

  /** They joined, or don't want to. */
  answered(user) { this.invited.delete(user); }

  person(id) {
    const person = this.people.get(id);
    if (!person) throw failure(this.ended || 'You are no longer in this party.', this.ended ? 410 : 404);
    person.lastSeen = this.now();
    return person;
  }

  /** Whoever has the remote says what the film is doing now. */
  tell(id, { mediaId, position, playing, everyone, clip }) {
    this.person(id);
    if (id !== this.host && (!this.everyone || this.clip)) throw failure(`${this.people.get(this.host).name} has the remote.`, 403);
    if (id === this.host) {
      if (clip !== undefined) this.show(clip);
      if (mediaId) this.mediaId = String(mediaId);
      if (everyone !== undefined) this.everyone = everyone === true;
    }
    if (position !== undefined) { this.at = seconds(position); this.playing = playing === true; this.since = this.now(); this.moves += 1; this.movedBy = id; }
    this.changed();
  }

  /** A trailer on the host's screen, which everybody sees while the title waits. Without one, the title goes on. */
  show(clip) {
    this.clip = clip && CLIP.test(clip.id) ? { id: clip.id, title: String(clip.title || '').slice(0, 200), url: `/api/cinema/clip/${clip.id}` } : null;
    this.clipSince = this.now();
  }

  leave(id) {
    const person = this.people.get(id);
    if (!person) return;
    if (id === this.host) return this.end(`${person.name} ended the party.`);
    this.people.delete(id); this.changed();
  }

  end(words) { if (this.ended) return; this.at = this.position(); this.playing = false; this.ended = words; this.endedAt = this.now(); this.changed(); }

  changed() { this.version += 1; this.wake(); }

  wake() { for (const wake of [...this.waiting]) wake(); }

  // ── Cameras ────────────────────────────────────────────────────────────────
  /** What this person shows and sees: a camera, the faces of the others, and whether those have to come as stills. */
  about(id, { camera, faces, stills }) {
    const person = this.person(id);
    for (const [name, value] of Object.entries({ camera, faces, stills })) if (value !== undefined) person[name] = value === true;
    if (!person.camera) person.still = null;
    this.changed();
  }

  byTag(tag) {
    const person = [...this.people.values()].find(other => other.tag === tag);
    if (!person) throw failure('That person has left the party.', 404);
    return person;
  }

  /** Something for one other person's player, so that the two find each other. */
  call(id, to, data) {
    const { tag } = this.person(id), { calls } = this.byTag(to);
    if (calls.length < CALLS_KEPT) calls.push({ from: tag, data });
    this.wake();
  }

  takeCalls(id) { return this.people.get(id)?.calls.splice(0) || []; }

  keepStill(id, picture) {
    const person = this.person(id);
    if (!person.camera || !Buffer.isBuffer(picture) || picture.length > STILL_SIZE || picture.readUInt16BE(0) !== 0xffd8) throw failure('That is not a picture for this.', 400);
    person.still = picture;
  }

  /** Resolves as soon as this person has something newer than `version` to hear, or after a while without news. */
  news(id, version, wait = MAX_WAIT) {
    if (this.version > version || this.ended || this.people.get(id)?.calls.length) return { over: Promise.resolve(), stop() {} };
    let stop;
    const over = new Promise(resolve => {
      const timer = setTimeout(() => stop(), wait);
      stop = () => { clearTimeout(timer); this.waiting.delete(stop); resolve(); };
      this.waiting.add(stop);
    });
    return { over, stop };
  }

  /** What one player needs to know. Nobody sees the key of somebody else. */
  shownTo(id) {
    return {
      code: this.code, version: this.version, mediaId: this.mediaId, playing: this.playing, position: this.position(), ended: this.ended,
      clip: this.clip && { ...this.clip, position: (this.now() - this.clipSince) / 1000 },
      everyone: this.everyone, isHost: id === this.host, mayControl: id === this.host || this.everyone, moves: this.moves, movedByMe: this.movedBy === id,
      host: this.people.get(this.host)?.name || '', people: [...this.people].map(([key, { name, tag, camera, faces, stills }]) => ({ name, tag, camera, faces, stills, host: key === this.host, you: key === id })),
    };
  }

  tidy() {
    const before = this.now() - GONE_AFTER;
    for (const [id, { lastSeen }] of this.people) if (lastSeen < before) this.leave(id);
  }
}

class WatchTogether {
  constructor({ now = Date.now } = {}) { this.now = now; this.rooms = new Map(); }

  open(name, state) {
    this.tidy();
    if (this.rooms.size >= ROOMS) throw failure('Too many parties are open right now.', 429);
    let code;
    do code = String(crypto.randomInt(100000, 1000000)); while (this.rooms.has(code));
    const room = new Room(code, this.now), id = room.enter(name);
    room.tell(id, state); this.rooms.set(code, room);
    return { room, id };
  }

  room(code) {
    const room = this.rooms.get(String(code).replace(/\D/g, ''));
    if (!room) throw failure('This party is over, or the number is wrong.', 404);
    return room;
  }

  /** Where somebody is asked to join right now: [{ code, by, mediaId }]. */
  invitationsFor(user) {
    return [...this.rooms.values()].filter(room => !room.ended && room.invited.get(user)?.at > this.now() - INVITED_FOR).map(room => ({ code: room.code, by: room.invited.get(user).by, mediaId: room.mediaId }));
  }

  tidy() {
    for (const [code, room] of this.rooms) { if (!room.ended) room.tidy(); if (room.ended && room.endedAt < this.now() - ENDED_KEPT) this.rooms.delete(code); }
  }

  watch() { setInterval(() => this.tidy(), 10 * 1000).unref(); return this; }
}

module.exports = { WatchTogether, Room };
