'use strict';
/**
 * Which audio track a movie or episode plays.
 *
 * Files often carry several languages and the first one is not always English (Masterplan, 2026-12-27, played in
 * Italian). A viewer's own choice always wins; without one the first ordinary track in the house language is used,
 * and a file that doesn't have it plays its first track, as before.
 */
const fsp = require('fs/promises');
const { execFile } = require('child_process');
const { isDiscImage } = require('./disc-image');

const EXTRA = /comment|descri|narrat|karaoke|isolated|music only/i;      // tracks nobody means by "English"
const SAME = { ger: 'de', fre: 'fr', chi: 'zh', dut: 'nl', cze: 'cs', gre: 'el', rum: 'ro', may: 'ms', per: 'fa',
  slo: 'sk', ice: 'is', mac: 'mk', alb: 'sq', arm: 'hy', baq: 'eu', bur: 'my', geo: 'ka', wel: 'cy' };
const NAMES = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

function languageName(code) {
  try { return NAMES.of(SAME[code] || code) || ''; } catch { return ''; }
}

function probe(filePath) {
  const args = ['-v', 'error', '-select_streams', 'a', '-show_entries',
    'stream=codec_name,channels:stream_tags=language,title:stream_disposition=comment,visual_impaired', '-of', 'json', filePath];
  return new Promise((resolve, reject) => execFile('ffprobe', args, { timeout: 8000, maxBuffer: 4 << 20 },
    (error, stdout) => (error ? reject(error) : resolve(JSON.parse(stdout).streams || []))));
}

function describe(stream, index) {
  const code = String(stream.tags?.language || '').toLowerCase();
  const title = String(stream.tags?.title || '').trim();
  const extra = Boolean(stream.disposition?.comment || stream.disposition?.visual_impaired) || EXTRA.test(title);
  const channels = stream.channels > 2 ? ' surround' : '';
  const name = languageName(code) || `Track ${index + 1}`;
  return { index, language: code, codec: stream.codec_name || null, extra, label: name + (extra ? ` (${title || 'extra'})` : channels) };
}

class AudioTracks {
  /** facts: MediaFacts, when the caller has one; then the file is not read a second time. */
  constructor({ language = 'eng', read = probe, keep = 500, facts = null } = {}) {
    Object.assign(this, { name: languageName(language), read, keep, facts });
    this.known = new Map();        // file -> { mtime, tracks }
  }

  /** The file's audio tracks; empty when it can't be read, so playback starts the way it always did. */
  async list(filePath) {
    if (isDiscImage(filePath)) return [];
    if (this.facts) return (await this.facts.of(filePath)).sounds;
    try {
      const mtime = (await fsp.stat(filePath)).mtimeMs;
      const known = this.known.get(filePath);
      if (known?.mtime === mtime) return known.tracks;
      const tracks = (await this.read(filePath)).map(describe);
      this.known.delete(filePath);
      this.known.set(filePath, { mtime, tracks });
      if (this.known.size > this.keep) this.known.delete(this.known.keys().next().value);
      return tracks;
    } catch (error) {
      console.warn(`[Audio] tracks not read: ${error.message.split('\n')[0]}`);
      return [];
    }
  }

  /** wanted: a track number the viewer picked, or nothing. */
  async choose(filePath, wanted) {
    const tracks = await this.list(filePath);
    const picked = Number.parseInt(wanted, 10);
    const index = picked >= 0 ? picked
      : tracks.find(track => !track.extra && languageName(track.language) === this.name)?.index ?? 0;
    return { index, codec: tracks[index]?.codec || null, tracks };
  }
}

module.exports = { AudioTracks };
