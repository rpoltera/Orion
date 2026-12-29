'use strict';
// Adds new movies and episodes soon after they land.
// It polls folder modification times (a folder's time moves whenever a file is
// added or renamed in it) because change events are not reliable on the pooled
// shares. A file is added only once its size has stopped growing.
const fs = require('fs');
const path = require('path');

const PARALLEL = 16;

async function inParallel(items, worker) {
  let next = 0;
  const lane = async () => { while (next < items.length) await worker(items[next++]); };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, lane));
}

/** Remembers each folder's time and returns the files of folders that changed. */
function createFolderSnapshot(fsp = fs.promises) {
  const folders = new Map(); // folder -> { mtimeMs, children }

  async function visit(folder, changedFiles) {
    let stat;
    try { stat = await fsp.stat(folder); } catch { return null; }
    let record = folders.get(folder);
    if (!record || record.mtimeMs !== stat.mtimeMs) {
      let entries;
      try { entries = await fsp.readdir(folder, { withFileTypes: true }); } catch { return null; }
      const visible = entries.filter(entry => !entry.name.startsWith('.'));
      record = {
        mtimeMs: stat.mtimeMs,
        children: visible.filter(e => e.isDirectory()).map(e => path.join(folder, e.name)),
      };
      folders.set(folder, record);
      for (const e of visible) if (!e.isDirectory()) changedFiles.push(path.join(folder, e.name));
    }
    return record;
  }

  return {
    async changedFiles(roots) {
      const changed = [];
      const seen = new Set();
      let level = [...roots];
      while (level.length) {
        const below = [];
        await inParallel(level, async folder => {
          const record = await visit(folder, changed);
          if (!record) return;
          seen.add(folder);
          for (const child of record.children) below.push(child);
        });
        level = below;
      }
      for (const folder of folders.keys()) if (!seen.has(folder)) folders.delete(folder);
      return changed;
    },
  };
}

function createLibraryWatcher({
  getRoots,      // () => { movies: [folder], tvShows: [folder] }
  adder,         // { known(type), add(type, items) }
  scanFolder,    // (folder, type) => items found directly in that folder
  isMedia,       // (type, file) => boolean
  fsp = fs.promises,
  log = console,
}) {
  const snapshots = new Map();
  const pending = new Map(); // file -> { type, size }
  let running = null; // the pass in progress, shared by the timer and "Run now"

  const snapshotFor = type => {
    if (!snapshots.has(type)) snapshots.set(type, createFolderSnapshot(fsp));
    return snapshots.get(type);
  };

  async function notice(type, roots) {
    const changed = await snapshotFor(type).changedFiles(roots);
    const candidates = changed.filter(file => isMedia(type, file) && !pending.has(file));
    if (!candidates.length) return;
    const known = adder.known(type);
    for (const file of candidates) if (!known.has(file)) pending.set(file, { type, size: null });
    const healed = adder.heal(type, candidates.filter(file => known.has(file)));
    if (healed) log.log(`[Watcher] ${healed} ${type} now play their remaining copy`);
  }

  async function settled(type) {
    const ready = [];
    for (const [file, entry] of pending) {
      if (entry.type !== type) continue;
      let size;
      try { size = (await fsp.stat(file)).size; } catch { pending.delete(file); continue; }
      if (size > 0 && size === entry.size) ready.push(file); else entry.size = size;
    }
    return ready;
  }

  async function addReady(type) {
    const ready = await settled(type);
    if (!ready.length) return;
    const wanted = new Set(ready);
    const items = [];
    for (const folder of new Set(ready.map(file => path.dirname(file)))) {
      try {
        for (const item of await scanFolder(folder, type)) if (wanted.has(item.filePath)) items.push(item);
      } catch (e) { log.error(`[Watcher] cannot read ${folder}: ${e.message}`); }
      await new Promise(resolve => setImmediate(resolve)); // keep streams served
    }
    ready.forEach(file => pending.delete(file));
    const added = adder.add(type, items);
    if (added.length) {
      log.log(`[Watcher] added ${added.length} new ${type}: ${added.slice(0, 5).map(i => i.fileName).join(' | ')}`);
    }
  }

  async function pass() {
    try {
      for (const [type, roots] of Object.entries(getRoots())) {
        if (!roots?.length) continue;
        await notice(type, roots);
        await addReady(type);
      }
    } catch (e) {
      log.error('[Watcher] check failed:', e.message);
    }
  }

  function tick() {
    running ||= pass().finally(() => { running = null; });
    return running;
  }

  return {
    tick,
    /** An asked-for scan: look for changes, then give anything new a moment to settle. */
    async checkNow({ settleMs = 5000 } = {}) {
      await tick();
      if (!pending.size) return;
      await new Promise(resolve => setTimeout(resolve, settleMs));
      await tick();
    },
    start({ everyMs = 30000, afterMs = 120000 } = {}) {
      setTimeout(() => { tick(); setInterval(tick, everyMs).unref(); }, afterMs).unref();
      log.log(`[Watcher] watching library folders (every ${everyMs / 1000}s)`);
    },
  };
}

module.exports = { createLibraryWatcher, createFolderSnapshot };
