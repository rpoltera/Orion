'use strict';
/**
 * Where an episode's opening titles and its closing credits are, for the Skip Intro and Next Episode buttons.
 *
 * Episodes of one season share their theme music. The sound of the beginning and of the end is turned into fingerprints
 * (Chromaprint, eight a second) and compared with a few neighbours; the longest stretch two episodes have in common is it.
 * Chapter marks that say so are believed first.
 */
const { execFile } = require('child_process');
const { RememberedLook } = require('./remembered-look');

const RATE = 11025 / 1365;              // fingerprints per second
const BEGINNING = 600, ENDING = 300;    // seconds listened to; never more than a third of the episode
const ALIKE = 6;                        // bits of 32 that may differ
const GAP = 3;                          // seconds of difference inside a stretch, like a line spoken over the music
const NEIGHBOURS = 3;
const KEPT = 60;                        // fingerprints in memory
const LIMITS = { intro: { least: 10, most: 150 }, credits: { least: 12, most: 300 } };
const CHAPTER = { intro: /^(intro(duction)?|opening( credits| titles| theme)?|main titles?|title sequence|theme( song)?|op)$/i, credits: /^((end|closing) ?(credits|titles)|credits|ending|outro|ed)$/i };

const run = (command, args, options) => new Promise((resolve, reject) =>
  execFile(command, args, { maxBuffer: 16 << 20, ...options }, (error, out) => (error ? reject(error) : resolve(out))));

function bits(value) {
  value -= (value >>> 1) & 0x55555555;
  value = (value & 0x33333333) + ((value >>> 2) & 0x33333333);
  return Math.imul((value + (value >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** How far b is behind a wherever they may be the same: the few distances with the most equal fingerprints. */
function likelyShifts(a, b, most = 8) {
  const places = new Map();
  b.forEach((print, index) => { if (!places.has(print)) places.set(print, []); places.get(print).push(index); });
  const votes = new Map();
  a.forEach((print, index) => {
    const found = places.get(print);
    if (!found || found.length > 8) return;             // silence and steady tones are the same everywhere
    for (const other of found) votes.set(index - other, (votes.get(index - other) || 0) + 1);
  });
  return [...votes].sort((x, y) => y[1] - x[1]).slice(0, most).map(([shift]) => shift);
}

/** The longest stretch of a that b has too: { from, to } in fingerprints of a, or null. */
function longestShared(a, b) {
  let best = null;
  for (const shift of likelyShifts(a, b)) {
    let from = -1, last = -1, same = 0;
    const close = () => {
      const long = last - from;
      if (from >= 0 && same > long * 0.6 && (!best || long > best.to - best.from)) best = { from, to: last };
    };
    for (let index = Math.max(0, shift); index < a.length && index - shift < b.length; index += 1) {
      if (bits(a[index] ^ b[index - shift]) > ALIKE) continue;
      if (from < 0 || index - last > GAP * RATE) { close(); from = index; same = 0; }
      last = index;
      same += 1;
    }
    close();
  }
  return best;
}

/** Asks ffmpeg. Apart from what is made of the answers, so that can be tested without a video. */
class Ear {
  constructor(ffmpeg = 'ffmpeg') { this.ffmpeg = ffmpeg; }

  async prints(file, from, seconds) {
    const out = await run('nice', ['-n', '10', this.ffmpeg, '-hide_banner', '-nostats', '-loglevel', 'error', '-ss', String(from), '-t', String(seconds),
      '-i', file, '-map', '0:a:0', '-vn', '-sn', '-dn', '-ac', '1', '-ar', '11025', '-f', 'chromaprint', '-fp_format', 'raw', '-'],
    { encoding: 'buffer', timeout: 120000 });
    return new Uint32Array(out.buffer.slice(out.byteOffset, out.byteOffset + (out.length & ~3)));
  }

  async outline(file) {
    const text = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:chapter=start_time,end_time:chapter_tags=title', '-of', 'json', file], { timeout: 15000 });
    const { chapters = [], format = {} } = JSON.parse(text);
    return {
      seconds: Number(format.duration) || 0,
      chapters: chapters.map(({ start_time: from, end_time: to, tags }) => ({ from: Number(from), to: Number(to), title: String(tags?.title || '').trim() })),
    };
  }
}

const tenth = value => Math.round(value * 10) / 10;

class Intros {
  constructor({ store, ffmpeg, ear = new Ear(ffmpeg) }) {
    this.ear = ear;
    this.heard = new Map();             // "<part> <file>" -> { prints, start }, oldest first
    this.looks = new RememberedLook({ store, field: 'marks', look: (file, neighbours) => this.find(file, neighbours) });
  }

  /** { intro, credits }, each { from, to } in seconds or null. neighbours: files of the same season, nearest first. */
  of(file, neighbours) { return this.looks.of(file, neighbours); }

  soon(file, patience, neighbours) { return this.looks.soon(file, patience, neighbours); }

  async find(file, neighbours = []) {
    const { seconds, chapters } = await this.ear.outline(file);
    const marked = part => chapters.find(({ title, from, to }) => CHAPTER[part].test(title) && to - from >= 5 && to - from <= LIMITS[part].most);
    const found = { intro: marked('intro') || null, credits: marked('credits') || null };
    await Promise.all(['intro', 'credits'].map(async part => {
      if (found[part]) found[part] = { from: tenth(found[part].from), to: tenth(found[part].to) };
      else found[part] = await this.compare(part, file, neighbours);
    }));
    // Alone in its season so far: ask again when there is something to compare with.
    return !neighbours.length && !found.intro && !found.credits ? undefined : found;
  }

  async compare(part, file, neighbours) {
    if (!neighbours.length) return null;
    const mine = await this.listen(part, file);
    const { least, most } = LIMITS[part];
    for (const other of neighbours.slice(0, NEIGHBOURS)) {
      const theirs = await this.listen(part, other).catch(() => null);
      const shared = theirs && longestShared(mine.prints, theirs.prints);
      const long = shared ? (shared.to - shared.from) / RATE : 0;
      if (long >= least && long <= most) return { from: tenth(mine.start + shared.from / RATE), to: tenth(mine.start + shared.to / RATE) };
    }
    return null;
  }

  async listen(part, file) {
    const key = `${part} ${file}`;
    if (!this.heard.has(key)) {
      const { seconds } = await this.ear.outline(file);
      const long = Math.min(part === 'intro' ? BEGINNING : ENDING, seconds / 3);
      const start = part === 'intro' ? 0 : seconds - long;
      this.heard.set(key, { prints: await this.ear.prints(file, start, long), start });
      if (this.heard.size > KEPT) this.heard.delete(this.heard.keys().next().value);
    }
    return this.heard.get(key);
  }
}

module.exports = { Intros, longestShared, RATE };
