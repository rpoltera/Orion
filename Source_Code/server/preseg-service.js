#!/usr/bin/env node
// orion-preseg — standalone preseg service for Orion Media Server
// Runs on localhost:3002. Owns preseg.json + probe-cache.json + preseg_temp/.
// Spawns ffmpeg workers. Independent event loop from orion (3001).

'use strict';
const { FFMPEG, FFPROBE, dataPath } = require('./platform');
const express = require('express');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

// === Paths ===
const CONFIG_PATH = dataPath('config.json');
// M5: honour ORION_DATA_DIR so this runs somewhere other than /var/lib.
const SF_DIR = process.env.ORION_SF_DIR ||
  dataPath('sf');

const PRESEG_OUT = process.env.ORION_PRESEG_OUT ||
  path.join(SF_DIR, 'presegs');
try { fs.mkdirSync(PRESEG_OUT, { recursive: true }); } catch (_) {}
function presegOutDir(mediaId) { return path.join(PRESEG_OUT, String(mediaId)); }
function presegLegacyDir(filePath, mediaId) {
  return path.join(path.dirname(filePath), '.hls', String(mediaId));
}
// Copies too big for Orion's own disk go on the media pool.
const CENTRAL_480_DIR = process.env.ORION_HLS480_DIR || '/mnt/media/orion-hls480';
const CENTRAL_720_DIR = process.env.ORION_HLS720_DIR || '/mnt/media/orion-hls720';
const MIN_FREE_BYTES = 2e12;   // stop making 720p copies when less than 2 TB is free
const PROBE_CACHE = path.join(SF_DIR, 'probe-cache.json');
const PRESEG_TEMP = path.join(SF_DIR, 'preseg_temp');
const DEFAULT_PORT = 3002;

// === Orion DB (hls_status writes) ===
let _orionDb = null;
function _ensureOrionDb() {
  if (_orionDb) return _orionDb;
  try {
    const Database = require('better-sqlite3');
    const dbPath = process.env.ORION_DB || dataPath('orion.db');
    _orionDb = new Database(dbPath);
    // Claude 2026-11-06: same 64 MB WAL cap as Orion's own connection, so this writer cannot grow the WAL file either
    try { _orionDb.pragma('journal_size_limit = 67108864'); } catch {}
    _orionDb.exec(`
      CREATE TABLE IF NOT EXISTS hls_status (
        mediaId TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        hlsDir TEXT,
        segCount INTEGER,
        filePath TEXT,
        updatedAt INTEGER,
        source TEXT,
        error TEXT,
        kind TEXT
      )
    `);
    _orionDb.exec('CREATE INDEX IF NOT EXISTS idx_hls_status_status ON hls_status(status)');
    console.log('[DB] orion.db opened for hls_status writes');
    return _orionDb;
  } catch (e) {
    console.error('[DB] cannot open orion.db:', e.message);
    return null;
  }
}
function writeHlsStatus(mediaId, status, opts) {
  const db = _ensureOrionDb();
  if (!db) return;
  opts = opts || {};
  try {
    db.prepare(`
      INSERT INTO hls_status (mediaId, status, hlsDir, segCount, filePath, updatedAt, source, error)
      VALUES (?, ?, ?, ?, ?, ?, 'preseg-service', ?)
      ON CONFLICT(mediaId) DO UPDATE SET
        status=excluded.status,
        hlsDir=COALESCE(excluded.hlsDir, hls_status.hlsDir),
        segCount=COALESCE(excluded.segCount, hls_status.segCount),
        filePath=COALESCE(excluded.filePath, hls_status.filePath),
        updatedAt=excluded.updatedAt,
        source='preseg-service',
        error=excluded.error
    `).run(mediaId, status, opts.hlsDir || null, opts.segCount || null, opts.filePath || null, Date.now(), opts.error || null);
  } catch (e) {
    console.error('[DB] hls_status write failed:', e.message);
  }
}
function closeOrionDb() {
  if (_orionDb) { try { _orionDb.close(); } catch {} _orionDb = null; }
}
process.on('exit', () => closeOrionDb());

// === Config ===
function loadConfig() {
  try {
    const root = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const svc = (root.services && root.services.preseg) || {};
    const inner = svc.config || {};
    return {
      enabled: svc.enabled !== false,
      port: svc.port || DEFAULT_PORT,
      workers: parseInt(inner.workers, 10) || 0,
      skip10Bit: inner.skip10Bit !== false,
      hwAccel: typeof inner.hwAccel === 'string' ? inner.hwAccel.toLowerCase() : 'cpu',
      gpuCount: Math.max(1, parseInt(inner.gpuCount, 10) || 1),
      daysAhead: Math.max(1, Math.min(30, parseInt(inner.daysAhead, 10) || 1)),
      // 0 is a real setting (no GPU workers), so only fall back when unset.
      maxGpuPreseg: Number.isFinite(parseInt(inner.maxGpuPreseg, 10)) ? parseInt(inner.maxGpuPreseg, 10) : 4,
      maxCpuPreseg: Number.isFinite(parseInt(inner.maxCpuPreseg, 10)) ? parseInt(inner.maxCpuPreseg, 10) : 2,
      route10BitToCpu: inner.route10BitToCpu === true,
      threadsPerWorker: Math.max(1, parseInt(inner.threadsPerWorker, 10) || 3),
      excludePaths: inner.excludePaths,

      // Daily scheduled-media preseg
      dailyScheduleEnabled: inner.dailyScheduleEnabled === true,
      dailyScheduleTime: inner.dailyScheduleTime || '00:00',
      purgeUnscheduled: inner.purgeUnscheduled !== false,
    };
  } catch (e) {
    console.error('[Config] load failed:', e.message);
    return { enabled: false, port: DEFAULT_PORT, gpuCount: 1, hwAccel: 'cpu' };
  }
}

let cfg = loadConfig();
let MAX_GPU = 0, MAX_CPU = 0;
let gpuWorkerCount = new Array(cfg.gpuCount).fill(0);
let cpuWorkerCount = 0;

function applyLimits() {
  cfg = loadConfig();
  if (gpuWorkerCount.length !== cfg.gpuCount) {
    gpuWorkerCount = new Array(cfg.gpuCount).fill(0);
  }
  const total = cfg.workers;
  if (total > 0) {
    if (cfg.route10BitToCpu) {
      MAX_GPU = Math.max(1, Math.ceil(total * 0.8));
      MAX_CPU = Math.max(0, total - MAX_GPU);
    } else {
      MAX_GPU = total; MAX_CPU = 0;
    }
  } else {
    MAX_GPU = Math.max(0, cfg.maxGpuPreseg);
    MAX_CPU = Math.max(0, cfg.maxCpuPreseg);
  }
}

// === State ===
let presegDb = {};
let presegQueue = [];
let pendingCache = null; // lazy cache of mediaIds with status='pending'

// === Renditions: one per picture size ===
const { SavedList, StandardRendition, HdRendition } = require('./preseg-renditions');
const standard = new StandardRendition({
  list: new SavedList(path.join(SF_DIR, 'preseg.json')),
  centralDir: CENTRAL_480_DIR,
  centralPaths: ['/MusicVids/'],
});
const hd = new HdRendition({
  list: new SavedList(path.join(SF_DIR, 'preseg720.json')),
  dir: CENTRAL_720_DIR,
});
const RENDITIONS = [standard, hd];
const saveDb = () => standard.list.save();

// Which sizes each channel can play, from Orion's channel list.
const channelSizes = new Map();
const CHANNELS_FRESH_MS = 10 * 60 * 1000;
let channelsReadAt = 0;

function sizesFor(channel) {
  if (!channel || channel.output720 !== true) return [standard];
  // A channel served straight from its copies keeps the 480p set as well, so
  // changing its size never leaves it without pieces to play.
  return channel.presegDirect ? [hd, standard] : [hd];
}

async function readChannels() {
  const answer = await getJsonFromOrion('/api/sf/channels');
  const list = Array.isArray(answer) ? answer : (answer && answer.channels) || [];
  if (!list.length) throw new Error('Orion returned no channels');
  channelSizes.clear();
  for (const c of list) channelSizes.set(c.id, sizesFor(c));
  channelsReadAt = Date.now();
  return list;
}

async function sizesForChannelId(channelId) {
  if (!channelId) return [standard];
  if (Date.now() - channelsReadAt > CHANNELS_FRESH_MS) {
    channelsReadAt = Date.now();   // one try per spell, also when Orion is not answering
    try { await readChannels(); }
    catch (e) { console.error('[Channels] using the last known sizes: ' + e.message); }
  }
  return channelSizes.get(channelId) || [standard];
}

const isQueued = (rendition, mediaId) => presegQueue.some(q => q.rendition === rendition && q.mediaId === mediaId);

function enqueue(rendition, { mediaId, filePath, priority = false }) {
  presegQueue.push({ mediaId, filePath, priority, rendition });
}

// One request to build a file for a channel, in every size that channel plays.
async function requestBuild({ mediaId, filePath, channelId, priority }) {
  const reasons = [];
  let queued = false;
  for (const rendition of await sizesForChannelId(channelId)) {
    const cur = rendition.entry(mediaId) || {};
    if (rendition.isBuilt({ mediaId, filePath })) { reasons.push('already done'); continue; }
    if (cur.status === 'processing') { reasons.push('already processing'); continue; }
    if (isQueued(rendition, mediaId)) { reasons.push('already queued'); continue; }
    rendition.note({ mediaId, filePath }, { status: 'queued', queuedAt: Date.now(), error: undefined, ...(channelId ? { channelId } : {}) });
    enqueue(rendition, { mediaId, filePath, priority: !!priority });
    queued = true;
  }
  return queued ? { queued } : { queued, reason: reasons[0] };
}

// === DB persistence ===
function flushDbSync() {
  for (const rendition of RENDITIONS) rendition.list.flushSync();
}
function loadDb() {
  presegDb = standard.list.load();
  hd.list.load();
  console.log(`[DB] Loaded ${Object.keys(presegDb).length} items, ${Object.keys(hd.list.items).length} finished 720p copies`);
  let zombies = 0;
  for (const mid in presegDb) {
    if (presegDb[mid].status === 'processing') {
      presegDb[mid].status = 'queued'; zombies++;
    }
  }
  if (zombies) console.log(`[DB] Reset ${zombies} zombie processing → queued`);
  rebuildQueue();
}
// Queue order: explicit priority requests first, then whatever airs soonest.
// airStart is stamped on each entry by the daily run and persists in preseg.json.
function sortByAirTime() {
  const airStart = q => q.rendition.entry(q.mediaId)?.airStart ?? Number.MAX_SAFE_INTEGER;
  presegQueue.sort((a, b) => (Number(b.priority) - Number(a.priority)) || (airStart(a) - airStart(b)));
}
function rebuildQueue() {
  presegQueue = [];
  pendingCache = null;
  for (const rendition of RENDITIONS) {
    for (const [mediaId, { status, filePath }] of rendition.entries()) {
      if (status === 'queued' && filePath) enqueue(rendition, { mediaId, filePath });
    }
  }
  sortByAirTime();
  console.log(`[Queue] Rebuilt: ${presegQueue.length} queued items`);
}

// === Probe cache ===
let probeCache = {};
let probeCacheTimer = null;
function loadProbeCache() {
  try { probeCache = JSON.parse(fs.readFileSync(PROBE_CACHE, 'utf8')); }
  catch { probeCache = {}; }
}
function saveProbeCache() {
  if (probeCacheTimer) return;
  probeCacheTimer = setTimeout(() => {
    probeCacheTimer = null;
    fs.writeFile(PROBE_CACHE, JSON.stringify(probeCache), () => {});
  }, 5000);
}
function probe10Bit(filePath, callback) {
  // [FAST-PATH] Now returns object {is10, codec} so caller can stream-copy h264
  let stat;
  try { stat = fs.statSync(filePath); } catch { return callback({ is10: false, codec: '' }); }
  const key = `${filePath}:${stat.size}:${stat.mtimeMs}`;
  const cached = probeCache[key];
  if (cached && typeof cached === 'object') return callback(cached);
  if (typeof cached === 'boolean') {
    // legacy boolean entry — re-probe to get codec
  }
  const p = spawn(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=codec_name,pix_fmt,profile',
    '-of', 'csv=p=0', filePath
  ], { stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  p.stdout.on('data', d => { out += d.toString(); });
  setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 30000);
  p.on('exit', () => {
    const is10 = /\b10\b|main 10|p010|yuv420p10/i.test(out);
    const cm = out.toLowerCase().match(/^(h264|hevc|h265|mpeg2video|vp9|av1|mpeg4|wmv\d|vc1)\b/m);
    const codec = cm ? cm[1] : '';
    const result = { is10, codec };
    probeCache[key] = result;
    saveProbeCache();
    callback(result);
  });
  p.on('error', () => callback({ is10: false, codec: '' }));
}

// === GPU assignment ===
function assignGpu() {
  let min = Infinity, idx = 0;
  for (let i = 0; i < gpuWorkerCount.length; i++) {
    if (gpuWorkerCount[i] < min) { min = gpuWorkerCount[i]; idx = i; }
  }
  return idx;
}

// === Rendition format ===
// Copies are built in the playout engine's channel format (29.97 fps, H.264
// with regular keyframes, English AAC stereo 48 kHz, in the channel's picture
// size), so the engine can stream-copy them straight into a channel instead of
// decoding and re-encoding the source live. Records carry the format name; the
// engine ignores copies in any other format.
const { encodersFor, buildArgs } = require('./preseg-encoders');
const { DecodePlace } = require('./services/decode-place');
const decodePlace = new DecodePlace().watch();

// Same track choice as the playout engine: the non-cover-art video stream,
// the English audio track when one is tagged, and nothing at all when every
// audio track is tagged with a real non-English language.
function probeSource(filePath) {
  const _st = fs.statSync(filePath);
  const _pk = 'src2:' + filePath + ':' + _st.size + ':' + _st.mtimeMs;
  const _hit = probeCache[_pk];
  if (_hit && _hit.v !== undefined) return _hit;
  const out = require('child_process').execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'stream=index,codec_type,codec_name,width,height,pix_fmt,color_transfer,field_order:stream_tags=language:stream_disposition=attached_pic', '-of', 'json', filePath],
    { encoding: 'utf8', timeout: 30000 });
  const all = JSON.parse(out).streams || [];
  const v = all.find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  const auds = all.filter(s => s.codec_type === 'audio');
  const lang = s => String((s.tags && s.tags.language) || '').toLowerCase();
  const isEng = s => ['eng', 'en', 'english'].includes(lang(s));
  const a = auds.find(isEng) || auds[0];
  const foreignOnly = auds.length > 0 && auds.every(s => lang(s) && !isEng(s) && !['und', 'unk', 'mis', 'zxx'].includes(lang(s)));
  const _res = { v, a, foreignOnly };
  probeCache[_pk] = _res;
  saveProbeCache();
  return _res;
}

// === Move temp → NAS ===
// Whatever is left of an earlier attempt goes first, so no old pieces stay behind.
function moveToNas(targetDir, tempDir, callback) {
  fs.rm(targetDir, { recursive: true, force: true }, () =>
  fs.mkdir(targetDir, { recursive: true }, (err) => {
    if (err) return callback(err);
    fs.readdir(tempDir, (err2, files) => {
      if (err2) return callback(err2);
      if (files.length === 0) return callback(new Error('no files to move'));
      let pending = files.length;
      let lastErr = null;
      const tryRename = (file, done) => {
        const src = path.join(tempDir, file);
        const dst = path.join(targetDir, file);
        fs.rename(src, dst, (e) => {
          if (!e) return done();
          fs.copyFile(src, dst, (ce) => {
            if (ce) { lastErr = ce; return done(); }
            fs.unlink(src, () => done());
          });
        });
      };
      files.forEach(f => tryRename(f, () => {
        if (--pending === 0) {
          if (lastErr) return callback(lastErr);
          fs.rmdir(tempDir, () => callback(null));
        }
      }));
    });
  }));
}

// === Worker ===
function noteFailure(item, error) {
  item.rendition.note(item, { status: 'error', error, failedAt: Date.now() });
  writeHlsStatus(item.mediaId, 'error', { filePath: item.filePath, error });
}

function runWorker(item, useCpu) {
  const { filePath, rendition } = item;

  // Excluded trees never get segmented, however they were queued.
  if (_isExcludedPath(filePath)) {
    rendition.note(item, { status: 'skipped', error: 'path excluded', skippedAt: Date.now() });
    afterWorker(useCpu, -1);
    return;
  }

  // Reserve the slot before the async probe below. drain() decides whether
  // to spawn by reading these counters, so incrementing them only after the
  // probe returns let it launch far past the cap.
  const _gpuId = useCpu ? -1 : assignGpu();
  if (_gpuId >= 0) gpuWorkerCount[_gpuId]++;
  if (useCpu) cpuWorkerCount++;

  try { fs.accessSync(filePath); }
  catch {
    noteFailure(item, 'source file not accessible');
    afterWorker(useCpu, _gpuId);   // release the slot reserved above
    return;
  }
  let info;
  try {
    info = probeSource(filePath);
    if (!info.v) throw new Error('no video stream');
  } catch (e) {
    noteFailure(item, 'probe: ' + e.message);
    afterWorker(useCpu, _gpuId);
    return;
  }
  if (info.foreignOnly) {
    // The engine skips these on air, so a rendition would never be played.
    rendition.note(item, { status: 'skipped', error: 'no English audio', skippedAt: Date.now() });
    afterWorker(useCpu, _gpuId);
    return;
  }
  actuallySpawn(item, useCpu, info, _gpuId);
}

function actuallySpawn(item, useCpu, info, reservedGpu) {
  const { mediaId, filePath, rendition } = item;
  // The slot was already reserved in runWorker; assigning and counting a
  // second one here is what let the worker count run away.
  const gpuId = (reservedGpu === undefined)
    ? (useCpu ? -1 : assignGpu())
    : reservedGpu;
  if (reservedGpu === undefined) {
    if (gpuId >= 0) gpuWorkerCount[gpuId]++;
    if (useCpu) cpuWorkerCount++;
  }

  rendition.note(item, { status: 'processing', startedAt: Date.now(), gpuId });

  const tempDir = path.join(PRESEG_TEMP, rendition.tempName(item));
  const encoders = encodersFor(info, !useCpu && cfg.hwAccel === 'nvenc', decodePlace.onProcessor());

  const launch = (attempt) => {
  const encoder = encoders[attempt];
  try { fs.mkdirSync(tempDir, { recursive: true }); } catch {}

  console.log(`[Worker] ${mediaId} ${rendition.name} → ${encoder.name} ${path.basename(filePath)}`);
  const args = buildArgs(encoder, filePath, tempDir, info, rendition.frame);
  args.unshift('-threads', String(cfg.threadsPerWorker));
  const proc = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] });

  let stderrTail = '';
  proc.stderr.on('data', d => {
    stderrTail += d.toString();
    if (stderrTail.length > 4096) stderrTail = stderrTail.slice(-4096);
  });

  proc.on('exit', (code) => {
    if (code === 0) {
      const hlsDir = rendition.folder(item);
      moveToNas(hlsDir, tempDir, (moveErr) => {
        if (moveErr) {
          noteFailure(item, `code=0 moveToNas: ${moveErr.message}`);
        } else {
          rendition.noteBuilt(item, hlsDir);
          writeHlsStatus(mediaId, 'done', { filePath, hlsDir });
        }
        afterWorker(useCpu, gpuId);
      });
    } else {
      const errSummary = stderrTail.split('\n').filter(s => s.trim()).slice(-8).join(' | ');
      if (attempt + 1 < encoders.length) {
        console.warn(`[Worker] ${mediaId} ${encoder.name} failed, trying ${encoders[attempt + 1].name}: ${errSummary}`);
        fs.rm(tempDir, { recursive: true, force: true }, () => launch(attempt + 1));
        return;
      }
      noteFailure(item, `code=${code} ${errSummary}`);
      fs.rm(tempDir, { recursive: true, force: true }, () => {});
      afterWorker(useCpu, gpuId);
    }
  });

  proc.on('error', (err) => {
    noteFailure(item, `spawn: ${err.message}`);
    afterWorker(useCpu, gpuId);
  });
  };
  launch(0);
}

function afterWorker(useCpu, gpuId) {
  if (useCpu) cpuWorkerCount = Math.max(0, cpuWorkerCount - 1);
  else if (gpuId >= 0) gpuWorkerCount[gpuId] = Math.max(0, gpuWorkerCount[gpuId] - 1);
  setImmediate(drain);
}

// === Drain ===
let drainTimer = null;
function drain() {
  if (!cfg.enabled) return;
  applyLimits();
  if (MAX_GPU === 0 && MAX_CPU === 0) return;

  if (presegQueue.length < 100) {
    if (pendingCache === null) {
      pendingCache = [];
      for (const mid in presegDb) {
        if (presegDb[mid].status === 'pending') pendingCache.push(mid);
      }
    }
    let promoted = 0;
    while (pendingCache.length && promoted < 200) {
      const mid = pendingCache.shift();
      if (presegDb[mid] && presegDb[mid].status === 'pending' && presegDb[mid].filePath) {
        presegDb[mid].status = 'queued';
        enqueue(standard, { mediaId: mid, filePath: presegDb[mid].filePath });
        promoted++;
      }
    }
    if (promoted > 0) { console.log(`[Drain] Promoted ${promoted} pending → queued`); saveDb(); }
  }

  let safety = MAX_GPU + MAX_CPU + 4;
  while (safety-- > 0) {
    const gpuTotal = gpuWorkerCount.reduce((a, b) => a + b, 0);
    let useCpu;
    if (gpuTotal < MAX_GPU) useCpu = false;
    else if (cpuWorkerCount < MAX_CPU) useCpu = true;
    else break;
    const item = presegQueue.shift();
    if (!item) break;
    runWorker(item, useCpu);
  }
}
function startDrainLoop() {
  if (drainTimer) clearInterval(drainTimer);
  drainTimer = setInterval(drain, 5000);
  setImmediate(drain);
  console.log('[Drain] Loop started');
}
function stopDrainLoop() {
  if (drainTimer) { clearInterval(drainTimer); drainTimer = null; }
  console.log('[Drain] Loop stopped');
}


// === Daily Scheduled Media Preseg ============================================
let dailyTimer = null;
let lastDailyRunDate = null;

function getJsonFromOrion(reqPath) {
  return new Promise((resolve, reject) => {
    const http = require('http');
    const r = http.request({
      hostname: '127.0.0.1',
      port: 3001,
      path: reqPath,
      method: 'GET',
      timeout: 120000
    }, resp => {
      let body = '';
      resp.on('data', d => body += d);
      resp.on('end', () => {
        if (resp.statusCode < 200 || resp.statusCode >= 300) {
          return reject(new Error('Orion HTTP ' + resp.statusCode + ': ' + body.slice(0,300)));
        }
        try { resolve(JSON.parse(body)); }
        catch (e) { reject(new Error('Invalid Orion JSON: ' + e.message)); }
      });
    });
    r.on('error', reject);
    r.on('timeout', () => r.destroy(new Error('Orion schedule timeout')));
    r.end();
  });
}

function localDayWindow(now = new Date(), days) {
  // Was fixed at one day. Callers can now ask for a longer window; the
  // default stays 1 so existing behaviour is unchanged.
  const n = Math.max(1, Math.min(30,
    parseInt(days !== undefined ? days : cfg.daysAhead, 10) || 1));

  const from = new Date(now);
  from.setHours(0, 0, 0, 0);

  const to = new Date(from);
  to.setDate(to.getDate() + n);

  return { from: from.getTime(), to: to.getTime(), days: n };
}

function clearHlsStatus(mediaId) {
  try {
    const db = _ensureOrionDb();
    if (db) db.prepare('DELETE FROM hls_status WHERE mediaId = ?').run(mediaId);
  } catch (e) {
    console.error('[DailyPreseg] hls_status delete failed:', mediaId, e.message);
  }
}

// Thousands of renditions at ~1,500 segment files each take many minutes to
// delete on the pools; rmSync blocked the whole service (HTTP, drain) for
// that long. Deletes go through the async API instead.
async function removeEntryHls(mediaId, entry) {
  if (!entry) return false;

  const candidates = new Set();

  if (entry.hlsDir) candidates.add(entry.hlsDir);
  if (entry.segDir) candidates.add(entry.segDir);

  if (entry.filePath) {
    // Current external preseg-service layout
    candidates.add(path.join(path.dirname(entry.filePath), '.hls', mediaId));

    // Legacy/in-process Orion layout
    const fileBase = path.basename(entry.filePath, path.extname(entry.filePath));
    candidates.add(path.join(path.dirname(entry.filePath), '.hls', fileBase));
  }

  let removed = false;

  for (const dir of candidates) {
    try {
      if (dir && fs.existsSync(dir)) {
        await fs.promises.rm(dir, { recursive: true, force: true });
        console.log('[DailyPreseg] Removed: ' + dir);
        removed = true;
      }
    } catch (e) {
      console.error('[DailyPreseg] Failed removing ' + dir + ': ' + e.message);
    }
  }

  return removed;
}

// Paths that should never be pre-segmented, matched as substrings.
// Set with excludePaths; nothing is left out by default.
function _excludedPaths() {
  const v = cfg.excludePaths;
  if (Array.isArray(v)) return v.filter(Boolean);
  if (typeof v === 'string' && v.trim()) {
    return v.split(',').map(x => x.trim()).filter(Boolean);
  }
  return [];
}

function _isExcludedPath(p) {
  if (!p) return false;
  const list = _excludedPaths();
  for (const frag of list) if (p.includes(frag)) return true;
  return false;
}
// Every folder that can hold a .hls directory: the folder of each library
// file (movies and TV episodes, all versions) plus anything presegDb knows.
function _libraryDirs() {
  const dirs = new Set();
  const db = _ensureOrionDb();
  if (db) {
    for (const key of ['movies', 'tvShows']) {
      try {
        const row = db.prepare('SELECT value FROM kv_arrays WHERE key = ?').get(key);
        for (const m of (row ? JSON.parse(row.value) : [])) {
          if (m.filePath) dirs.add(path.dirname(m.filePath));
          for (const v of (m.versions || [])) if (v && v.filePath) dirs.add(path.dirname(v.filePath));
        }
      } catch (e) {
        console.error('[DailyPreseg] library read failed (' + key + '):', e.message);
      }
    }
  }
  for (const e of Object.values(presegDb)) if (e && e.filePath) dirs.add(path.dirname(e.filePath));
  return dirs;
}

// Remove every rendition that is not for scheduled media, including ones
// presegDb never tracked (older builds, the legacy <fileBase> layout).
// Renditions being built right now are left alone.
async function sweepUnscheduledHls(neededIds, dryRun, inScope) {
  let scanned = 0, removed = 0, kept = 0;
  const sample = [];
  for (const dir of _libraryDirs()) {
    if (!inScope(dir + '/')) continue;
    const hls = path.join(dir, '.hls');
    let entries;
    try { entries = fs.readdirSync(hls); } catch { continue; }
    scanned++;
    for (const name of entries) {
      const rec = presegDb[name];
      if (rec && rec.status === 'processing') { kept++; continue; }
      if (neededIds.has(name) && rec && rec.status === 'done' && rec.fmt === standard.fmt) { kept++; continue; }
      const full = path.join(hls, name);
      removed++;
      if (sample.length < 25) sample.push(full);
      if (dryRun) continue;
      try { await fs.promises.rm(full, { recursive: true, force: true }); }
      catch (e) { console.error('[DailyPreseg] Failed removing ' + full + ': ' + e.message); }
    }
    if (!dryRun) {
      try { if (!fs.readdirSync(hls).length) await fs.promises.rmdir(hls); } catch {}
    }
  }
  console.log('[DailyPreseg] .hls sweep' + (dryRun ? ' (dry run)' : '') + ': ' + scanned +
    ' folders, removed ' + removed + ', kept ' + kept);
  return { foldersWithHls: scanned, removed, kept, sample };
}

// Orion's channel page counts finished copies in hls_status; 720p ones count too.
function publishHdStatus(items) {
  const db = _ensureOrionDb();
  if (!db) return;
  const built = items.filter(item => hd.isBuilt(item));
  db.transaction(() => {
    for (const item of built) writeHlsStatus(item.mediaId, 'done', { filePath: item.filePath, hlsDir: hd.folder(item) });
  })();
}

async function roomForHd() {
  try {
    const { bavail, bsize } = await fs.promises.statfs(CENTRAL_720_DIR);
    if (bavail * bsize > MIN_FREE_BYTES) return true;
    console.error('[DailyPreseg] Less than 2 TB free, not making 720p copies');
  } catch (e) { console.error('[DailyPreseg] 720p folder not usable: ' + e.message); }
  return false;
}

// Queue every scheduled item that has no usable copy in this size.
async function queueMissing(rendition, items, dryRun) {
  const counts = { scheduled: items.length, queued: 0, alreadyDone: 0, missing: 0 };

  // Soonest-airing first, so what is on next gets built next.
  for (const item of items.sort((a, b) => a.start - b.start)) {
    if (!fs.existsSync(item.filePath)) {
      console.warn('[DailyPreseg] Scheduled source missing: ' + item.filePath);
      counts.missing++;
      continue;
    }

    const cur = rendition.entry(item.mediaId);
    if (cur) cur.airStart = item.start;

    if (rendition.isBuilt(item)) { counts.alreadyDone++; continue; }
    // Skipped (no English audio) stays skipped; nothing would play it.
    if (cur && cur.status === 'skipped' && cur.error === 'no English audio') continue;

    if (cur && cur.status === 'processing') continue;
    counts.queued++;
    if (dryRun || isQueued(rendition, item.mediaId)) continue;

    rendition.set(item.mediaId, {
      ...(cur && cur.status !== 'done' ? cur : {}),
      status: 'queued',
      filePath: item.filePath,
      channelId: item.channelId,
      queuedAt: Date.now(),
      source: 'daily-schedule',
      airStart: item.start
    });
    enqueue(rendition, item);
  }
  return counts;
}

async function runDailyScheduledPreseg(opts = {}) {
  const purge = opts.purge !== undefined ? !!opts.purge : cfg.purgeUnscheduled !== false;
  const dryRun = opts.dryRun === true;
  // A manual run can be limited to some trees (path prefixes); the nightly
  // run covers everything.
  const only = Array.isArray(opts.onlyPaths) && opts.onlyPaths.length ? opts.onlyPaths : null;
  const inScope = p => !only || (!!p && only.some(pre => p.startsWith(pre)));

  const { from, to, days } = localDayWindow(new Date(), opts.days);
  console.log(
    '[DailyPreseg] Building ' + days + ' day(s): ' +
    new Date(from).toString() + ' -> ' + new Date(to).toString()
  );

  const schedule = await getJsonFromOrion(
    '/api/sf/schedule?from=' + encodeURIComponent(from) +
    '&to=' + encodeURIComponent(to)
  );

  const channels = await readChannels();

  // What each size has to have, by library id, with the soonest time it airs.
  const plan = new Map(RENDITIONS.map(r => [r, new Map()]));
  const need = (item, start) => {
    for (const rendition of channelSizes.get(item.channelId) || [standard]) {
      const prev = plan.get(rendition).get(item.mediaId);
      if (!prev || start < prev.start) plan.get(rendition).set(item.mediaId, { ...item, start });
    }
  };
  const nowMs = Date.now();

  for (const channel of Array.isArray(schedule) ? schedule : []) {
    const channelId = channel?.channel?.id || null;

    for (const prog of (channel.programs || [])) {
      if (!prog || !prog.mediaId || !prog.filePath) continue;

      // IPTV/remote streams are never presegged
      if (/^https?:\/\//i.test(prog.filePath)) continue;

      // Excluded trees.
      if (_isExcludedPath(prog.filePath)) continue;

      // Already aired: nothing left to play from a rendition.
      if (prog.end && prog.end <= nowMs) continue;

      if (!inScope(prog.filePath)) continue;

      need({ mediaId: prog.mediaId, filePath: prog.filePath, channelId }, prog.start || nowMs);
    }
  }

  // Claude 2026-11-06: single-show channels (Doc Martin, Barney Miller, ...) replay
  // their whole series nonstop, so EVERY episode stays presegged and is never purged.
  // Ask Orion for up to 30 days of those channels only, so the whole rotation is covered
  // even when it is longer than daysAhead. If this lookup fails, skip the purge this run.
  let skipPurge = false;
  try {
    // One show only: a showTitle, its episode list, and no time blocks or playout list.
    const single = channels.filter(c => c && c.active !== false && c.seriesSchedule &&
      c.seriesSchedule.showTitle && Array.isArray(c.seriesSchedule.episodes) && c.seriesSchedule.episodes.length &&
      !(c.timeBlocks && c.timeBlocks.length) && !(c.playout && c.playout.length));
    // Orion only builds schedules 7 days ahead, so read each channel's own episode
    // list and look up file paths from the library (one request per show).
    let added = 0;
    for (const c of single) {
      const show = c.seriesSchedule.showTitle;
      const lib = await getJsonFromOrion('/api/library/tvShows/byShow/' + encodeURIComponent(show));
      const eps = Array.isArray(lib) ? lib : (lib && (lib.episodes || lib.items)) || [];
      const byId = new Map(), bySE = new Map();
      for (const e of eps) {
        if (!e || !e.filePath) continue;
        if (e.id) byId.set(e.id, e);
        if (e.season != null && e.episode != null && !bySE.has(e.season + '|' + e.episode)) bySE.set(e.season + '|' + e.episode, e);
      }
      let found = 0;
      for (const ep of c.seriesSchedule.episodes) {
        const it = byId.get(ep.mediaId) || bySE.get(ep.season + '|' + ep.episode);
        if (!it) continue;
        found++;
        const mid = byId.has(ep.mediaId) ? ep.mediaId : it.id;
        if (/^https?:\/\//i.test(it.filePath) || _isExcludedPath(it.filePath) || !inScope(it.filePath)) continue;
        // Built after everything that airs in the window.
        need({ mediaId: mid, filePath: it.filePath, channelId: c.id }, to + 1);
        added++;
      }
      // If most of a channel's episodes cannot be found, something is wrong: do not purge.
      if (found < c.seriesSchedule.episodes.length * 0.5) {
        skipPurge = true;
        console.error('[DailyPreseg] ' + c.name + ': only ' + found + ' of ' + c.seriesSchedule.episodes.length +
          ' episodes found in the library, skipping purge this run');
      }
    }
    if (single.length) {
      console.log('[DailyPreseg] Single-show channels kept whole: ' + single.map(c => c.name).join(', ') +
        ' (' + added + ' episodes)');
    }
  } catch (e) {
    skipPurge = true;
    console.error('[DailyPreseg] Single-show channel lookup failed, skipping purge this run: ' + e.message);
  }

  const neededIds = new Set(plan.get(standard).keys());
  if (!(await roomForHd())) plan.delete(hd);

  const bySize = {};
  for (const [rendition, needed] of plan) {
    bySize[rendition.name] = await queueMissing(rendition, [...needed.values()], dryRun);
  }
  console.log('[DailyPreseg] Scheduled from now through the window: ' + JSON.stringify(bySize));

  if (!dryRun) {
    sortByAirTime();
    // Start building before the cleanup: deleting thousands of old
    // renditions takes a long time and need not hold up what airs next.
    saveDb();
    pendingCache = null;
    setImmediate(drain);
  }

  if (!dryRun && !only && plan.has(hd)) {
    hd.forgetOthers(plan.get(hd));
    publishHdStatus([...plan.get(hd).values()]);
  }

  let dbRemoved = 0;
  let sweep = null;

  if (purge && !skipPurge) {
    // Do not remove an item while its ffmpeg worker is actually processing it.
    for (const [mid, entry] of Object.entries(presegDb)) {
      if (neededIds.has(mid)) continue;
      if (entry && entry.status === 'processing') continue;
      if (!inScope(entry && entry.filePath)) continue;
      dbRemoved++;
      if (dryRun) continue;

      await removeEntryHls(mid, entry);
      delete presegDb[mid];
      if (!hd.isBuilt({ filePath: entry && entry.filePath })) clearHlsStatus(mid);
    }

    if (!dryRun) {
      // Remove yesterday / library-wide items from the waiting queue.
      presegQueue = presegQueue.filter(q => (plan.get(q.rendition) || neededIds).has(q.mediaId) || !inScope(q.filePath));
      pendingCache = null;
      saveDb();
    }

    sweep = await sweepUnscheduledHls(neededIds, dryRun, inScope);
  }

  const result = {
    ok: true,
    dryRun,
    onlyPaths: only,
    date: new Date(from).toLocaleDateString(),
    days,
    sizes: bySize,
    dbRemoved,
    sweep,
    purge
  };

  console.log('[DailyPreseg] Result: ' + JSON.stringify(result));
  return result;
}

// Orion may still be starting, or busy: try again until the schedule is read.
const PLAN_RETRY_MS = 5 * 60 * 1000;
const PLAN_TRIES = 12;
async function runUntilPlanned(opts) {
  for (let attempt = 1; attempt <= PLAN_TRIES; attempt++) {
    try { return await runDailyScheduledPreseg(opts); }
    catch (e) { console.error('[DailyPreseg] Run ' + attempt + ' of ' + PLAN_TRIES + ' failed: ' + e.message); }
    await new Promise(done => setTimeout(done, PLAN_RETRY_MS));
  }
}

function startDailyScheduler() {
  if (dailyTimer) clearInterval(dailyTimer);

  // Check the clock every 30 seconds. Run only once per local calendar day.
  dailyTimer = setInterval(() => {
    try {
      cfg = loadConfig();
      if (!cfg.dailyScheduleEnabled) return;

      const now = new Date();
      const hhmm =
        String(now.getHours()).padStart(2, '0') + ':' +
        String(now.getMinutes()).padStart(2, '0');

      const dateKey =
        now.getFullYear() + '-' +
        String(now.getMonth() + 1).padStart(2, '0') + '-' +
        String(now.getDate()).padStart(2, '0');

      if (hhmm !== cfg.dailyScheduleTime) return;
      if (lastDailyRunDate === dateKey) return;

      lastDailyRunDate = dateKey;

      runUntilPlanned();
    } catch (e) {
      console.error('[DailyPreseg] Scheduler error:', e.message);
    }
  }, 30000);

  console.log(
    '[DailyPreseg] Scheduler active — enabled=' +
    cfg.dailyScheduleEnabled +
    ' time=' + cfg.dailyScheduleTime
  );
}

// === HTTP API ===
const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) => res.json({ ok: true, enabled: cfg.enabled, uptime: process.uptime() }));

const allRecords = () => RENDITIONS.flatMap(r => r.entries().map(([, entry]) => entry));

app.get('/status', (req, res) => {
  const filterChannelId = req.query.channelId; // optional — count only items for this channel
  let done = 0, processing = 0, queued = 0, error = 0, skipped = 0, pending = 0;
  for (const { channelId, status: s } of allRecords()) {
    if (filterChannelId && channelId !== filterChannelId) continue;
    if (s === 'done') done++;
    else if (s === 'processing') processing++;
    else if (s === 'queued') queued++;
    else if (s === 'error') error++;
    else if (s === 'pending') pending++;
    else if (s && s.indexOf('skipped') === 0) skipped++;
  }
  const gpuTotal = gpuWorkerCount.reduce((a, b) => a + b, 0);
  res.json({
    done, processing, queued, error, skipped, pending,
    workers: gpuTotal + cpuWorkerCount,
    maxWorkers: MAX_GPU + MAX_CPU,
    gpuWorkers: gpuTotal, cpuWorkers: cpuWorkerCount,
    maxGpu: MAX_GPU, maxCpu: MAX_CPU,
    gpuPerGpu: gpuWorkerCount.slice(),
    enabled: cfg.enabled,
    total: allRecords().length,
    queueLen: presegQueue.length
  });
});

app.get('/presegged/:mediaId', (req, res) => {
  const entry = presegDb[req.params.mediaId];
  res.json({
    presegged: !!(entry && entry.status === 'done'),
    status: entry ? entry.status : 'unknown',
    hlsDir: (entry && entry.status === 'done') ? entry.hlsDir : null
  });
});

// Per-channel aggregate counts. Returns: { "channelId1": {done, processing, queued, error, skipped, pending, total}, ... }
// "_none" bucket holds items without a channelId (e.g., from /queue not /queue/bulk).
app.get('/status/by-channel', (req, res) => {
  const counts = {};
  for (const v of allRecords()) {
    const ch = v.channelId || '_none';
    if (!counts[ch]) counts[ch] = { done: 0, processing: 0, queued: 0, error: 0, skipped: 0, pending: 0, total: 0 };
    counts[ch].total++;
    const s = v.status;
    if (s === 'done') counts[ch].done++;
    else if (s === 'processing') counts[ch].processing++;
    else if (s === 'queued') counts[ch].queued++;
    else if (s === 'error') counts[ch].error++;
    else if (s === 'pending') counts[ch].pending++;
    else if (s && s.indexOf('skipped') === 0) counts[ch].skipped++;
  }
  res.json(counts);
});

app.post('/queue', async (req, res) => {
  const { mediaId, filePath, priority, channelId } = req.body || {};
  if (!mediaId || !filePath) return res.status(400).json({ error: 'mediaId and filePath required' });
  const result = await requestBuild({ mediaId, filePath, channelId, priority });
  if (priority) sortByAirTime();
  setImmediate(drain);
  res.json(result);
});

// Bulk queue — one HTTP call for many items. Optional top-level channelId tags every item.
// Body: { items: [{mediaId, filePath, channelId?}, ...], channelId?: "default for all items" }
app.post('/queue/bulk', async (req, res) => {
  const items = req.body && req.body.items;
  const defaultChannelId = req.body && req.body.channelId;
  if (!Array.isArray(items)) return res.status(400).json({ error: 'items array required' });
  let queued = 0, skipped = 0, errored = 0;
  for (const item of items) {
    if (!item || !item.mediaId || !item.filePath) { errored++; continue; }
    const result = await requestBuild({ ...item, channelId: item.channelId || defaultChannelId });
    if (result.queued) queued++; else skipped++;
  }
  setImmediate(drain);
  res.json({ queued, skipped, errored, total: items.length });
});

app.post('/reset/:mediaId', (req, res) => {
  const mid = req.params.mediaId;
  const entry = presegDb[mid];
  if (!entry) return res.status(404).json({ error: 'not found' });
  if (!entry.filePath) return res.status(400).json({ error: 'no filePath on entry' });
  entry.status = 'queued';
  delete entry.error;
  enqueue(standard, { mediaId: mid, filePath: entry.filePath });
  saveDb();
  setImmediate(drain);
  res.json({ reset: true });
});

app.delete('/item/:mediaId', (req, res) => {
  const mid = req.params.mediaId;
  if (!presegDb[mid]) return res.status(404).json({ error: 'not found' });
  delete presegDb[mid];
  presegQueue = presegQueue.filter(q => q.mediaId !== mid);
  saveDb();
  res.json({ deleted: true });
});





// === [SCAN-API] Library scan + folder/file add endpoints ===
const SCAN_VIDEO_EXTS = new Set(['.mp4','.mkv','.avi','.mov','.m4v','.ts','.m2ts','.webm','.mpg','.mpeg','.wmv']);

function _scanWalkVideos(dir, results, depth) {
  results = results || []; depth = depth || 0;
  if (depth > 12) return results;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return results; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) _scanWalkVideos(full, results, depth + 1);
    else if (SCAN_VIDEO_EXTS.has(path.extname(e.name).toLowerCase())) results.push(full);
  }
  return results;
}

function _scanDonePaths() {
  const done = new Set();
  for (const [k, v] of Object.entries(presegDb)) {
    if (v && v.status === 'done' && v.filePath) done.add(v.filePath);
  }
  return done;
}

// Resolve a file path to its real mediaId from the Orion library.
// Segments are looked up by mediaId at playback time, so a made-up id
// means the output can never be found and the work is wasted.
let _pathIdCache = null;
let _pathIdCacheAt = 0;

function _mediaIdForPath(filePath) {
  if (!filePath) return null;

  // Cache the whole path->id map; rebuilding per file would be far worse.
  if (!_pathIdCache || Date.now() - _pathIdCacheAt > 300000) {
    _pathIdCache = new Map();
    _pathIdCacheAt = Date.now();
    try {
      const db = _ensureOrionDb();
      if (db) {
        const rows = db.prepare(
          "SELECT key, value FROM kv_arrays WHERE key IN ('tvShows','movies','music','musicVideos')"
        ).all();
        for (const r of rows) {
          let arr;
          try { arr = JSON.parse(r.value); } catch { continue; }
          if (!Array.isArray(arr)) continue;
          for (const m of arr) {
            const p = m && (m.path || m.filePath);
            if (p && m.id) _pathIdCache.set(p, m.id);
          }
        }
      }
    } catch (e) {
      console.warn('[Scan] could not build path->id map: ' + e.message);
    }
    console.log('[Scan] path->id map: ' + _pathIdCache.size + ' entries');
  }

  return _pathIdCache.get(filePath) || null;
}

function _scanEnqueueItems(items) {
  let queued = 0, skipped = 0;
  for (const it of items) {
    if (!it || !it.filePath) { skipped++; continue; }
    // Prefer the library's own id. A synthetic one produces segments that
    // playback can never resolve, so only use it as a last resort and mark
    // it clearly rather than hiding it behind a timestamp.
    const mid = it.mediaId
      || _mediaIdForPath(it.filePath)
      || ('unlinked-' + Buffer.from(String(it.filePath)).toString('base64url').slice(-24));
    const cur = presegDb[mid];
    if (cur && cur.status === 'done') { skipped++; continue; }
    if (cur && cur.status === 'processing') { skipped++; continue; }
    if (presegQueue.find(q => q.mediaId === mid || q.filePath === it.filePath)) { skipped++; continue; }
    presegDb[mid] = { ...(cur || {}), status: 'queued', filePath: it.filePath, queuedAt: Date.now() };
    delete presegDb[mid].error;
    enqueue(standard, { mediaId: mid, filePath: it.filePath });
    queued++;
  }
  if (queued > 0) { saveDb(); setImmediate(drain); }
  return { queued, skipped };
}

// POST /scan-library — find all library files not yet presegged, queue them
app.post('/scan-library', (req, res) => {
  try {
    const Database = require('better-sqlite3');
    const db = new Database(dataPath('orion.db'), { readonly: true });
    const tvRow = db.prepare("SELECT value FROM kv_arrays WHERE key='tvShows'").get();
    const mvRow = db.prepare("SELECT value FROM kv_arrays WHERE key='movies'").get();
    db.close();
    const tv = tvRow ? JSON.parse(tvRow.value) : [];
    const mv = mvRow ? JSON.parse(mvRow.value) : [];
    const done = _scanDonePaths();
    const candidates = [];
    for (const it of [...tv, ...mv]) {
      const fp = it.filePath;
      if (!fp || done.has(fp)) continue;
      try { fs.accessSync(fp); } catch { continue; }
      candidates.push({ mediaId: it.id, filePath: fp });
    }
    const result = _scanEnqueueItems(candidates);
    console.log('[ScanAPI] /scan-library: ' + candidates.length + ' candidates → queued=' + result.queued + ' skipped=' + result.skipped);
    res.json({ ok: true, candidates: candidates.length, queued: result.queued, skipped: result.skipped });
  } catch (e) {
    console.error('[ScanAPI] scan-library error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST /add-folder { folderPath }
app.post('/add-folder', (req, res) => {
  try {
    const folderPath = (req.body || {}).folderPath;
    if (!folderPath) return res.status(400).json({ error: 'folderPath required' });
    if (!fs.existsSync(folderPath)) return res.status(404).json({ error: 'folder not found' });
    const files = _scanWalkVideos(folderPath);
    const done = _scanDonePaths();
    const items = files.filter(fp => !done.has(fp)).map(fp => ({ filePath: fp }));
    const result = _scanEnqueueItems(items);
    console.log('[ScanAPI] /add-folder ' + folderPath + ': ' + files.length + ' videos → queued=' + result.queued);
    res.json({ ok: true, found: files.length, queued: result.queued, skipped: result.skipped });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /add-file { filePath }
app.post('/add-file', (req, res) => {
  try {
    const filePath = (req.body || {}).filePath;
    if (!filePath) return res.status(400).json({ error: 'filePath required' });
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'file not found' });
    const result = _scanEnqueueItems([{ filePath }]);
    res.json({ ok: true, queued: result.queued, skipped: result.skipped });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/daily-run', async (req, res) => {
  try {
    const result = await runDailyScheduledPreseg(req.body || {});
    res.json(result);
  } catch (e) {
    console.error('[DailyPreseg] Manual run failed:', e.stack || e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/config', (req, res) => res.json(cfg));

app.put('/config', (req, res) => {
  try {
    const root = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    root.services = root.services || {};
    root.services.preseg = root.services.preseg || {};
    if (typeof req.body.enabled === 'boolean') {
      root.services.preseg.enabled = req.body.enabled;
    }
    root.services.preseg.config = root.services.preseg.config || {};
    for (const k of ['workers', 'skip10Bit', 'hwAccel', 'gpuCount', 'maxGpuPreseg', 'maxCpuPreseg', 'route10BitToCpu', 'threadsPerWorker',
                      'dailyScheduleEnabled', 'dailyScheduleTime', 'purgeUnscheduled', 'daysAhead', 'excludePaths']) {
      if (k in req.body) root.services.preseg.config[k] = req.body[k];
    }
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(root, null, 2));
    const wasEnabled = cfg.enabled;
    cfg = loadConfig();
    applyLimits();
    if (cfg.enabled && !wasEnabled) startDrainLoop();
    else if (!cfg.enabled && wasEnabled) stopDrainLoop();
    res.json({ updated: true, config: cfg });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// === Shutdown ===
function gracefulShutdown(signal) {
  console.log(`[Service] ${signal} — flushing and exiting`);
  stopDrainLoop();
  flushDbSync();
  process.exit(0);
}
process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.once('SIGINT', () => gracefulShutdown('SIGINT'));

// === Startup ===
function start() {
  console.log(`[Service] orion-preseg starting (pid=${process.pid})`);
  console.log('[Service] config:', JSON.stringify(cfg));
  try {
    fs.mkdirSync(SF_DIR, { recursive: true });
    fs.mkdirSync(PRESEG_TEMP, { recursive: true });
  } catch (e) { console.error('[Service] mkdir:', e.message); }
  // Claude 2026-11-06: nothing is being built yet at startup (processing items are reset to
  // queued and start over), so temp folders left by the previous run are orphans. Remove the
  // ones untouched for 2+ minutes (a killed ffmpeg from the old process has stopped writing).
  try {
    const cutoff = Date.now() - 120000;
    let n = 0;
    for (const name of fs.readdirSync(PRESEG_TEMP)) {
      const full = path.join(PRESEG_TEMP, name);
      let st; try { st = fs.statSync(full); } catch { continue; }
      if (!st.isDirectory() || st.mtimeMs > cutoff) continue;
      fs.rmSync(full, { recursive: true, force: true }); n++;
    }
    if (n) console.log('[Service] Removed ' + n + ' leftover temp folder(s) from the previous run');
  } catch (e) { console.error('[Service] temp cleanup:', e.message); }
  loadDb();
  loadProbeCache();
  applyLimits();
  const port = cfg.port || DEFAULT_PORT;
  app.listen(port, '127.0.0.1', () => {
    console.log(`[Service] HTTP listening on http://127.0.0.1:${port}`);
    if (cfg.enabled) startDrainLoop();
    else console.log('[Service] config disabled — HTTP serving but not draining');

    startDailyScheduler();
    // The 720p queue is not kept on disk, so work it out again. Nothing is deleted here.
    if (cfg.enabled && cfg.dailyScheduleEnabled) runUntilPlanned({ purge: false });
  });
}
start();
