'use strict';
/**
 * Subtitles for a TV as plain SRT files, taken out of the movie once and kept.
 *
 * Taking them out means reading the whole movie, so every track worth having (the one asked for and those in the same
 * language) comes out in one go, one movie at a time and at low priority.
 */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const KEEP_FOR = 60 * 24 * 60 * 60 * 1000;
const STAMP = /(\d+):(\d\d):(\d\d)[,.](\d{3})\s*-->\s*(\d+):(\d\d):(\d\d)[,.](\d{3})/;

const seconds = (h, m, s, ms) => h * 3600 + m * 60 + Number(s) + ms / 1000;
function stamp(time) {
  const ms = Math.round(time * 1000), two = value => String(Math.floor(value)).padStart(2, '0');
  return `${two(ms / 3600000)}:${two(ms / 60000 % 60)}:${two(ms / 1000 % 60)},${String(ms % 1000).padStart(3, '0')}`;
}

/** Moves subtitles to a stream that starts `from` seconds in and has gaps: `gap` seconds of something else, `at` seconds in. */
function shift(srt, { from = 0, gaps = [] } = {}) {
  const place = time => gaps.reduce((sum, { at, gap }) => (time - from >= at ? sum + gap : sum), time - from);
  const cues = [];
  for (const block of srt.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n'), line = lines.findIndex(text => STAMP.test(text));
    if (line < 0) continue;
    const time = STAMP.exec(lines[line]).slice(1);
    const start = place(seconds(...time.slice(0, 4))), end = place(seconds(...time.slice(4)));
    const words = lines.slice(line + 1).join('\n').replace(/<\/?font[^>]*>|\{\\[^}]*\}/g, '').trim();
    if (end > 0 && words) cues.push(`${cues.length + 1}\n${stamp(Math.max(0, start))} --> ${stamp(end)}\n${words}\n`);
  }
  return cues.join('\n');
}

class SubtitleFiles {
  constructor({ dir, ffmpeg = 'ffmpeg', log = () => {} }) {
    Object.assign(this, { dir, ffmpeg, log });
    this.making = new Map();                                      // movie -> its extraction under way
    this.line = Promise.resolve();
  }

  async _nameOf(filePath) {
    const { mtimeMs, size } = await fsp.stat(filePath);
    return crypto.createHash('sha1').update(`${filePath}\0${mtimeMs}\0${size}`).digest('hex');
  }

  /** Path of the track's file. tracks: every text track of the movie; wanted: the number of the one to show. */
  async file(filePath, tracks, wanted) {
    const track = tracks.find(({ index }) => index === wanted);
    if (!track) throw new Error('no such subtitles');
    if (track.file) return track.file;                             // not inside the movie
    const name = await this._nameOf(filePath), target = path.join(this.dir, `${name}-${wanted}.srt`);
    if (fs.existsSync(target)) return target;
    const running = this.making.get(name);
    if (running) { await running.catch(() => {}); if (fs.existsSync(target)) return target; }
    const together = tracks.filter(({ index, language, file }) => !file && (index === wanted || language === track.language));
    const work = this.line.then(() => this._extract(filePath, name, together));
    this.line = work.catch(() => {});
    this.making.set(name, work);
    try { await work; } finally { if (this.making.get(name) === work) this.making.delete(name); }
    return target;
  }

  async _extract(filePath, name, tracks) {
    await fsp.mkdir(this.dir, { recursive: true });
    const begun = Date.now(), temp = index => path.join(this.dir, `${name}-${index}.part`);
    const args = ['-n', '10', this.ffmpeg, '-v', 'error', '-y', '-i', filePath,
      ...tracks.flatMap(({ index }) => ['-map', `0:s:${index}`, '-c:s', 'srt', '-f', 'srt', temp(index)])];
    try {
      await new Promise((resolve, reject) => execFile('nice', args, { timeout: 10 * 60 * 1000 }, error => (error ? reject(error) : resolve())));
      await Promise.all(tracks.map(({ index }) => fsp.rename(temp(index), path.join(this.dir, `${name}-${index}.srt`))));
      this.log(`${tracks.length} subtitles taken out in ${Math.round((Date.now() - begun) / 1000)}s: ${path.basename(filePath)}`);
    } catch (error) {
      await Promise.all(tracks.map(({ index }) => fsp.rm(temp(index), { force: true })));
      throw error;
    }
  }

  async srt(filePath, tracks, wanted, where) {
    return shift(await fsp.readFile(await this.file(filePath, tracks, wanted), 'utf8'), where);
  }

  async tidy() {
    for (const name of await fsp.readdir(this.dir).catch(() => [])) {
      const full = path.join(this.dir, name), { mtimeMs } = await fsp.stat(full).catch(() => ({ mtimeMs: Date.now() }));
      if (Date.now() - mtimeMs > KEEP_FOR) await fsp.rm(full, { force: true });
    }
  }
}

/** Where the picture of a copied stream really begins when asked for `at` seconds: on the key frame before it. */
function pictureStart(filePath, at) {
  if (!(at > 0)) return Promise.resolve(0);
  const args = ['-v', 'error', '-select_streams', 'v:0', '-read_intervals', `${at}%+#1`, '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', filePath];
  return new Promise(resolve => execFile('ffprobe', args, { timeout: 8000 }, (error, stdout) => {
    const start = Number.parseFloat(stdout);
    resolve(!error && start >= 0 && start <= at ? start : at);
  }));
}

module.exports = { SubtitleFiles, shift, stamp, pictureStart };
