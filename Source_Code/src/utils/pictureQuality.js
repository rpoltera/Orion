/**
 * Which picture a title is played in.
 *
 * Every step below the original is made from the one file while it plays, so nothing is stored twice. QualityPilot
 * chooses a step that fits the connection and moves down, or back up, when the connection changes.
 */
export const WAYS = [
  ['auto', 'Auto', 'Plays the original when this screen can show it, and converts the rest.'],
  ['direct', 'Force direct play', 'Always the original picture, such as 4K. Never converted.'],
  ['convert', 'No direct play', 'Always converted. For a browser that has trouble with a file.'],
];
export const SIZES = [['4k', '4K', 3840], ['1080p', '1080p', 1920], ['720p', '720p', 1280], ['480p', '480p', 854], ['360p', '360p', 640]];

const CODECS = { h264: 'avc1.640033', h26410: 'avc1.6E0033', hevc: 'hvc1.1.6.L153.B0', hevc10: 'hvc1.2.4.L153.B0', av1: 'av01.0.12M.08', av110: 'av01.0.12M.10', vp9: 'vp09.00.51.08', vp8: 'vp8' };

/** What this browser makes of a file's own picture. reads: it can show it; well: in its right colours too. */
export function browserShows({ kind = '', hdr } = {}, { mediaSource = window.ManagedMediaSource || window.MediaSource, bright = window.matchMedia?.('(dynamic-range: high)').matches } = {}) {
  const [plain, unusual] = kind.split(' ');
  const container = /^vp[89]/.test(plain) ? 'webm' : 'mp4';
  const reads = plain === 'h264' || Boolean(CODECS[plain] && mediaSource?.isTypeSupported(`video/${container}; codecs="${CODECS[plain]}"`));
  return { reads, well: reads && !unusual && (!hdr || Boolean(bright)) };
}

// An Orion that was not restarted since this came in does not describe the original yet.
const UNDESCRIBED = Object.freeze({ id: 'original', label: 'Original' });

/** What a title can be played in, best first. offered: Orion's answer; shows: browserShows. */
export function stepsFor({ qualities, converted, original }, way, shows = browserShows) {
  if (way === 'convert') return converted;
  if (way === 'direct') return original === undefined ? [UNDESCRIBED] : [original].filter(Boolean);
  if (!original?.sendable || !shows(original).well) return original ? converted : qualities;
  return [original, ...converted.filter(step => !(original.mbps && step.mbps >= original.mbps))];
}

const ROOM = 1.3;                  // a connection should be this much faster than the picture
const LONG_STALL = 4, HOPELESS = 12;               // seconds
const QUIET = 3 * 60 * 1000;       // this long without trouble before a better picture is tried

/** The step for a wish such as '1080p': that one, or the best that is not bigger. */
export function stepFor(steps, wish) {
  const width = SIZES.find(([id]) => id === wish)?.[2] || Infinity;
  return steps.find(step => step.id === wish) || steps.find(step => step.width <= width * 1.1) || steps.at(-1) || null;
}

export class QualityPilot {
  constructor(steps, now = Date.now) {
    Object.assign(this, { steps, now, at: 0, stalls: 0, changed: now() });
  }

  get step() { return this.steps[this.at] || null; }

  /** speed: megabits a second, 0 when it could not be measured. */
  begin(speed) {
    const fits = this.steps.findIndex(step => !speed || step.mbps * ROOM <= speed);
    this.at = fits < 0 ? this.steps.length - 1 : fits;
    return this.step;
  }

  /** The picture stood still this many seconds. Answers the new step, or null when nothing changes. */
  stalled(seconds) {
    if (seconds < LONG_STALL) return null;
    this.stalls += 1;
    return this.stalls >= 3 || seconds >= HOPELESS ? this.move(1) : null;
  }

  /** A new measurement while all is well. */
  measured(speed) {
    const better = this.steps[this.at - 1];
    const calm = this.now() - this.changed >= QUIET;
    return better && calm && speed >= better.mbps * ROOM * 1.3 ? this.move(-1) : null;
  }

  move(by) {
    this.stalls = 0;
    this.changed = this.now();
    if (!this.steps[this.at + by]) return null;
    this.at += by;
    return this.step;
  }
}

const KEPT = { quality: ['orion_quality', 'auto'], way: ['orion_play_way', 'auto'] };
/** The viewer's own choices, kept in this browser. */
export const kept = {
  read(name) { try { return localStorage.getItem(KEPT[name][0]) || KEPT[name][1]; } catch { return KEPT[name][1]; } },
  write(name, value) { try { localStorage.setItem(KEPT[name][0], value); } catch { /* private window: this visit only */ } },
};

/** Megabits a second between this browser and Orion, 0 when unknown. Never takes longer than `patience`. */
export async function connectionSpeed(API, patience = 1500) {
  const giveUp = new AbortController(), timer = setTimeout(() => giveUp.abort(), patience);
  let bytes = 0, from = 0;
  try {
    const { body, ok } = await fetch(`${API}/playback/speed`, { signal: giveUp.signal, cache: 'no-store' });
    if (!ok) return 0;
    from = performance.now();
    for (const reader = body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
    }
  } catch { /* out of time: what arrived says enough */ } finally { clearTimeout(timer); }
  const seconds = (performance.now() - from) / 1000;
  return from && bytes ? (bytes * 8) / 1e6 / Math.max(seconds, 0.001) : 0;
}
