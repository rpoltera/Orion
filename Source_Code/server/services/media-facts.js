'use strict';
/**
 * What is inside a movie or episode file: its picture, its languages and its subtitles, in the words the TV shows.
 *
 * Repository: of(filePath) reads a file once and remembers it until the file changes.
 */
const fsp = require('fs/promises');
const { execFile } = require('child_process');
const { isDiscImage } = require('./disc-image');

const CODEC = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1', mpeg2video: 'MPEG-2', mpeg4: 'MPEG-4', vc1: 'VC-1', vp9: 'VP9' };
const SOUND = { eac3: 'EAC3', ac3: 'AC3', aac: 'AAC', dts: 'DTS', truehd: 'TrueHD', flac: 'FLAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis' };
const TEXT = { subrip: 'SRT', mov_text: 'TX3G', ass: 'ASS', ssa: 'SSA', webvtt: 'VTT' };   // the kinds a TV can be given
const SPEAKERS = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 7: '6.1', 8: '7.1' };
const EXTRA = /comment|descri|narrat|karaoke|isolated|music only/i;
const SAME = { ger: 'de', fre: 'fr', chi: 'zh', dut: 'nl', cze: 'cs', gre: 'el', rum: 'ro', may: 'ms', per: 'fa',
  slo: 'sk', ice: 'is', mac: 'mk', alb: 'sq', arm: 'hy', baq: 'eu', bur: 'my', geo: 'ka', wel: 'cy' };
const HDR = new Set(['smpte2084', 'arib-std-b67']);
const NAMES = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

function languageName(code) {
  try { return NAMES.of(SAME[code] || code) || ''; } catch { return ''; }
}

/** "ger", "deu" and "de" are all "de"; '' when it is no language. */
function shortCode(code) {
  try { return new Intl.Locale(SAME[code] || code).language; } catch { return ''; }
}

const languageOf = stream => String(stream.tags?.language || '').toLowerCase();
const titleOf = stream => String(stream.tags?.title || '').trim();
const words = (...parts) => parts.filter(Boolean).join(' ');

function resolution({ width = 0, height = 0 }) {
  if (width >= 3200 || height > 1500) return '4K';
  if (width >= 1800 || height > 800) return '1080p';
  if (width >= 1200 || height > 600) return '720p';
  return height ? `${height}p` : '';
}

/** A TV plays ordinary progressive video. Anything unusual gets a name no TV claims, so it is converted. */
function kindOf(stream) {
  const deep = /^yuv.*1[02](le|be)$/.test(stream.pix_fmt || '');
  const ordinary = /^yuvj?420p(1[02])?(le|be)?$/.test(stream.pix_fmt || '')
    && ['progressive', 'unknown', undefined].includes(stream.field_order);
  return { deep, kind: stream.codec_name + (deep ? '10' : '') + (ordinary ? '' : ' unusual') };
}

function describePicture(stream) {
  const hdr = HDR.has(stream.color_transfer), codec = CODEC[stream.codec_name] || String(stream.codec_name || '').toUpperCase();
  const profile = /^(Main|High)/.test(stream.profile || '') ? stream.profile : '';
  return { ...kindOf(stream), hdr, width: stream.width || 0, height: stream.height || 0, size: resolution(stream),
    label: `${words(resolution(stream), hdr && 'HDR')} (${words(codec, profile)})` };
}

function describeSound(stream, index) {
  const title = titleOf(stream);
  const extra = Boolean(stream.disposition?.comment || stream.disposition?.visual_impaired) || EXTRA.test(title);
  const kind = words(SOUND[stream.codec_name] || String(stream.codec_name || '').toUpperCase(), SPEAKERS[stream.channels]);
  return { index, language: languageOf(stream), codec: stream.codec_name || null, extra,
    label: `${words(languageName(languageOf(stream)) || `Track ${index + 1}`, extra && (title || 'extra'))} (${kind})` };
}

function describeSubtitle(stream, index) {
  const title = titleOf(stream), known = languageName(languageOf(stream));
  const forced = Boolean(stream.disposition?.forced) || /forced/i.test(title);
  const spoken = Boolean(stream.disposition?.hearing_impaired) || /\bsdh\b|\bcc\b/i.test(title);
  const more = title.replace(/\b(forced|sdh|cc|full|subtitles?|srt)\b|[()[\]]/gi, ' ').replace(known, ' ')
    .split(/[\s-]+/).filter(word => !/\d/.test(word)).join(' ').trim();         // no names of release groups
  return { index, language: languageOf(stream), forced, text: Boolean(TEXT[stream.codec_name]),
    label: `${words(known || `Track ${index + 1}`, more, forced && 'Forced', spoken && 'SDH')} (${TEXT[stream.codec_name] || 'picture'})` };
}

function describe({ streams = [], format = {} }) {
  const of = type => streams.filter(stream => stream.codec_type === type);
  const picture = of('video').find(stream => !stream.disposition?.attached_pic);
  return {
    picture: picture ? describePicture(picture) : null,
    sounds: of('audio').map(describeSound),
    subtitles: of('subtitle').map(describeSubtitle).filter(track => track.text),
    mbps: (Number(format.bit_rate) || 0) / 1e6,
    seconds: Number(format.duration) || 0,
  };
}

function probe(filePath) {
  const args = ['-v', 'error', '-show_entries',
    'stream=codec_type,codec_name,profile,pix_fmt,width,height,field_order,color_transfer,channels'
    + ':stream_tags=language,title:stream_disposition=attached_pic,comment,visual_impaired,hearing_impaired,forced'
    + ':format=bit_rate,duration', '-of', 'json', filePath];
  return new Promise((resolve, reject) => execFile('ffprobe', args, { timeout: 8000, maxBuffer: 4 << 20 },
    (error, stdout) => (error ? reject(error) : resolve(JSON.parse(stdout)))));
}

const NOTHING = Object.freeze({ picture: null, sounds: [], subtitles: [], mbps: 0, seconds: 0 });

class MediaFacts {
  constructor({ read = probe, keep = 500 } = {}) {
    Object.assign(this, { read, keep });
    this.known = new Map();        // file -> { mtime, facts }
  }

  /** Empty facts for a file that can't be read, so playback starts the way it always did. */
  async of(filePath) {
    if (!filePath || isDiscImage(filePath)) return NOTHING;
    try {
      const mtime = (await fsp.stat(filePath)).mtimeMs;
      const known = this.known.get(filePath);
      if (known?.mtime === mtime) return known.facts;
      const facts = describe(await this.read(filePath));
      this.known.delete(filePath);
      this.known.set(filePath, { mtime, facts });
      if (this.known.size > this.keep) this.known.delete(this.known.keys().next().value);
      return facts;
    } catch (error) {
      console.warn(`[Media] file not read: ${error.message.split('\n')[0]}`);
      return NOTHING;
    }
  }
}

module.exports = { MediaFacts, describe, languageName, shortCode, NOTHING };
