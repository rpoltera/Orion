'use strict';
/**
 * The page colour that suits a picture: its strongest colour, darkened so white text reads on it.
 *
 * Repository: of(picture) answers from memory; a picture not seen before is queued and known the next time. ffmpeg
 * shrinks each picture to a few pixels, two at a time and at low priority, and the answers are kept on disk.
 */
const { dataPath } = require('../platform');
const { execFile } = require('child_process');
const fsp = require('fs/promises');
const path = require('path');

const WIDTH = 16, HEIGHT = 9;

function hue(r, g, b, top, span) {
  if (top === r) return ((g - b) / span + 6) % 6;
  return top === g ? (b - r) / span + 2 : (r - g) / span + 4;
}

function toHex(h, saturation, lightness) {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const channel = n => {
    const k = (n + h * 2) % 12;                                   // h is 0..6
    return lightness - chroma / 2 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [0, 8, 4].map(n => Math.round(channel(n) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** pixels: rgb24 bytes. The hue with the most colour behind it wins; a grey picture gives a quiet dark blue. */
function pageColor(pixels) {
  const bins = Array.from({ length: 12 }, () => ({ weight: 0, hue: 0, saturation: 0 }));
  for (let at = 0; at + 2 < pixels.length; at += 3) {
    const [r, g, b] = [pixels[at] / 255, pixels[at + 1] / 255, pixels[at + 2] / 255];
    const top = Math.max(r, g, b), span = top - Math.min(r, g, b);
    if (top < 0.08 || span < 0.04) continue;
    const h = hue(r, g, b, top, span), weight = span;
    const bin = bins[Math.floor(h * 2) % 12];
    bin.weight += weight; bin.hue += h * weight; bin.saturation += span / top * weight;
  }
  const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (best.weight < 1) return toHex(3.6, 0.25, 0.16);
  return toHex(best.hue / best.weight, Math.min(0.6, Math.max(0.3, best.saturation / best.weight)), 0.2);
}

class ArtColors {
  /** The one everybody asks: a picture is measured once for the whole server. */
  static shared() {
    if (!ArtColors.server) {
      ArtColors.server = new ArtColors({
        file: dataPath('art-colors.json'),
        log: message => console.log(`[Artwork] ${message}`),
      });
      ArtColors.server.load();
    }
    return ArtColors.server;
  }

  constructor({ file = null, parallel = 2, ffmpeg = 'ffmpeg', log = () => {} } = {}) {
    Object.assign(this, { file, parallel, ffmpeg, log });
    this.known = new Map();
    this.waiting = new Set();
    this.measuring = new Set();
    this.working = 0;
  }

  async load() {
    if (!this.file) return;
    try { for (const entry of JSON.parse(await fsp.readFile(this.file, 'utf8'))) this.known.set(...entry); }
    catch (error) { if (error.code !== 'ENOENT') this.log(`picture colours not loaded: ${error.message}`); }
  }

  /** 'RRGGBB', or '' while it is not known yet. */
  of(picture) {
    if (!picture) return '';
    if (this.known.has(picture)) return this.known.get(picture);
    if (ArtColors.source(picture) && !this.measuring.has(picture)) { this.waiting.add(picture); this._work(); }
    return '';
  }

  /** The same, waiting a moment for a picture not seen before. */
  async soon(picture, patience = 1500) {
    const until = Date.now() + patience;
    let color = this.of(picture);
    while (!color && picture && !this.known.has(picture) && Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 100));
      color = this.of(picture);
    }
    return color;
  }

  /** What ffmpeg can open for a picture address: a small TMDB copy, or the file behind a local address. */
  static source(picture) {
    if (/^https:\/\/image\.tmdb\.org\/t\/p\//.test(picture)) return picture.replace(/\/t\/p\/[^/]+\//, '/t/p/w300/');
    const local = /^\/api\/localimage\?(?:.*&)?path=([^&]+)/.exec(picture);
    return local ? decodeURIComponent(local[1]) : '';
  }

  _work() {
    while (this.working < this.parallel && this.waiting.size) {
      const picture = [...this.waiting].at(-1);                     // the latest asked for is on someone's screen
      this.waiting.delete(picture);
      this.measuring.add(picture);
      this.working++;
      this._measure(ArtColors.source(picture))
        .then(color => this.known.set(picture, color), () => this.known.set(picture, ''))
        .finally(() => { this.measuring.delete(picture); this.working--; if (this.waiting.size) this._work(); else if (!this.working) this._save(); });
    }
  }

  _measure(source) {
    const args = ['-n', '19', this.ffmpeg, '-v', 'error', '-threads', '1', '-i', source, '-frames:v', '1',
      '-vf', `scale=${WIDTH}:${HEIGHT}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'];
    return new Promise((resolve, reject) => execFile('nice', args, { encoding: 'buffer', timeout: 15000 }, (error, pixels) =>
      (error || pixels.length < WIDTH * HEIGHT * 3 ? reject(error || new Error('no picture')) : resolve(pageColor(pixels)))));
  }

  /** Unreadable pictures are not written down, so a restart tries them again. */
  async _save() {
    if (!this.file) return;
    const temp = `${this.file}.tmp`;
    try {
      await fsp.writeFile(temp, JSON.stringify([...this.known].filter(([, color]) => color)));
      await fsp.rename(temp, this.file);
    } catch (error) { this.log(`picture colours not saved: ${error.message}`); }
  }
}

module.exports = { ArtColors, pageColor };
