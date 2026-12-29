'use strict';
/**
 * Where a video is read: on the graphics card, or on the processor while the card's video reader is nearly full and the
 * processor has time to spare. A full reader makes everybody wait; a big processor is faster then.
 */
const { execFile } = require('child_process');
const os = require('os');

const LOOK_EVERY = 10 * 1000, REMEMBERED = 6, GIVE_UP_AFTER = 3;
const FULL = 75;                       // percent, on average over the last minute
const ENOUGH_CORES = 8, SPARE_LOAD = 0.6;

const askCard = answer => execFile('nvidia-smi', ['--query-gpu=utilization.decoder', '--format=csv,noheader,nounits'], { timeout: 5000, windowsHide: true },
  (error, text) => answer(error, String(text || '').split('\n').map(Number.parseFloat).filter(Number.isFinite)));

class DecodePlace {
  constructor({ ask = askCard, cores = os.cpus().length, load = () => os.loadavg()[0] } = {}) {
    Object.assign(this, { ask, cores, load, seen: [], failures: 0, timer: null });
  }

  /** Starts to watch the card. A computer without one is left alone after a few tries. */
  watch() {
    if (this.timer || this.cores < ENOUGH_CORES) return this;
    this.timer = setInterval(() => this.look(), LOOK_EVERY);
    this.timer.unref();
    this.look();
    return this;
  }

  look() {
    this.ask((error, cards) => {
      if (error || !cards.length) {
        if (++this.failures >= GIVE_UP_AFTER) clearInterval(this.timer);
        return;
      }
      this.failures = 0;
      this.seen = [...this.seen, Math.min(...cards)].slice(-REMEMBERED);      // one card with room is enough
    });
  }

  /** True while the processor should read the video. */
  onProcessor() {
    if (!this.seen.length || this.cores < ENOUGH_CORES || this.load() > this.cores * SPARE_LOAD) return false;
    return this.seen.reduce((sum, busy) => sum + busy, 0) / this.seen.length >= FULL;
  }
}

module.exports = { DecodePlace };
