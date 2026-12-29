'use strict';
/**
 * The small pictures a viewer sees while fast-forwarding: one every ten seconds of a movie or an episode.
 *
 * They are kept as Roku's own kind of file (BIF: an index, then the pictures one after the other), which the web player
 * reads too. Titles are done one at a time, the newest request first, when somebody opens them; with "all" the rest of
 * the library follows, newest titles first, while nobody is waiting. The least used go when the disk fills up.
 */
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const { FFMPEG, quietly } = require('../platform');

const EVERY = 10;                               // seconds from one picture to the next
const MAGIC = Buffer.from([0x89, 0x42, 0x49, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]);
const HEADER = 64;
const PATIENCE = 20 * 60 * 1000;                // for one title
const ROOM = 30e9;                              // bytes always left free on the disk
const TO_SDR = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,';

/** pictures: JPEG buffers, EVERY seconds apart. */
function pack(pictures) {
  const head = Buffer.alloc(HEADER + 8 * (pictures.length + 1));
  MAGIC.copy(head);
  head.writeUInt32LE(pictures.length, 12);
  head.writeUInt32LE(EVERY * 1000, 16);
  let place = head.length;
  pictures.forEach((picture, index) => {
    head.writeUInt32LE(index, HEADER + 8 * index);
    head.writeUInt32LE(place, HEADER + 8 * index + 4);
    place += picture.length;
  });
  head.writeUInt32LE(0xffffffff, HEADER + 8 * pictures.length);
  head.writeUInt32LE(place, HEADER + 8 * pictures.length + 4);
  return Buffer.concat([head, ...pictures]);
}

function unpack(file) {
  const place = index => file.readUInt32LE(HEADER + 8 * index + 4);
  return Array.from({ length: file.readUInt32LE(12) }, (_, index) => file.subarray(place(index), place(index + 1)));
}

/** The pictures for a stream that starts later in the title (from) and has clips in it (gaps: [{ at, gap }], stream time). */
function shifted(pictures, from, gaps = []) {
  const titleTime = clock => {
    let before = 0;
    for (const { at, gap } of gaps) {
      if (clock - before <= at) break;
      if (clock - before < at + gap) return from + at;
      before += gap;
    }
    return from + clock - before;
  };
  const length = pictures.length * EVERY - from + gaps.reduce((sum, { gap }) => sum + gap, 0);
  return Array.from({ length: Math.max(0, Math.ceil(length / EVERY)) }, (_, index) =>
    pictures[Math.min(pictures.length - 1, Math.floor(titleTime(index * EVERY) / EVERY))]);
}

/** Has ffmpeg draw them into a folder. Only whole pictures of the video are decoded, which is what makes this quick. */
function draw({ file, folder, hdr }) {
  return new Promise((resolve, reject) => {
    const child = spawn(...quietly(15, FFMPEG, ['-hide_banner', '-loglevel', 'error', '-threads', '4', '-skip_frame', 'nokey', '-an', '-sn', '-dn', '-i', file,
      '-map', '0:V:0', '-vf', `fps=1/${EVERY}:round=down,scale=w=320:h=180:force_original_aspect_ratio=decrease:force_divisible_by=2,${hdr ? TO_SDR : ''}format=yuvj420p,setsar=1`,
      '-q:v', '7', path.join(folder, '%06d.jpg')]), { stdio: ['ignore', 'ignore', 'pipe'], timeout: PATIENCE, killSignal: 'SIGKILL' });
    let complaint = '';
    child.stderr.on('data', text => { complaint = (complaint + text).slice(-300); });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve() : reject(new Error(complaint.trim().split('\n').pop() || `ffmpeg ended with ${code}`))));
  });
}

class SeekPictures {
  /** facts: MediaFacts. mode(): 'watch', 'all' or 'never'. files(): the whole library's files, the most wanted first. */
  constructor({ dir, facts, mode = () => 'watch', files = () => [], drawing = draw, log = () => {} }) {
    Object.assign(this, { dir, facts, mode, files, drawing, log });
    this.waiting = new Map();                   // file -> { made, start }, the oldest request first
    this.busy = false;
    this.refused = new Set();                   // files that could not be read: not tried again until a restart
    this.settled = new Set();                   // files fill() need not look at again
  }

  async placeOf(file) {
    const { size, mtimeMs } = await fsp.stat(file);
    return path.join(this.dir, `${crypto.createHash('sha1').update(`${file}|${size}|${Math.round(mtimeMs)}`).digest('hex')}.bif`);
  }

  /** Has them made if they are not there yet. Resolves to the finished file, or null. */
  async make(file) {
    if (this.mode() === 'never' || this.refused.has(file)) return null;
    const place = await this.placeOf(file);
    if (fs.existsSync(place)) return place;
    if (!this.waiting.has(file)) {
      let start;
      const made = new Promise(resolve => { start = resolve; }).then(() => this.write(file, place)).catch(error => {
        this.refused.add(file);
        this.log(`${path.basename(file)}: ${error.message}`);
        return null;
      });
      this.waiting.set(file, { made, start });
    }
    const { made } = this.waiting.get(file);
    this.next();
    return made;
  }

  lookAhead(file) { if (file) this.make(file).catch(() => {}); }

  async next() {
    if (this.busy || !this.waiting.size) return;
    this.busy = true;
    const [file, { made, start }] = [...this.waiting].pop();
    start();
    await made;
    this.waiting.delete(file);
    this.busy = false;
    this.next();
  }

  async write(file, place) {
    await fsp.mkdir(this.dir, { recursive: true });
    if (!(await this.makeRoom())) return null;
    const folder = await fsp.mkdtemp(path.join(this.dir, 'drawing-'));
    try {
      const { picture } = await this.facts.of(file);
      if (!picture) throw new Error('no picture in it');
      await this.drawing({ file, folder, hdr: picture.hdr });
      const names = (await fsp.readdir(folder)).sort();
      if (!names.length) throw new Error('nothing drawn');
      await fsp.writeFile(`${place}.part`, pack(await Promise.all(names.map(name => fsp.readFile(path.join(folder, name))))));
      await fsp.rename(`${place}.part`, place);
      return place;
    } finally { await fsp.rm(folder, { recursive: true, force: true }); }
  }

  /** The finished pictures, waiting for them a little (milliseconds); null when there are none yet. */
  async read(file, patience, { from = 0, gaps = [] } = {}) {
    let timer;
    const late = new Promise(done => { timer = setTimeout(done, patience, null); });
    const place = await Promise.race([this.make(file).catch(() => null), late]);
    clearTimeout(timer);
    if (!place) return null;
    const whole = await fsp.readFile(place);
    fsp.utimes(place, new Date(), new Date()).catch(() => {});
    return from > 0 || gaps.length ? pack(shifted(unpack(whole), from, gaps)) : whole;
  }

  async free() { const { bavail, bsize } = await fsp.statfs(this.dir); return bavail * bsize; }

  /** Removes the ones not looked at for longest until enough of the disk is free. false when that is not enough. */
  async makeRoom() {
    if (await this.free() >= ROOM) return true;
    const kept = await Promise.all((await fsp.readdir(this.dir)).filter(name => name.endsWith('.bif'))
      .map(async name => ({ file: path.join(this.dir, name), used: (await fsp.stat(path.join(this.dir, name))).mtimeMs })));
    for (const { file } of kept.sort((a, b) => a.used - b.used)) {
      await fsp.rm(file, { force: true });
      if (await this.free() >= ROOM) return true;
    }
    return false;
  }

  /** With "all": the next title without pictures. Called every few seconds; does nothing while there is other work. */
  async fill() {
    if (this.mode() !== 'all' || this.busy || this.waiting.size || this.filling) return;
    this.filling = true;
    try {
      await fsp.mkdir(this.dir, { recursive: true });
      if (await this.free() < ROOM * 1.1) return;
      const there = new Set(await fsp.readdir(this.dir));
      for (const file of this.files()) {
        if (this.settled.has(file)) continue;
        this.settled.add(file);
        const place = await this.placeOf(file).catch(() => null);
        if (place && !there.has(path.basename(place))) { await this.make(file); return; }
      }
    } finally { this.filling = false; }
  }

  /** What a restart left half done. */
  async tidy() {
    for (const name of await fsp.readdir(this.dir).catch(() => [])) {
      if (/^drawing-|\.part$/.test(name)) await fsp.rm(path.join(this.dir, name), { recursive: true, force: true });
    }
  }
}

module.exports = { SeekPictures, pack, unpack, shifted, EVERY };
