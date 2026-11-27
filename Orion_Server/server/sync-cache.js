'use strict';
/**
 * Orion sync-cache â€” takes slow, repeated disk/process work off the event loop.
 *
 * Measured on this server: reading one preseg manifest costs ~9 ms, a stat of
 * the same file ~0.02 ms, and an ffprobe 200-500 ms. The playout engine did
 * ~7,000 manifest reads and ~50 synchronous ffprobes on every start, which
 * froze the single Node event loop (and every channel's HLS handling) for 60+
 * seconds after each restart and for 100-500 ms whenever an episode changed.
 *
 * Both caches are validated by the file's mtime+size, so a rewritten manifest
 * or replaced media file is always re-read. They persist to
 * <ORION_DATA_DIR>/cache/*.json.gz so a restart starts warm.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const cp = require('child_process');

const DIR = path.join(process.env.ORION_DATA_DIR || '/var/lib/orion', 'cache');
const SAVE_DEBOUNCE_MS = 60 * 1000;

function createStore(name, max) {
  const file = path.join(DIR, name + '.json.gz');
  let map = new Map();
  try { map = new Map(JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'))); } catch (_) {}
  let dirty = false, timer = null;
  function save() {
    timer = null;
    if (!dirty) return;
    dirty = false;
    let json;
    try { json = JSON.stringify([...map.entries()]); } catch (_) { return; }
    zlib.gzip(Buffer.from(json), (err, buf) => {
      if (err) return;
      try { fs.mkdirSync(DIR, { recursive: true }); } catch (_) {}
      const tmp = file + '.tmp';
      fs.writeFile(tmp, buf, (e) => { if (!e) fs.rename(tmp, file, () => {}); });
    });
  }
  return {
    get: (k) => map.get(k),
    has: (k) => map.has(k),
    set(k, v) {
      if (map.has(k)) map.delete(k);
      map.set(k, v);
      if (map.size > max) map.delete(map.keys().next().value);
      dirty = true;
      if (!timer) { timer = setTimeout(save, SAVE_DEBOUNCE_MS); if (timer.unref) timer.unref(); }
    },
    size: () => map.size,
    // Write now and resolve when the file is on disk (used by the seeding script).
    flush() {
      return new Promise((resolve) => {
        if (timer) { clearTimeout(timer); timer = null; }
        if (!dirty) return resolve();
        dirty = false;
        let json;
        try { json = JSON.stringify([...map.entries()]); } catch (_) { return resolve(); }
        zlib.gzip(Buffer.from(json), (err, buf) => {
          if (err) return resolve();
          try { fs.mkdirSync(DIR, { recursive: true }); } catch (_) {}
          const tmp = file + '.tmp';
          fs.writeFile(tmp, buf, (e) => { if (e) return resolve(); fs.rename(tmp, file, () => resolve()); });
        });
      });
    },
  };
}

const manifests = createStore('manifests', 15000);
const probes = createStore('probes', 40000);
const stats = { manHit: 0, manMiss: 0, probeHit: 0, probeMiss: 0, probeWarmed: 0 };

/** Drop-in for fs.readFileSync(file, 'utf8') on an HLS manifest. Throws like it when missing. */
function readManifest(file) {
  const st = fs.statSync(file);
  const h = manifests.get(file);
  if (h && h[0] === st.mtimeMs && h[1] === st.size) { stats.manHit++; return h[2]; }
  const text = fs.readFileSync(file, 'utf8');
  stats.manMiss++;
  manifests.set(file, [st.mtimeMs, st.size, text]);
  return text;
}

function probeKey(kind, filePath, st) { return kind + '|' + filePath + '|' + st.mtimeMs + '|' + st.size; }

/** Cached synchronous ffprobe (or any command whose output depends only on the file). Returns stdout as a string. */
function probeSync(kind, filePath, cmd, timeoutMs) {
  const st = fs.statSync(filePath);              // throws if the file is gone, as the probe would have failed
  const key = probeKey(kind, filePath, st);
  const hit = probes.get(key);
  if (hit !== undefined) { stats.probeHit++; return hit; }
  const out = cp.execSync(cmd, { timeout: timeoutMs }).toString();
  stats.probeMiss++;
  probes.set(key, out);
  return out;
}

// Background warmer: probe upcoming files asynchronously (2 at a time, low
// priority) so the synchronous call above is nearly always a cache hit.
const queue = []; const inflight = new Set(); let running = 0;
function pump() {
  while (running < 2 && queue.length) {
    const j = queue.shift();
    running++;
    cp.exec('nice -n 10 ' + j.cmd, { timeout: j.timeout, maxBuffer: 4 << 20 }, (err, stdout) => {
      running--; inflight.delete(j.key);
      if (!err && stdout) { probes.set(j.key, String(stdout)); stats.probeWarmed++; }
      pump();
    });
  }
}
function warmProbe(kind, filePath, cmd, timeoutMs) {
  let st;
  try { st = fs.statSync(filePath); } catch (_) { return; }
  const key = probeKey(kind, filePath, st);
  if (probes.has(key) || inflight.has(key)) return;
  inflight.add(key);
  queue.push({ key, cmd, timeout: timeoutMs || 15000 });
  pump();
}

setInterval(() => {
  console.log(`[SyncCache] 5min manifests hit/miss ${stats.manHit}/${stats.manMiss} (${manifests.size()} cached) | probes hit/miss ${stats.probeHit}/${stats.probeMiss}, warmed ${stats.probeWarmed} (${probes.size()} cached)`);
  stats.manHit = stats.manMiss = stats.probeHit = stats.probeMiss = stats.probeWarmed = 0;
}, 5 * 60 * 1000).unref();

module.exports = {
  readManifest, probeSync, warmProbe, stats, DIR,
  flush: () => Promise.all([manifests.flush(), probes.flush()]),
  _stores: { manifests, probes },
};
