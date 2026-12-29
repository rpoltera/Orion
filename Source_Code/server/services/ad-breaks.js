'use strict';
/**
 * Where an episode's own commercial breaks were: short silences in which the picture is black.
 *
 * The sound is read first because that is quick; the picture is only looked at where it goes quiet. Every episode is
 * looked at once and remembered (repository). Chapter marks are used when the fades have been cut out of the file.
 */
const { execFile } = require('child_process');
const { RememberedLook } = require('./remembered-look');

const START = 120, END = 90;            // no break this close to the start or the end, in seconds
const APART = 240;                      // two breaks are at least this far from each other
const LOOKS = 120;                      // the most quiet places worth looking at
const AT_ONCE = 4;
const NOT_A_BREAK = /intro|opening|credits|recap|previously|logo|end/i;
const QUIET = /silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g;
const BLACK = /black_start:([\d.]+).*?black_duration:([\d.]+)/g;

const run = (command, args, timeout) => new Promise((resolve, reject) =>
  execFile(command, args, { timeout, maxBuffer: 16 << 20 }, (error, out, err) => (error ? reject(error) : resolve(out + err))));

/** The strongest places that keep their distance from each other, in order of time. */
function spread(places, seconds) {
  const kept = [];
  for (const place of [...places].sort((a, b) => b.strength - a.strength)) {
    const inside = place.at >= START && place.at <= seconds - END;
    if (inside && kept.every(other => Math.abs(other.at - place.at) >= APART)) kept.push(place);
  }
  return kept.map(({ at }) => at).sort((a, b) => a - b);
}

/** Asks ffmpeg. Separate from what is made of the answers, so that can be tested without a video. */
class Listener {
  constructor(ffmpeg = 'ffmpeg') { this.ffmpeg = ffmpeg; }

  read(args, timeout) { return run('nice', ['-n', '10', this.ffmpeg, '-hide_banner', '-nostats', ...args, '-f', 'null', '-'], timeout); }

  async quiet(file) {
    const text = await this.read(['-vn', '-sn', '-i', file, '-map', '0:a:0', '-af', 'aresample=8000,silencedetect=n=-45dB:d=0.25'], 180000);
    return [...text.matchAll(QUIET)].map(([, end, length]) => ({ from: end - length, to: Number(end) }));
  }

  async black(file, { from, to }) {
    const start = Math.max(0, from - 1);
    const text = await this.read(['-ss', String(start), '-t', String(Math.min(6, to - from + 2)), '-an', '-sn', '-i', file,
      '-map', '0:v:0', '-vf', 'scale=160:-2,blackdetect=d=0.08:pix_th=0.12:pic_th=0.97'], 30000).catch(() => '');
    return [...text.matchAll(BLACK)].map(([, at, length]) => ({ at: start + Number(at) + length / 2, strength: Number(length) }));
  }

  async chapters(file) {
    const text = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:chapter=start_time:chapter_tags=title', '-of', 'json', file], 15000);
    const { chapters = [], format = {} } = JSON.parse(text);
    return {
      seconds: Number(format.duration) || 0,
      marks: chapters.filter(({ tags }) => !NOT_A_BREAK.test(tags?.title || '')).map(({ start_time: at }) => ({ at: Number(at), strength: 1 })),
    };
  }
}

class AdBreaks {
  constructor({ store, ffmpeg, listener = new Listener(ffmpeg) }) {
    this.listener = listener;
    this.looks = new RememberedLook({ store, field: 'breaks', look: file => this.find(file) });
  }

  /** The seconds at which this episode went to commercials; [] for a show made without them. */
  of(file) { return this.looks.of(file); }

  /** The same, or null when it takes longer than the viewer would wait; the look goes on for next time. */
  soon(file, patience) { return this.looks.soon(file, patience); }

  async find(file) {
    const { seconds, marks } = await this.listener.chapters(file);
    const quiet = (await this.listener.quiet(file)).filter(({ from, to }) => to >= START && from <= seconds - END);
    const waiting = quiet.sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, LOOKS);
    const fades = [];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) fades.push(...await this.listener.black(file, next));
    }));
    return spread(fades.length ? fades : marks, seconds).map(at => Math.round(at * 100) / 100);
  }
}

module.exports = { AdBreaks, spread };
