// Live-load-balanced GPU picker.  The old implementation hard-coded four GPU
// slots, which caused a container with a single passed-through card to assign
// some channels to CUDA devices 1â€“3.  Always derive the slots from devices
// visible *inside this process*.
const { FFMPEG, FFPROBE, dataPath, isWindows } = require('./platform');
let _playoutGpuLoad = [];
function _visibleGpuCount() {
  try {
    const count = Number(require('./capabilities')().gpuCount);
    if (Number.isFinite(count) && count > 0) return Math.floor(count);
  } catch (_) {}
  return 1;
}

function _syncPlayoutGpuSlots() {
  const count = _visibleGpuCount();
  if (_playoutGpuLoad.length > count) _playoutGpuLoad.length = count;
  while (_playoutGpuLoad.length < count) _playoutGpuLoad.push(0);
  return count;
}

function _gpuForChannel(id) {
  _syncPlayoutGpuSlots();
  let min = _playoutGpuLoad[0];
  for (let i = 1; i < _playoutGpuLoad.length; i++) if (_playoutGpuLoad[i] < min) min = _playoutGpuLoad[i];
  const candidates = [];
  for (let i = 0; i < _playoutGpuLoad.length; i++) if (_playoutGpuLoad[i] === min) candidates.push(i);
  if (candidates.length === 1) return candidates[0];
  let h = 0;
  for (let i = 0; i < id.length; i++) { h = ((h << 5) - h) + id.charCodeAt(i); h = h | 0; }
  return candidates[Math.abs(h) % candidates.length];
}
// [PATCHED] Daily-seeded shuffle - playlist re-orders each day so the same show rotates across time slots
function _dailyShuffleItems(items, channelId) {
  const dayOfEpoch = Math.floor(Date.now() / 86400000);
  let seed = dayOfEpoch;
  for (let i = 0; i < channelId.length; i++) {
    seed = ((seed << 5) - seed + channelId.charCodeAt(i)) | 0;
  }
  let st = seed >>> 0;
  const rand = () => {
    st += 0x6D2B79F5;
    let t = st;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// [PATCHED] Codec detection for selective hwaccel (HEVC uses CPU decode - NVDEC filter chain incompatibility)
function _detectCodecSync(filePath) {
  try {
    const cp = require('child_process');
    const out = cp.execFileSync(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', filePath], { encoding: 'utf8', timeout: 3000 });
    // ffprobe prints the codec twice for MPEG-TS (once per program, once
    // standalone), so this returned "h264\nh264" â€” which never equals
    // 'h264', so the copy-mode check failed and every preseg-backed
    // channel transcoded instead of stream-copying.
    return (out.trim().split('\n')[0] || '').trim();
  } catch { return 'unknown'; }
}


// ============================================================================
// playout-engine.js â€” Clean StreamForge playout engine
// ============================================================================
//
// REPLACES the broken playout/schedule/HLS code in streamforge.js with a clean
// architecture inspired by ErsatzTV:
//
//   1. PRE-COMPUTED PLAYLISTS â€” Each channel has its next 24h of content
//      computed once and cached in memory + written to a concat playlist file.
//      Schedule and "now playing" queries are flat lookups, NOT computations.
//
//   2. ONE FFMPEG PER CHANNEL â€” Each non-live channel runs a single persistent
//      ffmpeg using `-f concat` demuxer. Episodes transition INSIDE ffmpeg.
//      No exit-handler restart, no spawn race, no kill loop.
//
//   3. LIVE IPTV UNCHANGED â€” Channels with `liveStreamId` are not touched by
//      this engine. streamforge.js continues to handle those exactly as before.
//
//   4. AI PROGRAMMING UNCHANGED â€” This engine consumes whatever
//      seriesSchedule.episodes / libraryLoop / playout / genreLoops the rest
//      of streamforge.js produces, including AI-generated programming.
//
// ============================================================================
// INTEGRATION (in streamforge.js):
//
//   const playoutEngine = require('./playout-engine');
//
//   playoutEngine.init({
//     getMediaById,           // function(id) -> media item or null
//     getMediaCombined,       // function() -> array of all media items
//     getSfStream,            // function(streamId) -> IPTV stream config
//     getChannels,            // function() -> array of channels (sfDb.channels)
//     ffmpegPath: ffmpegExe,  // path to ffmpeg binary
//   });
//
//   // Replace existing startHlsSession with this dispatcher:
//   function startHlsSession(ch, opts = {}) {
//     if (ch.liveStreamId) return _startLiveIptvSession(ch, opts); // keep IPTV path
//     return playoutEngine.startChannelStream(ch);
//   }
//
//   // Replace getPlayoutNow:
//   function getPlayoutNow(ch, nowMs) {
//     return playoutEngine.getNowPlaying(ch.id);
//   }
//
//   // Replace buildSchedule:
//   function buildSchedule(ch, fromMs, toMs) {
//     return playoutEngine.getSchedule(ch, fromMs, toMs);
//   }
//
//   // On orion startup (after channels load):
//   playoutEngine.start();
//
// ============================================================================

const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');
const { lookOf } = require('./services/channel-look');
const { EventEmitter } = require('events');
// Cached manifest reads + ffprobe results (see sync-cache.js): keeps the single
// event loop free during startup and episode changes.
const _sc = require('./sync-cache');
const _RS = require('./restart-survival');   // [RESTART-SURVIVE] adopt ffmpegs that outlived the previous Orion
const _PROBE_STREAMS_CMD = (f) => 'ffprobe -v error -show_entries format=duration:stream=index,codec_type,codec_name,pix_fmt,height,field_order:stream_tags=language:stream_disposition=attached_pic -of json ' + JSON.stringify(f);
const _PROBE_CODECDUR_CMD = (f) => 'ffprobe -v error -select_streams v:0 -show_entries stream=codec_name:format=duration -of default=nw=1:nk=1 ' + JSON.stringify(f);

const HLS_BASE = dataPath('sf', 'hls');
const PLAYLIST_HOURS = 24; // generate 24h of playlist per channel
const REFRESH_INTERVAL_MS = 10 * 60 * 1000; // re-check playlists every 10 min

// State
const playlists = new Map(); // channelId -> { items, generatedAt, durationMs }
const streams = new Map();   // channelId -> { proc, startedAt, channelId, restarts }
let deps = null;             // injected by init()
let started = false;

// [720-PILOT] separate rendition store for channels with output720=true
let _db720 = { mtime: 0, data: {} };
function _get720Db() {
  try {
    const f = dataPath('sf', 'preseg720.json');
    const m = fs.statSync(f).mtimeMs;
    if (m !== _db720.mtime) { _db720 = { mtime: m, data: JSON.parse(fs.readFileSync(f, 'utf8')) }; }
  } catch {}
  return _db720.data;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// INIT
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function init(injectedDeps) {
  deps = {
    getMediaById: injectedDeps.getMediaById,
    getMediaCombined: injectedDeps.getMediaCombined,
    getSfStream: injectedDeps.getSfStream,
    getChannels: injectedDeps.getChannels,
    ffmpegPath: injectedDeps.ffmpegPath || FFMPEG,
    outputWidth: injectedDeps.outputWidth || 854,
    outputHeight: injectedDeps.outputHeight || 480,
    playbackCoordinator: injectedDeps.playbackCoordinator || null, // [PHASE0-OBSERVE]
    breaks: injectedDeps.breaks || null,   // ChannelBreaks: what a lineup channel shows while it has no program on
    picturesDir: injectedDeps.picturesDir || HLS_BASE,
  };
  try { fs.mkdirSync(HLS_BASE, { recursive: true }); } catch {}
}

function start({ prebuffer = true } = {}) {
  if (started) return;
  started = true;
  const channels = deps.getChannels() || [];
  console.log(`[PlayoutEngine] Starting â€” ${channels.length} channels`);

  // Stagger channel startup to avoid all ffmpegs spawning at exactly the same moment
  if (prebuffer) channels.forEach((ch, i) => {
    if (ch.liveStreamId || ch.active === false) return; // skip live IPTV â€” handled elsewhere
    setTimeout(() => {
      try {
        regeneratePlaylist(ch);
        startChannelStream(ch);
      } catch (err) {
        console.error(`[PlayoutEngine] Failed to start "${ch.name}":`, err.message);
      }
    }, 500 + i * 300);
  });

  // Periodic playlist refresh
  setInterval(() => {
    for (const ch of (deps.getChannels() || [])) {
      if (ch.liveStreamId) continue;
      const playlist = playlists.get(ch.id);
      const stream = streams.get(ch.id);
      if (!playlist) {
        regeneratePlaylist(ch);
        continue;
      }
      // If stream is running and consumed > half the playlist, regenerate ahead
      if (stream) {
        const elapsedMs = Date.now() - stream.startedAt;
        if (elapsedMs > playlist.durationMs / 2) {
          regeneratePlaylist(ch);
        }
      }
    }
  }, REFRESH_INTERVAL_MS);
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PLAYLIST GENERATION
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function buildPlaylistItems(ch) {
  if (!deps) throw new Error('PlayoutEngine not initialized â€” call init() first');
  let items = [];
  const targetSeconds = PLAYLIST_HOURS * 3600;
  let totalSeconds = 0;

  const tryPush = (mediaId, fallbackItem, durationOverride) => {
    let item = mediaId ? deps.getMediaById(mediaId) : fallbackItem;
    if (!item) item = fallbackItem;
    if (!item || !item.path) return false;
    try { fs.accessSync(item.path); } catch { return false; }
    const duration = durationOverride || item.duration || 1800;
    items.push({
      mediaId: item.id || mediaId,
      filePath: item.path,
      title: item.title || item.seriesTitle || path.basename(item.path),
      duration,
      season: item.season,
      episode: item.episode,
      seriesTitle: item.seriesTitle,
      thumb: item.thumb,
      summary: item.summary,
    });
    totalSeconds += duration;
    return true;
  };

  // â”€â”€ timeBlocks (chained shift-scheduling) [PATCHED v3] â”€â”€
  let _tbHandled = false;
  if (Array.isArray(ch.timeBlocks) && ch.timeBlocks.length) {
    const _now = new Date();
    const _hhmm = String(_now.getHours()).padStart(2,'0') + ':' + String(_now.getMinutes()).padStart(2,'0');
    const _today = ['sun','mon','tue','wed','thu','fri','sat'][_now.getDay()];
    const _todayKey = _now.getFullYear() + '-' + String(_now.getMonth()+1).padStart(2,'0') + '-' + String(_now.getDate()).padStart(2,'0');
    const _shiftMin = Number(ch.shiftWindowMin) || 30;

    if (!globalThis._orionFiredBlocks) globalThis._orionFiredBlocks = new Map();
    const _firedKey = (idx) => ch.id + '|' + idx;
    const _notFired = (idx) => globalThis._orionFiredBlocks.get(_firedKey(idx)) !== _todayKey;
    const _markFired = (idx) => globalThis._orionFiredBlocks.set(_firedKey(idx), _todayKey);

    const _dayValid = (tb) => {
      if (!tb || !tb.start || !tb.showTitle) return false;
      const days = String(tb.daysOfWeek || 'daily').toLowerCase();
      if (days === 'weekdays' && (_today === 'sat' || _today === 'sun')) return false;
      if (days === 'weekends' && !(_today === 'sat' || _today === 'sun')) return false;
      if (days !== 'daily' && days !== 'weekdays' && days !== 'weekends') {
        const allowed = days.split(/[,\s]+/).map(d => d.trim());
        if (!allowed.includes(_today)) return false;
      }
      return true;
    };

    const _todayBlocks = ch.timeBlocks
      .map((tb, idx) => Object.assign({}, tb, { _idx: idx }))
      .filter(_dayValid);

    // 1) Active block: now within [start,end) and not fired today
    let _selected = _todayBlocks.find(tb =>
      tb.start <= _hhmm && _hhmm < (tb.end || '23:59') && _notFired(tb._idx)
    );

    // 2) Shift-left: no active block, but next upcoming is within shiftWindowMin
    if (!_selected) {
      const _lookAhead = new Date(_now.getTime() + _shiftMin * 60000);
      const _crossesMidnight = _lookAhead.getDate() !== _now.getDate();
      if (!_crossesMidnight) {
        const _lookHHMM = String(_lookAhead.getHours()).padStart(2,'0') + ':' + String(_lookAhead.getMinutes()).padStart(2,'0');
        const _upcoming = _todayBlocks
          .filter(tb => tb.start > _hhmm && tb.start <= _lookHHMM && _notFired(tb._idx))
          .sort((a, b) => a.start.localeCompare(b.start));
        if (_upcoming.length) {
          _selected = _upcoming[0];
          console.log('[PlayoutEngine] timeBlock shift-left: starting "' + _selected.showTitle + '" at ' + _hhmm + ' (scheduled ' + _selected.start + ')');
        }
      }
    }

    if (_selected) {
      const _showNorm = (_selected.showTitle || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const _eps = deps.getMediaCombined()
        .filter(m => m.type !== 'movie' && m.season != null && m.episode != null)
        .filter(m => {
          const t = (m.seriesTitle || m.showName || m.title || m.filename || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          return t === _showNorm || t.startsWith(_showNorm);
        })
        .sort((a, b) => (a.season - b.season) || (a.episode - b.episode));

      if (_eps.length) {
        // Pick episode by day-of-year so it advances daily
        const _yearStart = new Date(_now.getFullYear(), 0, 0);
        const _dayOfYear = Math.floor((_now - _yearStart) / 86400000);
        const _epIdx = _dayOfYear % _eps.length;
        const _ep = _eps[_epIdx];
        console.log('[PlayoutEngine] timeBlock fire: "' + _selected.showTitle + '" S' + _ep.season + 'E' + _ep.episode + ' (single ep, ' + Math.round(_ep.duration || 1800) + 's)');
        tryPush(_ep.id, _ep, _ep.duration || 1800);
        _markFired(_selected._idx);
        _tbHandled = true;
      } else {
        console.warn('[PlayoutEngine] timeBlock show "' + _selected.showTitle + '" has no episodes in library');
      }
    }
  }
  // â”€â”€ seriesSchedule (interleaved show-rotation) [PATCHED v4] â”€â”€
  if (!_tbHandled && ch.seriesSchedule?.episodes?.length) {
    let eps = ch.seriesSchedule.episodes.slice();
    const _showTitlesArr = Array.isArray(ch.seriesSchedule.showTitles)
      ? ch.seriesSchedule.showTitles
      : (ch.seriesSchedule.showTitle ? [ch.seriesSchedule.showTitle] : []);
    const _norm = (x) => (x||'').toLowerCase().replace(/[^a-z0-9]/g, '');

    if (_showTitlesArr.length > 0) {
      const targets = _showTitlesArr.map(_norm);
      const all = deps.getMediaCombined().filter(m => {
        if (m.season == null || m.episode == null) return false;
        const t = _norm(m.seriesTitle || m.showName || m.title || m.filename);
        return targets.some(target => t === target || t.startsWith(target));
      });
      // [PATCHED v10] Try every possible filePath field name
      if (all.length > 0) {
        eps = all.map(m => ({
          mediaId: m.id, season: m.season, episode: m.episode,
          duration: m.duration || 1800, title: 'S'+m.season+'E'+m.episode,
          _show: _norm(m.seriesTitle || m.showName || m.title || m.filename),
          _filePath: m.filePath || m.file_path || m.path || m.fullPath || m.file || m.location || null
        }));
        console.log('[PlayoutEngine] seriesSchedule v10 rebuilt [' + _showTitlesArr.join(', ') + '] -> ' + eps.length + ' episodes; first item keys: ' + (all[0] ? Object.keys(all[0]).slice(0,30).join(',') : 'none'));
      }
    }

    // [PATCHED v4] Interleaved seeded shuffle prevents S01E01 clustering.
    // Each show's eps shuffled with day-of-year seed (stable within day, varies daily).
    // Then round-robin across shows. Single-show channels stay sequential.
    if (eps.length > 1) {
      for (const ep of eps) {
        if (!ep._show) {
          const m = deps.getMediaById(ep.mediaId);
          ep._show = m ? _norm(m.seriesTitle || m.showName || m.title || m.filename) : 'unknown';
        }
      }
      const _byShow = new Map();
      for (const ep of eps) {
        const k = ep._show || 'unknown';
        if (!_byShow.has(k)) _byShow.set(k, []);
        _byShow.get(k).push(ep);
      }
      if (_byShow.size === 1) {
        eps = Array.from(_byShow.values())[0].sort((a,b) => (a.season - b.season) || (a.episode - b.episode));
      } else {
        // Use timestamp-based seed so each rebuild gets a different order
        const _chHash = String(ch.id || '').split('').reduce((a,c) => ((a*31 + c.charCodeAt(0)) | 0), 0);
        const _baseSeed = (((Date.now() / 1000) | 0) ^ _chHash) >>> 0;

        const _seedShuffle = (arr, seed) => {
          const a = arr.slice();
          let t = seed >>> 0;
          const rng = () => {
            t = (t + 0x6D2B79F5) | 0;
            let r = Math.imul(t ^ (t >>> 15), 1 | t);
            r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
            return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
          };
          for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
          }
          return a;
        };

        let _si = 0;
        const _shows = [];
        for (const list of _byShow.values()) {
          _shows.push(_seedShuffle(list, _baseSeed + (_si++ * 7919)));
        }
        const _shows2 = _seedShuffle(_shows, _baseSeed + 31337);
        const _maxLen = _shows2.reduce((m, s) => Math.max(m, s.length), 0);
        const _result = [];
        for (let i = 0; i < _maxLen; i++) {
          for (const showEps of _shows2) {
            if (i < showEps.length) _result.push(showEps[i]);
          }
        }
        eps = _result;
        console.log('[PlayoutEngine] seriesSchedule interleaved: ' + _shows2.length + ' shows, ' + eps.length + ' eps, seed=' + _baseSeed);
      }
    }

    // [PATCHED v8] STRICT one-ep-per-show: dedup by file parent folder, uses ep._filePath directly
    const _seenFolders = new Set();
    const _onePerShow = [];
    const _getShowFolder = (path) => {
      if (!path) return null;
      const m = path.match(/\/tv_shows\/([^/]+)/);
      if (m) return m[1].toLowerCase();
      const mv = path.match(/\/movies\/([^/]+)/);
      if (mv) return mv[1].toLowerCase();
      return null;
    };
    for (const ep of eps) {
      const path = ep._filePath;
      if (!path) continue;
      const folder = _getShowFolder(path);
      if (!folder) continue;
      if (_seenFolders.has(folder)) continue;
      _seenFolders.add(folder);
      _onePerShow.push(ep);
    }
    console.log('[PlayoutEngine] v8 one-ep-per-show (by folder): ' + _onePerShow.length + ' unique folders');
    for (const ep of _onePerShow) {
      // Synthesize a minimal item object so tryPush works without DB lookup
      const item = { id: ep.mediaId, filePath: ep._filePath, duration: ep.duration };
      tryPush(ep.mediaId, item, ep.duration);
    }
  }
    // â”€â”€ libraryLoop (everything in a library, sorted or shuffled) â”€â”€
  else if (!_tbHandled && ch.libraryLoop?.libraryId && !ch.playout?.length && !(ch.genreLoops?.length || ch.genreLoop)) {
    let libItems = deps.getMediaCombined().filter(m => m.libraryId === ch.libraryLoop.libraryId);
    if (!libItems.length) {
      console.warn(`[PlayoutEngine] libraryLoop empty for "${ch.name}"`);
      return items;
    }
    if (ch.libraryLoop.shuffle) {
      libItems = libItems.slice().sort(() => Math.random() - 0.5);
    } else {
      libItems = libItems.slice().sort((a, b) => {
        if (a.season != null && b.season != null) {
          if (a.season !== b.season) return a.season - b.season;
          return (a.episode || 0) - (b.episode || 0);
        }
        return (a.title || '').localeCompare(b.title || '');
      });
    }
    let i = 0;
    const safety = libItems.length * 50;
    while (totalSeconds < targetSeconds && i < safety) {
      tryPush(libItems[i % libItems.length].id, libItems[i % libItems.length]);
      i++;
    }
  }
  // â”€â”€ playout (explicit ordered list) â”€â”€
  else if (!_tbHandled && ch.playout?.length) {
    let i = 0;
    const safety = ch.playout.length * 50;
    while (totalSeconds < targetSeconds && i < safety) {
      const block = ch.playout[i % ch.playout.length];
      if (block.streamId) { i++; continue; }
      let item = deps.getMediaById(block.mediaId);
      if (!item && block.title) {
        const _t = String(block.title);
        const _sem = _t.match(/[Ss](\d+)[Ee](\d+)/);
        const showName = _t.toLowerCase().replace(/\s*s\d+e\d+.*$/i, '').trim();
        if (showName) {
          // First try matching by show + specific season/episode
          if (_sem) {
            const _s = parseInt(_sem[1]), _e = parseInt(_sem[2]);
            item = deps.getMediaCombined().find(m => {
              if ((m.season || m.seasonNum) !== _s) return false;
              if ((m.episode || m.episodeNum) !== _e) return false;
              const mt = String(m.title || m.seriesTitle || m.showName || m.filename || '').toLowerCase();
              return mt.includes(showName);
            });
          }
          // Fallback to first show match (legacy)
          if (!item) {
            item = deps.getMediaCombined().find(m => {
              const mt = String(m.title || m.seriesTitle || m.filename || '').toLowerCase();
              return mt.includes(showName);
            });
          }
        }
      }
      if (item) tryPush(item.id, item, block.duration);
      i++;
    }
  }
  // â”€â”€ genreLoops (shuffle within genres) â”€â”€
  else if (!_tbHandled && (ch.genreLoops?.length || ch.genreLoop)) {
    const wantedGenres = (ch.genreLoops || [ch.genreLoop]).map(g => String(g && g.genre ? g.genre : g).toLowerCase());
    const matched = deps.getMediaCombined().filter(m => {
      const itemGenres = (m.genres || []).map(g => String(g).toLowerCase());
      return wantedGenres.some(g => itemGenres.includes(g));
    });
    if (!matched.length) {
      console.warn(`[PlayoutEngine] genreLoops matched nothing for "${ch.name}"`);
      return items;
    }
    const sorted = matched.slice().sort(() => Math.random() - 0.5);
    let i = 0;
    const safety = sorted.length * 50;
    while (totalSeconds < targetSeconds && i < safety) {
      tryPush(sorted[i % sorted.length].id, sorted[i % sorted.length]);
      i++;
    }
  }

  return items;
}

// The library looked up by id and by show/season/episode. Built once for a library list and shared by every channel.
const _norm = v => String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const _mediaIndexes = new WeakMap();
function mediaIndex(allMedia) {
  let index = _mediaIndexes.get(allMedia);
  if (index) return index;
  index = { byId: new Map(), byEpisode: new Map() };
  for (const m of allMedia || []) {
    if (m.id) index.byId.set(m.id, m);
    if (m.seriesTitle && m.season != null && m.episode != null) {
      const k = _norm(m.seriesTitle) + '|' + m.season + '|' + m.episode;
      if (!index.byEpisode.has(k)) index.byEpisode.set(k, m);
    }
  }
  if (allMedia) _mediaIndexes.set(allMedia, index);
  return index;
}

function regeneratePlaylist(ch) {
  if (ch.liveStreamId) return;
  let items;
  let fromSchedule = false;  // [LOCKSTEP] track if items came from persistent schedule
  if (ch.scheduledPrograms && Array.isArray(ch.scheduledPrograms) && ch.scheduledPrograms.length) {
    const now = Date.now();
    const future = ch.scheduledPrograms.filter(p => p.end > now);
    items = [];
    // [PATCHED] Dual-key lookup:
    //   Primary: mediaId (UUID) â€” exact file
    //   Secondary: (seriesTitle, season, episode) â€” logical episode, survives re-imports
    const { byId: mediaById, byEpisode: mediaBySeriesEp } = mediaIndex(deps.getMediaCombined ? deps.getMediaCombined() : []);
    let primaryHits = 0, secondaryHits = 0, fallbackHits = 0, missed = 0;
    for (const p of future) {
      if (p.offAir) {
        items.push({ id: null, _offAir: true, filePath: '', title: p.title, duration: p.duration, _scheduledStart: p.start, _scheduledEnd: p.end });
        continue;
      }
      let m = null;
      if (p.mediaId && mediaById.has(p.mediaId)) { m = mediaById.get(p.mediaId); primaryHits++; }
      if (!m && p.seriesTitle && p.season != null && p.episode != null) {
        const k = _norm(p.seriesTitle) + '|' + p.season + '|' + p.episode;
        if (mediaBySeriesEp.has(k)) { m = mediaBySeriesEp.get(k); secondaryHits++; }
      }
      const fp = (m && (m.path || m.filePath)) || p.filePath;
      if (!m && fp) fallbackHits++;
      if (!fp) { missed++; continue; }
      items.push({
        id: p.mediaId,
        filePath: fp,
        _filePath: fp,
        duration: p.duration || 1800,
        seriesTitle: p.seriesTitle,
        season: p.season,
        episode: p.episode,
        title: p.title,
        episodeTitle: p.episodeTitle,
        summary: p.desc,
        thumb: p.icon,
        _scheduledStart: p.start,
        _scheduledEnd: p.end,
      });
    }
    if (items.length) {
      fromSchedule = true;  // [LOCKSTEP] items came from scheduledPrograms â€” DO NOT reorder
      console.log('[PlayoutEngine] ' + ch.name + ': loaded ' + items.length + ' items (primary=' + primaryHits + ', secondary=' + secondaryHits + ', fallback=' + fallbackHits + ', missed=' + missed + ') [LOCKSTEP]');
    } else {
      items = buildPlaylistItems(ch);
    }
  } else {
    items = buildPlaylistItems(ch);
  }
  // [PATCHED] Daily shuffle - rotates show times day-to-day to prevent same-time repetition
  // [LOCKSTEP] Skip when items came from scheduledPrograms â€” EPG would drift
  if (!fromSchedule && ch.dailyShuffle) items = _dailyShuffleItems(items, ch.id);
  if (!items.length) { console.warn('[PlayoutEngine] No items'); return null; }
  // [PATCHED no-backback] Defensive: kill any back-to-back same-show pairs across the entire playlist.
  // Works by file path â€” independent of metadata bugs / dedup logic upstream.
  // [LOCKSTEP] Skip when items came from scheduledPrograms â€” schedule generator already deduped
  if (!fromSchedule) (function killBackToBack() {
    const _showOf = (it) => {
      if (!it || !it.filePath) return null;
      const m = String(it.filePath).match(/\/tv_shows\/([^/]+)/i);
      return m ? m[1].toLowerCase() : null;
    };
    let swaps = 0, passes = 0;
    while (passes < 3) {  // up to 3 passes for stubborn pairs
      let madeSwap = false;
      for (let i = 1; i < items.length; i++) {
        const a = _showOf(items[i-1]);
        const b = _showOf(items[i]);
        if (!a || !b || a !== b) continue;
        // find a swap partner further in the list that doesn't create a new conflict
        let swapIdx = -1;
        for (let j = i + 1; j < items.length; j++) {
          const sj = _showOf(items[j]);
          if (!sj || sj === a) continue;
          const prevJ = _showOf(items[j-1]);
          const nextJ = j+1 < items.length ? _showOf(items[j+1]) : null;
          // moving items[j] into position i: check it doesn't equal items[i-1] (a) â€” already does
          // also check that items[i+1] won't equal sj
          const nextI = i+1 < items.length ? _showOf(items[i+1]) : null;
          if (nextI === sj) continue;
          // and check that the gap left at j won't create back-to-back (prevJ vs nextJ)
          if (prevJ && nextJ && prevJ === nextJ) continue;
          // and that items[i] (currently same as a) moved to j doesn't equal prevJ or nextJ
          if (a === prevJ || a === nextJ) continue;
          swapIdx = j; break;
        }
        // backward swap if forward failed
        if (swapIdx < 0) {
          for (let j = i - 2; j >= 0; j--) {
            const sj = _showOf(items[j]);
            if (!sj || sj === a) continue;
            const prevJ = j > 0 ? _showOf(items[j-1]) : null;
            const nextJ = _showOf(items[j+1]);
            if (prevJ === sj) continue;
            if (a === prevJ || a === nextJ) continue;
            swapIdx = j; break;
          }
        }
        if (swapIdx >= 0) {
          const tmp = items[i]; items[i] = items[swapIdx]; items[swapIdx] = tmp;
          swaps++; madeSwap = true;
        }
      }
      // wrap-around: last vs first
      if (items.length >= 3) {
        const last = _showOf(items[items.length-1]);
        const first = _showOf(items[0]);
        if (last && first && last === first) {
          for (let j = items.length - 2; j > 0; j--) {
            const sj = _showOf(items[j]);
            if (!sj || sj === last) continue;
            const tmp = items[items.length-1]; items[items.length-1] = items[j]; items[j] = tmp;
            swaps++; madeSwap = true;
            break;
          }
        }
      }
      if (!madeSwap) break;
      passes++;
    }
    if (swaps > 0) console.log('[PlayoutEngine] ' + ch.name + ': back-to-back killed (' + swaps + ' swaps, ' + (passes+1) + ' passes)');
  })();
  // [RESUME-FIX] First try absolute wall-clock lookup against items' scheduledStart/End windows.
  // This survives orion restarts because scheduledPrograms persists in channels.json with the
  // original start times â€” we just need to find which item's window contains "now".
  let idx = 0, ip = 0;
  const _now = Date.now();
  let _foundByTime = false;
  if (items[0] && items[0]._scheduledStart && items[0]._scheduledEnd) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it._scheduledStart && it._scheduledEnd && _now >= it._scheduledStart && _now < it._scheduledEnd) {
        idx = i;
        ip = Math.max(0, Math.floor((_now - it._scheduledStart) / 1000));
        _foundByTime = true;
        console.log('[PlayoutEngine] ' + ch.name + ': [RESUME] idx=' + idx + ' ip=' + ip + 's into "' + (it.title || '?').slice(0,40) + '"');
        break;
      }
    }
  }
  // Fallback: legacy loop-based math (when items lack scheduledStart, or schedule has aged out)
  if (!_foundByTime) {
    const anchor = (items[0] && items[0]._scheduledStart) ? items[0]._scheduledStart : (ch.playoutStart ? new Date(ch.playoutStart).getTime() : new Date(new Date().toISOString().slice(0,10)+'T00:00:00Z').getTime());
    const total = items.reduce(function(a,b){return a+b.duration;}, 0);
    const elapsed = Math.floor((Date.now()-anchor)/1000);
    const inLoop = ((elapsed%total)+total)%total;
    let cur=0;
    for (let i=0;i<items.length;i++) { if(cur+items[i].duration>inLoop){idx=i;ip=inLoop-cur;break;} cur+=items[i].duration; }
    console.log('[PlayoutEngine] ' + ch.name + ': [RESUME-FALLBACK] idx=' + idx + ' ip=' + ip + 's (loop math)');
  }
  // libraryLoop: metadata duration unreliable, skip wallclock seek and start at top
  // [PATCHED] wallclock seek RE-ENABLED â€” keep idx/ip from calculation above
  // [PATCHED] Probe first file: clamp ip if it exceeds actual duration OR if source is HEVC (NVDEC seek artifacts)
  try {
    const _probe = _sc.probeSync('codecdur', items[idx].filePath, _PROBE_CODECDUR_CMD(items[idx].filePath), 3000)
      .trim().split('\n');
    const _codec = (_probe[0] || '').trim();
    const _realDur = parseFloat((_probe[1] || '0').trim());
    if (_realDur > 0 && ip > _realDur - 30) {
      console.log('[PlayoutEngine] ' + ch.name + ': ip=' + ip + 's exceeds actual ' + _realDur + 's â€” using 0');
      ip = 0;
    }
    // [RESUME-FIX3] HEVC inpoint-zeroing removed entirely.
    // Trade-off: HEVC seek may show 1-2s of visual artifacts; in return channels actually resume.
  } catch (e) {}
  const ord=[Object.assign({},items[idx],{inpoint:ip})].concat(items.slice(idx+1)).concat(items.slice(0,idx));
  // Warm the probe cache for the next few files in the background so the
  // synchronous probe at the next episode change is a cache hit.
  try {
    for (const _wi of ord.slice(0, 6)) {
      if (!_wi || !_wi.filePath) continue;
      _sc.warmProbe('streams', _wi.filePath, _PROBE_STREAMS_CMD(_wi.filePath), 15000);
      _sc.warmProbe('codecdur', _wi.filePath, _PROBE_CODECDUR_CMD(_wi.filePath), 15000);
    }
  } catch (_) {}

  ord[0]._effectiveDuration=Math.max(1,ord[0].duration-(ord[0].inpoint||0));
  for (let i=1;i<ord.length;i++) ord[i]._effectiveDuration=ord[i].duration;
  const durationMs=ord.reduce(function(a,b){return a+(b._effectiveDuration||b.duration)*1000;},0);
  playlists.set(ch.id, {items:ord, generatedAt:Date.now(), durationMs});
  console.log('[PlayoutEngine] '+ch.name+' wall-clock anchored');
  return items;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// STREAM MANAGEMENT
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function startChannelStream(ch) {
  if (ch.liveStreamId) return null; // live IPTV handled by streamforge.js

  // Aliveness check: if existing stream is still running, reuse it
  const existing = streams.get(ch.id);
  // Per-episode streams are briefly between ffmpegs at each episode change,
  // so ask the stream itself rather than probing a pid.
  if (existing && existing.perEpisode) {
    if (!existing.stopped) return existing;
    streams.delete(ch.id);
  } else if (existing && existing.proc && existing.proc.pid) {
    try {
      process.kill(existing.proc.pid, 0); // signal 0 = liveness probe
      return existing;
    } catch { streams.delete(ch.id); }
  }

  // Orphan cleanup: kill any zombie ffmpegs still writing to this channel's hls dir
  // [RESTART-SURVIVE] an ffmpeg left by the previous Orion process is adopted below if it is
  // exactly what we would launch now; otherwise it is killed there. Do not pkill it here.
  let _orph = null;
  try { _orph = _RS.takeOrphan(ch.id); } catch (_) {}
  if (!_orph) {
    try {
      if (!isWindows) execSync(`pkill -9 -f "${HLS_BASE}/${ch.id}/" 2>/dev/null || true`, { timeout: 1000 });
    } catch {}
  }

  // Ensure we have a playlist
  if (!playlists.has(ch.id)) regeneratePlaylist(ch);
  const playlist = playlists.get(ch.id);
  if (!playlist || !playlist.items.length) {
    if (_orph) { _RS.kill(_orph); _orph = null; }
    console.warn(`[PlayoutEngine] Cannot start "${ch.name}" â€” no playable items`);
    return null;
  }

  // [PRESEG-DIRECT] zero-ffmpeg serve when channel is opted-in and fully pre-segmented
  if (ch.presegDirect) {
    if (_orph) { _RS.kill(_orph); _orph = null; }
    try {
      const _pd = require('./preseg-direct');
      const _vs = _pd.startVirtual({
        ch, playlist,
        hlsDir: path.join(HLS_BASE, ch.id),
        regenerate: () => { try { regeneratePlaylist(ch); } catch {} return playlists.get(ch.id); },
      });
      if (_vs) {
        streams.set(ch.id, _vs);
        console.log(`[PlayoutEngine] Starting "${ch.name}" [PRESEG-DIRECT zero-ffmpeg] â€” ${playlist.items.length} items queued`);
        return _vs;
      }
      console.warn(`[PlayoutEngine] "${ch.name}" presegDirect set but not fully pre-segmented â€” using ffmpeg`);
    } catch (e) {
      console.error(`[PlayoutEngine] preseg-direct error for "${ch.name}": ${e.message} â€” using ffmpeg`);
    }
  }

  // Prepare HLS directory
  const hlsDir = path.join(HLS_BASE, ch.id);
  try { fs.mkdirSync(hlsDir, { recursive: true }); } catch {}
  // Keep the HLS media sequence monotonic across a fresh start: a player that sees the sequence
  // drop back to 0 treats the playlist as reset/stuck (ExoPlayer on the Shield does).
  let _resumeSeq = 0;
  try {
    const _old = fs.readFileSync(path.join(hlsDir, 'index.m3u8'), 'utf8');
    const _m = _old.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/);
    const _n = (_old.match(/#EXTINF/g) || []).length;
    if (_m) _resumeSeq = Number(_m[1]) + _n + 1;
  } catch {}
  const _wipeHlsDir = () => {
    try {
      fs.readdirSync(hlsDir)
        .filter(f => ['ts', 'm3u8', 'm4s'].includes(f.split('.').pop()))
        .forEach(f => { try { fs.unlinkSync(path.join(hlsDir, f)); } catch {} });
    } catch {}
  };
  if (!_orph) _wipeHlsDir();   // an adoptable ffmpeg is still writing here; wiped below if adoption fails

  // [PER-EPISODE] One ffmpeg per playlist item, each appending to the same
  // HLS playlist. The old single `-f concat` ffmpeg needed every file to
  // share codec, resolution, frame rate and audio layout. Most channels mix
  // HEVC/H.264, 8/10-bit and 24/25/30 fps, so the decoder broke on the first
  // mismatched episode ("Invalid NAL unit size") and -re then stalled waiting
  // for a timestamp hours ahead. Stream-copy broke even on uniform lists
  // (Doc Martin's video stopped advancing after ~4h). Every episode is now
  // transcoded to one fixed output format, so nothing changes shape between
  // episodes, and a bad file only costs that one episode.
  const _gpuId = _gpuForChannel(ch.id);
  const stream = {
    channelId: ch.id, startedAt: Date.now(), restarts: 0, gpuId: _gpuId,
    perEpisode: true, stopped: false, child: null, lastPid: null,
    playlist, idx: 0, item: null, itemStartedAt: 0, itemSeek: 0, itemDuration: 0,
    tsOffset: 0, failStreak: 0, unplayable: new Set(), hlsDir, watchdog: null,
  };

  // Stable stand-in for the ffmpeg process. streamforge.js keeps stream.proc
  // and treats its 'exit' as "channel stopped", so it has to outlive each
  // episode's ffmpeg and only exit when the channel itself is stopped.
  const facade = new EventEmitter();
  Object.defineProperty(facade, 'pid', { get: () => stream.child ? stream.child.pid : stream.lastPid });
  facade.killed = false;
  facade.exitCode = null;
  facade.signalCode = null;
  facade.kill = () => { stopStream(); return true; };
  stream.proc = facade;

  function stopStream() {
    if (stream.stopped) return;
    stream.stopped = true;
    clearInterval(stream.watchdog);
    const child = stream.child;
    if (child) {
      try { child.kill('SIGTERM'); } catch {}
      setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 3000);
    }
    if (streams.get(ch.id) === stream) streams.delete(ch.id);
    // [PATCHED] Release GPU slot
    if (typeof stream.gpuId === 'number' && _playoutGpuLoad[stream.gpuId] > 0) _playoutGpuLoad[stream.gpuId]--;
    console.log(`[PlayoutEngine] "${ch.name}" stopped uptime=${Math.round((Date.now() - stream.startedAt) / 1000)}s`);
    facade.killed = true;
    facade.exitCode = 0;
    facade.emit('exit', 0, null);
  }
  stream.stop = stopStream;

  function probe(filePath) {
    const out = _sc.probeSync('streams', filePath, _PROBE_STREAMS_CMD(filePath), 10000);
    const j = JSON.parse(out);
    const all = j.streams || [];
    const v = all.find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
    // English only. Multi-language files often list a dub first (e.g. French
    // before English), so pick the English track rather than the first one.
    const auds = all.filter(s => s.codec_type === 'audio');
    const lang = s => String((s.tags && s.tags.language) || '').toLowerCase();
    const isEng = s => ['eng', 'en', 'english'].includes(lang(s));
    const a = auds.find(isEng) || auds[0];
    // Every track tagged with a real non-English language: nothing to play.
    // Untagged/undetermined tracks are given the benefit of the doubt.
    const foreignOnly = auds.length > 0 && auds.every(s => lang(s) && !isEng(s) && !['und', 'unk', 'mis', 'zxx'].includes(lang(s)));
    return {
      v, a, foreignOnly, langs: auds.map(lang).join(','),
      duration: parseFloat((j.format && j.format.duration) || '0') || 0,
    };
  }

  const outputSize = () => (ch.output720 === true ? { W: 1280, H: 720 } : { W: deps.outputWidth, H: deps.outputHeight });   // [720-PILOT] per-channel output size

  // What a lineup channel draws over this program (its logo, what is next, an old TV), or null.
  function lookFor(item, seconds, seek) {
    const { extras } = ch.lineup || {}, next = stream.playlist.items[stream.idx + 1];
    return lookOf(extras, { isBreak: item._isBreak, show: `${item.id || item.title}|${item._scheduledStart}`, next: next && !next._offAir ? next.seriesTitle || next.title : '', startsAt: next?._scheduledStart, seconds, seek }, {
      ...outputSize(),
      write: words => { const file = path.join(deps.picturesDir, `words-${ch.id}.ass`); fs.mkdirSync(deps.picturesDir, { recursive: true }); fs.writeFileSync(file, words); return file; },
    });
  }

  function buildArgs(filePath, info, seek, look = null) {
    const { W, H } = outputSize();
    const v = info.v;
    // Decode on the CPU, encode on NVENC. NVDEC segfaults on HEVC in this
    // ffmpeg build (both with and without -hwaccel_output_format cuda) and
    // cannot do H.264 High 10, and the 48-core host has plenty of headroom.
    // Give 4K sources more decoder threads so they keep up in real time.
    const threads = (v.height || 0) > 1100 ? '8' : '4';
    const interlaced = ['tt', 'bb', 'tb', 'bt'].includes(v.field_order);
    const vf = [
      interlaced ? 'bwdif=mode=send_frame:deint=interlaced' : null,
      `scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
      `pad=${W}:${H}:-1:-1`,
      'setsar=1', 'fps=30000/1001', 'format=yuv420p',
    ].filter(Boolean).join(',');
    return [
      '-hide_banner', '-loglevel', 'warning',
      '-threads', threads,  // [PATCHED cpufix] cap per-process threads
      '-fflags', '+genpts+igndts+discardcorrupt',
      '-err_detect', 'ignore_err',
      '-re',
      ...(seek > 0 ? ['-ss', String(seek)] : []),
      '-i', filePath,
      // Files with no audio get silence, so every episode has the same streams.
      ...(info.a ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
      ...(look ? look.inputs : []),
      '-map', look ? '[drawn]' : '0:' + v.index,
      '-map', info.a ? '0:' + info.a.index : '1:a:0',
      ...(info.a ? [] : ['-shortest']),
      ...(look ? ['-filter_complex', `[0:${v.index}]${vf}[plain];${look.graph('[plain]', info.a ? 1 : 2, '[drawn]')}`] : ['-vf', vf]),
      '-af', 'aresample=async=1:first_pts=0',
      '-c:v', 'h264_nvenc', '-gpu', String(stream.gpuId),
      '-preset', 'p1', '-profile:v', 'high', '-rc:v', 'vbr', '-cq:v', '23',
      '-b:v', '4M', '-maxrate:v', '8M', '-bufsize:v', '8M',
      '-g', '30', '-keyint_min', '30', '-sc_threshold', '0', '-forced-idr', '1',
      '-force_key_frames', 'expr:gte(t,n_forced*1)',
      '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000',
      // Keep timestamps rising across episodes instead of restarting at 0.
      '-output_ts_offset', stream.tsOffset.toFixed(3),
      '-f', 'hls',
      '-hls_time', '1',
      '-hls_list_size', '60',
      ...(!stream._appendedOnce && _resumeSeq > 0 ? ['-start_number', String(_resumeSeq)] : []),
      '-hls_flags', 'delete_segments+append_list+independent_segments+omit_endlist+program_date_time' + ((stream._appendedOnce || _resumeSeq > 0) ? '+discont_start' : ''),
      '-hls_segment_type', 'mpegts',
      '-hls_allow_cache', '0',
      '-flush_packets', '1',
      '-hls_segment_filename', path.join(hlsDir, 'seg%05d.ts'),
      path.join(hlsDir, 'index.m3u8'),
    ];
  }

  // A rendition built by preseg-service in this engine's output format
  // (854x480 29.97 H.264, 1 s keyframes, English AAC stereo) is copied into
  // the channel as-is: no decode, no NVENC session, almost no CPU. Anything
  // else (no rendition, older format, a copy that fails) is transcoded live.
  function presegRendition(item) {
    if (item._noPreseg) return null;
    try {
      let rec;
      if (ch.output720 === true) {
        // [720-PILOT] separate store; never mix 480p renditions into a 720p channel
        rec = _get720Db()[item.filePath];
        if (!rec || rec.fmt !== 'channel-720p-v1' || !rec.hlsDir) return null;
      } else {
        rec = require('./preseg-direct').getDb().get(item.filePath);
        if (!rec || rec.fmt !== 'channel-480p-v1' || !rec.hlsDir) return null;
      }
      const manifest = path.join(rec.hlsDir, 'index.m3u8');
      const text = _sc.readManifest(manifest);
      if (!text.includes('#EXT-X-ENDLIST')) return null;
      let duration = 0;
      for (const m of text.matchAll(/#EXTINF:([0-9.]+)/g)) duration += parseFloat(m[1]);
      return duration > 0 ? { manifest, duration } : null;
    } catch { return null; }
  }

  function buildCopyArgs(manifest, seek) {
    return [
      '-hide_banner', '-loglevel', 'warning',
      '-re',
      ...(seek > 0 ? ['-ss', String(seek)] : []),
      '-i', manifest,
      '-map', '0:v:0', '-map', '0:a:0',
      '-c', 'copy',
      '-output_ts_offset', stream.tsOffset.toFixed(3),
      '-f', 'hls',
      '-hls_time', '1',
      '-hls_list_size', '60',
      ...(!stream._appendedOnce && _resumeSeq > 0 ? ['-start_number', String(_resumeSeq)] : []),
      '-hls_flags', 'delete_segments+append_list+independent_segments+omit_endlist+program_date_time' + ((stream._appendedOnce || _resumeSeq > 0) ? '+discont_start' : ''),
      '-hls_segment_type', 'mpegts',
      '-hls_allow_cache', '0',
      '-flush_packets', '1',
      '-hls_segment_filename', path.join(hlsDir, 'seg%05d.ts'),
      path.join(hlsDir, 'index.m3u8'),
    ];
  }

  function attachStderr(child) {
    let buf = '';
    child.stderr.on('data', d => {
      const line = d.toString();
      buf += line;
      if (buf.length > 10000) buf = buf.slice(-5000);
      child._tail = buf;
      for (const part of line.split('\n')) {
        // A corrupt source can produce hundreds of decode errors a second.
        // Logging each one blocked the event loop badly enough that static
        // files took 38s to serve while the CPU sat idle. Cap it: 20 lines
        // per channel per minute, then a single summary until it settles.
        // _logBudgetAt, not _logBudget: a spent budget of 0 is falsy and was
        // refilling the budget on every line, so nothing was ever suppressed.
        if (stream._logBudgetAt === undefined || Date.now() > stream._logBudgetAt + 60000) {
          if (stream._logSuppressed) {
            console.warn('[PlayoutEngine/' + ch.name + '] suppressed ' +
              stream._logSuppressed + ' further error lines');
          }
          stream._logBudget = 20;
          stream._logBudgetAt = Date.now();
          stream._logSuppressed = 0;
        }

        if (part.match(/error|invalid|no such|failed|cannot/i)) {
          if (stream._logBudget <= 0) { stream._logSuppressed++; continue; }
          stream._logBudget--;
          console.error(`[PlayoutEngine/${ch.name}] ${part.trim().slice(0, 250)}`);
        }
      }
    });
  }

  // A lineup channel keeps to the clock: shows whose time is over are left out, one that started a while ago is
  // joined where it would be by now, and until the next one starts there is the off-air picture.
  const NEARLY = 5, BEHIND = 90, LAST = 30;          // seconds; nobody joins a show for its last ones
  function keepToTheClock() {
    const { items } = stream.playlist, now = Date.now();
    const nothingOn = (until, coming) => { stream.idx--; return { _offAir: true, filePath: '', title: 'Off air', _scheduledEnd: until, _coming: coming }; };
    while (stream.idx < items.length - 1 && items[stream.idx]._scheduledEnd <= now + NEARLY * 1000) stream.idx++;
    const item = items[stream.idx];
    if (!item || !item._scheduledStart) return item;
    if (item._offAir) return { ...item, _coming: items[stream.idx + 1] };
    if (item._scheduledStart - now > NEARLY * 1000) return nothingOn(item._scheduledStart, item);
    if (now > item._scheduledStart + (item.duration - LAST) * 1000) return nothingOn(item._scheduledEnd, items[stream.idx + 1]);     // it is over, its slot is not
    const late = (now - item._scheduledStart) / 1000;
    if (!item._noPreseg) item.inpoint = late > BEHIND ? Math.floor(late) : 0;
    return item;
  }

  // What a lineup channel plays when an episode cannot be played: one of the same show that comes later.
  function standIn() {
    const { items } = stream.playlist, item = items[stream.idx];
    if (!item || item._offAir || !(item._scheduledEnd > Date.now() + NEARLY * 1000)) return false;
    stream.unplayable.add(item.filePath);
    const other = items.find((it, at) => at > stream.idx && !it._offAir && it.seriesTitle === item.seriesTitle
      && !stream.unplayable.has(it.filePath) && fs.existsSync(it.filePath));
    if (!other) return false;
    items[stream.idx] = { ...other, _scheduledStart: item._scheduledStart, _scheduledEnd: item._scheduledEnd };
    return true;
  }

  // Commercials, announcements or a picture until the next program.
  function fillTime(item) {
    const coming = item._coming && !item._coming._offAir ? item._coming : null;
    deps.breaks.next(ch, { until: item._scheduledEnd, coming, ...outputSize() }).then(({ film, clip, seconds, title }) => {
      if (stream.stopped) return;
      if (film) return playFile({ filePath: film, title, duration: seconds, _isBreak: true, _noPreseg: true });
      const args = buildCopyArgs(clip, 0);
      args.splice(args.indexOf('-i'), 0, '-stream_loop', '-1');
      args.splice(args.indexOf('-map'), 0, '-t', seconds.toFixed(2));
      launch(args, { ...item, title }, { fromPreseg: false, seek: 0, duration: seconds, transcodes: false });
      console.log(`[PlayoutEngine] "${ch.name}" ${path.basename(clip).replace(/-\w+\.mp4$/, '')} for ${Math.round(seconds)} s`);
    }).catch(e => {
      console.error(`[PlayoutEngine] "${ch.name}" picture between shows failed: ${e.message}`);
      setTimeout(playCurrent, 30000);
    });
  }

  function advance(failed, isBreak = false) {
    if (stream.stopped) return;
    stream.failStreak = failed ? stream.failStreak + 1 : 0;
    if (!(failed && ch.lineup && !isBreak && standIn())) stream.idx++;
    if (stream.idx >= stream.playlist.items.length) {
      // End of the cached playlist â€” rebuild it from the current schedule.
      const fresh = (deps.getChannels() || []).find(c => c.id === ch.id);
      if (!fresh || fresh.active === false) return stopStream();
      try { regeneratePlaylist(fresh); } catch (e) { console.error(`[PlayoutEngine] "${ch.name}" playlist rebuild failed: ${e.message}`); }
      const next = playlists.get(ch.id);
      if (!next || !next.items.length) { console.warn(`[PlayoutEngine] "${ch.name}" has no playable items â€” stopping`); return stopStream(); }
      stream.playlist = next;
      stream.idx = 0;
    }
    // Several failures in a row (missing mount, bad batch of files): back off
    // instead of spinning through the whole playlist.
    const delay = stream.failStreak >= 5 ? 30000 : (failed ? 1000 : 0);
    if (stream.failStreak === 5) console.warn(`[PlayoutEngine] "${ch.name}" ${stream.failStreak} episodes failed in a row â€” retrying every 30s`);
    setTimeout(playCurrent, delay);
  }

  function playCurrent() {
    if (stream.stopped) return;
    const item = ch.lineup ? keepToTheClock() : stream.playlist.items[stream.idx];
    if (item && item._offAir) return fillTime(item);
    playFile(item);
  }

  function playFile(item) {
    let info = null;
    try {
      if (!item || !item.filePath || !fs.existsSync(item.filePath)) throw new Error('file missing');
      info = probe(item.filePath);
      if (!info.v) throw new Error('no video stream');
      if (info.foreignOnly) throw new Error('no English audio (' + info.langs + ')');
    } catch (e) {
      console.error(`[PlayoutEngine] "${ch.name}" skipping "${(item && item.filePath) || '?'}": ${e.message}`);
      return advance(true, item?._isBreak);
    }
    // Probe the next few episodes in the background so the synchronous probe
    // at the next episode change is a cache hit instead of a 200-500 ms stall.
    try {
      for (let k = 1; k <= 3; k++) {
        const nx = stream.playlist.items[stream.idx + k];
        if (nx && nx.filePath) _sc.warmProbe('streams', nx.filePath, _PROBE_STREAMS_CMD(nx.filePath), 15000);
      }
    } catch (_) {}
    let seek = item.inpoint || 0;
    const look = ch.lineup ? lookFor(item, info.duration, seek) : null, pre = look ? null : presegRendition(item);
    const duration = pre ? pre.duration : info.duration;
    if (duration > 0 && seek > duration - 30) seek = 0;

    const args = pre ? buildCopyArgs(pre.manifest, seek) : buildArgs(item.filePath, info, seek, look);
    launch(args, item, { fromPreseg: !!pre, seek, duration: duration || item.duration, transcodes: !pre });
    console.log(`[PlayoutEngine] "${ch.name}" [${stream.idx + 1}/${stream.playlist.items.length}] ${path.basename(item.filePath)}` +
      `${seek ? ' @' + seek + 's' : ''} ${pre ? '[preseg copy]' : '[' + info.v.codec_name + '/' + info.v.pix_fmt + ']'}`);
  }

  function launch(args, item, { fromPreseg, seek, duration, transcodes }) {
    stream._appendedOnce = true; // [PHASE2] next episode appends a DISCONTINUITY at the seam
    const child = spawn(deps.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    stream.child = child;
    stream.lastPid = child.pid;
    stream.item = item;
    stream.itemFromPreseg = fromPreseg;
    stream.itemStartedAt = Date.now();
    stream.itemSeek = seek;
    stream.itemDuration = duration;
    // [PHASE0-OBSERVE] a live transcode (not a preseg stream-copy) uses NVENC
    stream._encToken = (transcodes && deps.playbackCoordinator)
      ? deps.playbackCoordinator.noteEncoderStart('playout:' + ch.name) : null;
    attachStderr(child);
    wireChild(child, item);
  }

  // Exit/error handling for the current episode's ffmpeg. Shared by a child we spawned and
  // one adopted from the previous Orion process ([RESTART-SURVIVE]).
  function wireChild(child, item) {
    child.on('error', e => console.error(`[PlayoutEngine] "${ch.name}" ffmpeg spawn error: ${e.message}`));
    child.on('exit', (code, signal) => {
      if (stream.child !== child) return;
      stream.child = null;
      if (stream._encToken && deps.playbackCoordinator) { deps.playbackCoordinator.noteEncoderEnd(stream._encToken); stream._encToken = null; } // [PHASE0-OBSERVE]
      if (stream.stopped) return;
      const ran = (Date.now() - stream.itemStartedAt) / 1000;
      const expected = Math.max(0, stream.itemDuration - stream.itemSeek);
      // A clean exit wrote the whole remaining file; otherwise use how long it
      // ran (with -re that tracks what it wrote, and it never moves backwards).
      stream.tsOffset += (code === 0 ? expected : ran);
      const failed = code !== 0 || ran < 3;
      if (failed) {
        const tail = (child._tail || '').trim().split('\n').slice(-3).join(' | ').slice(0, 400);
        console.error(`[PlayoutEngine] "${ch.name}" episode failed code=${code} signal=${signal} after ${Math.round(ran)}s: ${path.basename(item.filePath)}${tail ? ' â€” ' + tail : ''}`);
      }
      if (failed && stream.itemFromPreseg) {
        // Bad rendition: play the rest of this episode from the source instead.
        item._noPreseg = true;
        item.inpoint = stream.itemSeek + ran;
        return setTimeout(playCurrent, 500);
      }
      advance(failed, item._isBreak);
    });
  }

  // Segment watchdog: StuckGuard in streamforge.js skips engine streams, so
  // a hung episode is caught here. Kill it and move on to the next one.
  stream.watchdog = setInterval(() => {
    const child = stream.child;
    if (!child || Date.now() - stream.itemStartedAt < 90000) return;
    let newest = 0;
    try {
      for (const f of fs.readdirSync(hlsDir)) {
        if (!f.endsWith('.ts')) continue;
        try { newest = Math.max(newest, fs.statSync(path.join(hlsDir, f)).mtimeMs); } catch {}
      }
    } catch {}
    if (Date.now() - newest > 60000) {
      console.warn(`[PlayoutEngine] "${ch.name}" no new segment for ${Math.round((Date.now() - newest) / 1000)}s â€” skipping ${path.basename((stream.item && stream.item.filePath) || '?')}`);
      try { child.kill('SIGKILL'); } catch {}
    }
  }, 30000);

  console.log(`[PlayoutEngine] Starting "${ch.name}" [per-episode, GPU ${_gpuId}] â€” ${playlist.items.length} items queued`);
  // [PATCHED] Reserve GPU slot for load balancer
  _playoutGpuLoad[_gpuId] = (_playoutGpuLoad[_gpuId] || 0) + 1;
  streams.set(ch.id, stream);

  // [RESTART-SURVIVE] Continue an ffmpeg that outlived the previous Orion process, but only if
  // it is exactly the process this engine would launch for one of its items. Otherwise it is
  // killed and the channel starts from scratch as before.
  let _adoptWhy = 'no playlist item uses its input';
  function tryAdopt(o) {
    const a = o.args;
    const input = _RS.argVal(a, '-i');
    if (!input) return false;
    const seek = parseFloat(_RS.argVal(a, '-ss') || '0') || 0;
    const tsOff = parseFloat(_RS.argVal(a, '-output_ts_offset') || '0');
    if (!isFinite(tsOff)) return false;
    const items = stream.playlist.items;
    const manifestOf = (it) => {
      try {
        const rec = ch.output720 === true ? _get720Db()[it.filePath] : require('./preseg-direct').getDb().get(it.filePath);
        return rec && rec.hlsDir ? path.join(rec.hlsDir, 'index.m3u8') : null;
      } catch { return null; }
    };
    // Prefer the item at the head of the (wall-clock anchored) playlist, then search the rest.
    const order = [];
    for (let i = 0; i < Math.min(5, items.length); i++) order.push(i);
    for (let i = 5; i < items.length; i++) order.push(i);
    // 1) the item in the current playlist that uses this input
    let hit = -1, isCopy = false;
    for (const i of order) {
      const it = items[i];
      if (!it || !it.filePath) continue;
      if (manifestOf(it) === input) { hit = i; isCopy = true; break; }
      if (it.filePath === input) { hit = i; isCopy = false; break; }
    }
    // 2) The schedule has moved on or the list was rebuilt without it: recover the source file
    //    from the input itself. The adopted episode finishes, then play continues from the head
    //    of the current playlist (idx -1 -> 0).
    let filePath = hit >= 0 ? items[hit].filePath : null;
    if (!filePath) {
      try {
        const db = ch.output720 === true ? _get720Db() : require('./preseg-direct').getDb();
        const ents = typeof db.entries === 'function' ? db.entries() : Object.entries(db);
        for (const [k, rec] of ents) {
          if (rec && rec.hlsDir && path.join(rec.hlsDir, 'index.m3u8') === input) { filePath = k; isCopy = true; break; }
        }
      } catch (_) {}
      if (!filePath && !/\.m3u8$/i.test(input) && fs.existsSync(input)) { filePath = input; isCopy = false; }
      if (!filePath) { _adoptWhy = 'input is not a known rendition or file'; return false; }
    }
    let pre = null, info = null, expectArgs, duration;
    if (isCopy) {
      let text;
      try { text = _sc.readManifest(input); } catch { _adoptWhy = 'manifest unreadable'; return false; }
      if (!text.includes('#EXT-X-ENDLIST')) { _adoptWhy = 'manifest incomplete'; return false; }
      duration = 0;
      for (const m of text.matchAll(/#EXTINF:([0-9.]+)/g)) duration += parseFloat(m[1]);
      pre = { manifest: input, duration };
      expectArgs = buildCopyArgs(input, 0);
    } else {
      try { info = probe(filePath); } catch { _adoptWhy = 'probe failed'; return false; }
      if (!info.v) { _adoptWhy = 'no video stream'; return false; }
      duration = info.duration;
      expectArgs = buildArgs(filePath, info, 0);
    }
    if (JSON.stringify(_RS.normArgs(expectArgs)) !== JSON.stringify(_RS.normArgs(a))) { _adoptWhy = 'arguments differ: ' + _RS.diffArgs(expectArgs, a); return false; }
    if (!(duration > 0)) { _adoptWhy = 'unknown duration'; return false; }
    const it = hit >= 0 ? items[hit] : { filePath, title: path.basename(filePath), duration, synthetic: true };
    stream.idx = hit;               // -1 when the item is not in the playlist: advance() moves to 0
    stream.item = it;
    stream.itemFromPreseg = !!pre;
    stream.itemStartedAt = o.startMs;
    stream.itemSeek = seek;
    stream.itemDuration = duration;
    stream.tsOffset = tsOff;
    stream._appendedOnce = true;
    const stub = _RS.stub(o, () => {
      const ran = (Date.now() - stream.itemStartedAt) / 1000;
      return ran >= Math.max(0, stream.itemDuration - stream.itemSeek) - 3 ? 0 : 1;
    });
    stream.child = stub;
    stream.lastPid = o.pid;
    wireChild(stub, it);
    console.log(`[PlayoutEngine] "${ch.name}" ADOPTED running ffmpeg pid=${o.pid} [${hit >= 0 ? (hit + 1) : 'off-list'}/${items.length}] ${path.basename(filePath)} @${seek}s ` +
      `${pre ? '[preseg copy]' : '[transcode]'} age=${Math.round((Date.now() - o.startMs) / 1000)}s`);
    return true;
  }
  let _adopted = false;
  if (_orph) {
    try { _adopted = tryAdopt(_orph); } catch (e) { console.error(`[PlayoutEngine] "${ch.name}" adopt failed: ${e.message}`); }
    if (!_adopted) {
      console.log(`[PlayoutEngine] "${ch.name}" running ffmpeg pid=${_orph.pid} not adoptable (${_adoptWhy}) - restarting channel`);
      _RS.kill(_orph);
      _wipeHlsDir();
    }
  }
  if (!_adopted) playCurrent();

  return stream;
}

function stopChannelStream(channelId) {
  const stream = streams.get(channelId);
  if (stream) {
    if (stream.stop) stream.stop();
    else try { stream.proc.kill('SIGTERM'); } catch {}
    streams.delete(channelId);
  }
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// QUERIES (fast â€” read from cache, NEVER computes)
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function getNowPlaying(channelId) {
  if (!deps) return null;
  const ch = (deps.getChannels() || []).find(c => c.id === channelId);
  if (!ch) return null;

  // Live IPTV
  if (ch.liveStreamId) {
    const s = deps.getSfStream(ch.liveStreamId);
    if (!s) return null;
    return {
      item: null,
      stream: s,
      block: { streamId: ch.liveStreamId },
      offsetSeconds: 0,
      startTime: Date.now(),
      endTime: Date.now() + 86400000,
      isLive: true,
      title: s.name,
    };
  }

  const stream = streams.get(channelId);
  const playlist = playlists.get(channelId);
  if (!stream || !playlist) return null;

  const mediaFor = item => deps.getMediaById(item.mediaId) || {
    id: item.mediaId,
    title: item.title,
    path: item.filePath,
    duration: item.duration,
    thumb: item.thumb,
    season: item.season,
    episode: item.episode,
    seriesTitle: item.seriesTitle,
    summary: item.summary,
  };

  // Per-episode streams know exactly which episode is on and where it began.
  if (stream.perEpisode) {
    if (!stream.item) return null;
    const startTime = stream.itemStartedAt - stream.itemSeek * 1000;
    return {
      item: mediaFor(stream.item),
      offsetSeconds: Math.floor((Date.now() - startTime) / 1000),
      startTime,
      endTime: startTime + stream.itemDuration * 1000,
      isLive: false,
    };
  }

  // Compute current position by elapsed time since stream start
  const elapsedMs = Date.now() - stream.startedAt;
  let cursor = 0;
  for (const item of playlist.items) {
    const durMs = item.duration * 1000;
    if (cursor + durMs > elapsedMs) {
      const mediaItem = deps.getMediaById(item.mediaId) || {
        id: item.mediaId,
        title: item.title,
        path: item.filePath,
        duration: item.duration,
        thumb: item.thumb,
        season: item.season,
        episode: item.episode,
        seriesTitle: item.seriesTitle,
        summary: item.summary,
      };
      return {
        item: mediaItem,
        offsetSeconds: Math.floor((elapsedMs - cursor) / 1000),
        startTime: stream.startedAt + cursor,
        endTime: stream.startedAt + cursor + durMs,
        isLive: false,
      };
    }
    cursor += durMs;
  }
  // Past the end of the cached playlist; ffmpeg's exit handler will regenerate
  return null;
}

/** Whether a channel is playing its own list right now, so that getSchedule knows what is really on. */
function isOnAir(ch) {
  const stream = streams.get(ch.id);
  return Boolean(stream && stream.perEpisode && stream.item && !stream.stopped);
}

function getSchedule(ch, fromMs, toMs) {
  if (!deps) return [];
  if (ch.liveStreamId) {
    const s = deps.getSfStream(ch.liveStreamId);
    return [{ start: fromMs, end: toMs, title: s?.name || ch.name, isLive: true }];
  }
  if (ch.lineup) return (ch.scheduledPrograms || []).filter(({ start, end }) => end > fromMs && start < toMs);
  const playlist = playlists.get(ch.id);
  if (!playlist) return [];
  const stream = streams.get(ch.id);
  let anchor = stream ? stream.startedAt : Date.now();
  let items = playlist.items;
  // Per-episode streams: start from the episode actually on air, using its
  // real length, then the rest of the playlist it is working through.
  if (stream && stream.perEpisode && stream.item) {
    anchor = stream.itemStartedAt - stream.itemSeek * 1000;
    items = [Object.assign({}, stream.item, { duration: stream.itemDuration })]
      .concat(stream.playlist.items.slice(stream.idx + 1));
  }

  const programs = [];
  let cursor = anchor;
  for (const item of items) {
    const durMs = item.duration * 1000;
    const start = cursor;
    const end = cursor + durMs;
    if (end > fromMs && start < toMs) {
      const number = item.seriesTitle && item.season != null
        ? `${item.seriesTitle} S${String(item.season).padStart(2, '0')}E${String(item.episode || 0).padStart(2, '0')}` : '';
      const titleStr = !number || item._scheduledStart ? item.title : `${number}${item.title && item.title !== item.seriesTitle ? ` \u2014 ${item.title}` : ''}`;
      programs.push({
        start, end,
        title: titleStr,
        mediaId: item.id || null,
        filePath: item.filePath || '',
        duration: item.duration,
        episodeTitle: item.episodeTitle || '',
        desc: item.summary || '',
        icon: item.thumb || '',
        season: item.season,
        episode: item.episode,
        seriesTitle: item.seriesTitle,
      });
    }
    cursor = end;
    if (cursor >= toMs) break;
  }
  return programs;
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// EXPORTS
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

module.exports = {
  init,
  start,
  startChannelStream,
  stopChannelStream,
  regeneratePlaylist,
  buildPlaylistItems,
  getNowPlaying,
  getSchedule,
  isOnAir,
  // For diagnostics
  _state: { playlists, streams },
};
