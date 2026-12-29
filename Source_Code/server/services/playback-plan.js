'use strict';
/**
 * How a title is sent to a TV: the original picture whenever the TV can show it (nothing is re-made, so it looks its
 * best and costs the graphics card nothing), otherwise the best picture that has to be converted.
 */
const CONVERTED = [               // best first
  { quality: '1080p', width: 1920, mbps: 8 },
  { quality: '720p', width: 1280, mbps: 4 },
  { quality: '480p', width: 854, mbps: 2 },
  { quality: '360p', width: 640, mbps: 0.8 },
];
const FULL = { quality: '4k', width: 3840, mbps: 15 };
const WIDTH_OF = { 720: 1280, 1080: 1920, 2160: 3840 };
const MOST_ORIGINAL_MBPS = 40;    // more than this can stall a TV on Wi-Fi

/** Direct play, the viewer's own choice: the file's picture when the screen can show it, always, or never. */
const DIRECT = ['auto', 'force', 'never'];
const directFrom = value => (DIRECT.includes(value) ? value : 'auto');
/** The kinds of picture a stream can carry as they are. */
const isSendable = picture => /^(h264|hevc|mpeg2video|vc1)/.test(picture?.kind || '');

/** tv = { plays: ['h264', 'hevc', 'hevc10', 'hdr'], hears: ['ac3', 'eac3'], width: 1920, direct: 'auto' }. */
function tvFrom(query) {
  const height = Math.min(2160, Math.max(480, Number.parseInt(query.height, 10) || 1080));
  const list = (value, none) => String(value || none).split(',').map(kind => kind.trim()).filter(Boolean);
  return { plays: list(query.plays, 'h264'), hears: list(query.hears, ''), width: WIDTH_OF[height] || 1920, direct: directFrom(query.direct) };
}

const ORDINARY_TV = Object.freeze({ plays: ['h264'], width: 1920 });

function bestQuality({ picture, mbps }, tv) {
  if (!picture) return '720p';
  if (tv.direct === 'force') return 'original';
  // Even a 720p TV reads 1080p video and shrinks it itself.
  const fits = picture.width <= Math.max(tv.width, 1920);
  const colours = !picture.hdr || tv.plays.includes('hdr');
  if (tv.direct !== 'never' && fits && colours && tv.plays.includes(picture.kind) && mbps <= MOST_ORIGINAL_MBPS) return 'original';
  const wanted = Math.min(picture.width, tv.width);
  return (CONVERTED.find(step => step.width <= wanted * 1.1) || CONVERTED[2]).quality;
}

/** What is really sent when the viewer asked for this. automatic: the quality used when nothing is picked. */
function chosenQuality(asked, automatic, { direct }) {
  const overruled = direct === 'force' || (direct === 'never' && asked === 'original');
  return asked === 'best' || overruled ? automatic : asked;
}

/** With direct play forced, sound the TV can read itself is left alone too. */
const keepsSound = (sound, { direct, hears = [] }) => direct === 'force' && hears.includes(sound?.codec);

const speed = mbps => `${mbps >= 10 ? Math.round(mbps) : Math.round(mbps * 10) / 10} Mbps`;

/** What the viewer can pick. automatic: the quality used when nothing is picked. */
function qualityChoices({ picture, mbps }, automatic, direct = 'auto') {
  if (!picture) return [];
  const original = `${mbps ? `${speed(mbps)} ` : ''}${picture.size} (Original)`;
  if (direct === 'force') return [{ id: 'best', label: original }];
  const lower = CONVERTED.filter(step => step.width <= picture.width * 1.1 && !(mbps && step.mbps >= mbps));
  return [
    { id: 'best', label: `Automatic (${automatic === 'original' ? 'Original' : automatic})` },
    ...(direct === 'never' ? [] : [{ id: 'original', label: original }]),
    ...lower.map(step => ({ id: step.quality, label: `${speed(step.mbps)} ${step.quality}` })),
  ];
}

const FILES_BROWSERS_READ = {
  '.mp4': { pictures: /^(h264|hevc|av1|vp9)/, sound: ['aac', 'mp3', 'opus', 'flac'] },
  '.webm': { pictures: /^(vp8|vp9|av1)/, sound: ['opus', 'vorbis'] },
};
FILES_BROWSERS_READ['.m4v'] = FILES_BROWSERS_READ['.mp4'];

/** Whether a browser can be handed the file itself. With more languages Orion has to pick one, so it can't. */
function isBrowserFile({ picture, sounds = [] }, extension) {
  const reads = FILES_BROWSERS_READ[extension];
  return Boolean(reads && reads.pictures.test(picture.kind) && sounds.length <= 1 && sounds.every(({ codec }) => reads.sound.includes(codec)));
}

/**
 * What a browser can be given, best first: qualities, and converted: the same without the file's own picture.
 * Browsers read ordinary H.264 as it is; every other kind is converted. original describes the file's own picture, for
 * a browser that knows it can show more than that.
 */
function browserChoices(facts, extension = '') {
  const { picture, mbps } = facts;
  if (!picture) return { qualities: [], converted: [], original: null };
  const fitting = [FULL, ...CONVERTED].filter(step => step.width <= picture.width * 1.1);
  const converted = (fitting.length ? fitting : CONVERTED.slice(-1))
    .map(step => ({ id: step.quality, label: `${step.quality === '4k' ? '4K' : step.quality} (${speed(step.mbps)})`, width: step.width, mbps: step.mbps }));
  const original = {
    id: 'original', label: `Original ${picture.size}${mbps ? ` (${speed(mbps)})` : ''}`, width: picture.width, mbps,
    kind: picture.kind, hdr: Boolean(picture.hdr), name: picture.label || '', sendable: isSendable(picture), file: isBrowserFile(facts, extension),
  };
  if (picture.kind !== 'h264') return { qualities: converted, converted, original };
  return { qualities: [original, ...converted.filter(step => !(mbps && step.mbps >= mbps))], converted, original };
}

module.exports = { bestQuality, browserChoices, chosenQuality, isSendable, keepsSound, qualityChoices, tvFrom, ORDINARY_TV };
