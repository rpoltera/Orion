'use strict';
/**
 * Orion loop monitor.
 * Orion serves every HLS request, every StuckGuard check and every channel
 * start from one Node event loop, so any synchronous child_process call
 * (execSync / spawnSync) stops all channels for as long as it runs.
 * This module (a) times those calls and records the slow ones by command,
 * and (b) tracks event-loop delay, and writes a summary every 5 minutes to
 * the journal and to <ORION_DATA_DIR>/loopmon.json.
 * Load it before anything else that destructures child_process.
 */
const { DATA_DIR } = require('./platform');
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { monitorEventLoopDelay } = require('perf_hooks');

const SLOW_MS = 40;        // record sync calls at least this slow
const LOUD_MS = 200;       // log immediately at least this slow
const INTERVAL_MS = 5 * 60 * 1000;

const blockers = new Map(); // label -> { n, total, max }
const hist = monitorEventLoopDelay({ resolution: 10 });
hist.enable();

function label(name, args) {
  let s = String(args[0] || '');
  if (name === 'spawnSync' || name === 'execFileSync') {
    s += ' ' + (Array.isArray(args[1]) ? args[1].slice(0, 4).join(' ') : '');
  }
  return name + ': ' + s.replace(/https?:\/\/\S+/g, 'URL').replace(/\s+/g, ' ').trim().slice(0, 90);
}

for (const name of ['execSync', 'spawnSync', 'execFileSync']) {
  const orig = cp[name];
  if (typeof orig !== 'function' || orig.__loopMon) continue;
  const wrapped = function (...args) {
    const t0 = process.hrtime.bigint();
    try { return orig.apply(this, args); }
    finally {
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      if (ms >= SLOW_MS) {
        const k = label(name, args);
        const b = blockers.get(k) || { n: 0, total: 0, max: 0 };
        b.n++; b.total += ms; b.max = Math.max(b.max, ms);
        blockers.set(k, b);
        if (ms >= LOUD_MS) console.warn(`[LoopMon] event loop blocked ${Math.round(ms)}ms by ${k}`);
      }
    }
  };
  wrapped.__loopMon = true;
  cp[name] = wrapped;
}

function snapshot(reset) {
  const ms = v => Math.round(v / 1e4) / 100;  // ns -> ms, 2 decimals
  const snap = {
    at: new Date().toISOString(),
    loopDelayMs: { p50: ms(hist.percentile(50)), p99: ms(hist.percentile(99)), p999: ms(hist.percentile(99.9)), max: ms(hist.max) },
    blockers: [...blockers.entries()]
      .sort((a, b) => b[1].total - a[1].total).slice(0, 8)
      .map(([k, v]) => ({ call: k, count: v.n, totalMs: Math.round(v.total), maxMs: Math.round(v.max) })),
  };
  if (reset) { hist.reset(); blockers.clear(); }
  return snap;
}

setInterval(() => {
  const s = snapshot(true);
  console.log(`[LoopMon] 5min loop delay p50=${s.loopDelayMs.p50}ms p99=${s.loopDelayMs.p99}ms max=${s.loopDelayMs.max}ms | top blockers: ` +
    (s.blockers.map(b => `${b.call} x${b.count} max ${b.maxMs}ms`).join(' ; ') || 'none'));
  try {
    const dir = DATA_DIR;
    fs.writeFileSync(path.join(dir, 'loopmon.json'), JSON.stringify(s, null, 2));
  } catch (_) {}
}, INTERVAL_MS).unref();

module.exports = { snapshot };
global.__orionLoopMon = { snapshot };
