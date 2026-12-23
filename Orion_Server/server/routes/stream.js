'use strict';
/**
 * Orion Stream Routes
 * /api/stream, /api/hls/*, /api/progress/*, /api/subtitles/*
 */

const express = require('express');
const path    = require('path');
const fs      = require('fs');
const https   = require('https');
const ffmpeg  = require('fluent-ffmpeg');
const { PassThrough } = require('stream');
const orionAuth = require('../auth');
const {
  resolveAccess,
  itemVisibleToUser,
  collectionVisibleToUser,
  customLibraryVisibleToUser,
  liveItemVisibleToUser,
} = require('../services/media-access');

const AUDIO_MIME = {
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac',
};
const COPY_VIDEO_CODECS = new Set(['h264', 'avc', 'avc1', 'x264', 'vp8', 'vp9', 'av1']);
const NATIVE_EXTS = ['.mp4', '.m4v', '.webm'];
const QUALITY_TIERS = {
  '4k':    { scale: null,       bitrate: '12000k', crf: 18 },
  '1080p': { scale: '1920:-2',  bitrate: '8000k',  crf: 20 },
  '720p':  { scale: '1280:-2',  bitrate: '4000k',  crf: 22 },
  '480p':  { scale: '854:-2',   bitrate: '2000k',  crf: 24 },
  '360p':  { scale: '640:-2',   bitrate: '1000k',  crf: 26 },
};

// Session management
const _activeSessions  = new Map();
const _pendingStreams   = new Map();
const _transcodeQueue  = [];
const _sessionGraveyard = new Map();
const MAX_CONCURRENT_TRANSCODES = 6; // P40 GPUs can handle many concurrent encodes
const GRAVEYARD_TTL = 15000; // free GPU resources faster

// Fast codec probe cache — avoids re-probing the same file
const _probeCache = new Map();
const _networkLogoCache = new Map();
const PROBE_CACHE_TTL = 60 * 60 * 1000; // 60 minutes — files don't change codec mid-session

function probeFileCodecs(filePath) {
  const cached = _probeCache.get(filePath);
  if (cached && Date.now() - cached.ts < PROBE_CACHE_TTL) return Promise.resolve(cached.result);
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve({ video: null, audio: null, channels: 0 }), 3000);
    ffmpeg.ffprobe(filePath, (err, meta) => {
      clearTimeout(timer);
      if (err) return resolve({ video: null, audio: null, channels: 0 });
      const v = meta.streams?.find(s => s.codec_type === 'video');
      const a = meta.streams?.find(s => s.codec_type === 'audio');
      const result = {
        video:    v?.codec_name?.toLowerCase() || null,
        audio:    a?.codec_name?.toLowerCase() || null,
        channels: a?.channels || 0,
        bits:     v?.bits_per_raw_sample ? parseInt(v.bits_per_raw_sample) : (v?.pix_fmt?.includes('10') ? 10 : 8),
      };
      _probeCache.set(filePath, { result, ts: Date.now() });
      resolve(result);
    });
  });
}

function pruneGraveyard() {
  const now = Date.now();
  for (const [id, s] of _sessionGraveyard) {
    if (now > s.expiresAt) { try { s.ffmpegCmd?.kill('SIGKILL'); } catch {} _sessionGraveyard.delete(id); }
  }
}

function processTranscodeQueue() {
  if (_transcodeQueue.length > 0 && _activeSessions.size < MAX_CONCURRENT_TRANSCODES) {
    const next = _transcodeQueue.shift();
    if (next?.resolve) next.resolve();
  }
}

// NAS pool tracking
const _poolReads = {};
const MAX_READS_PER_POOL = 8; // allow more concurrent NAS reads
function acquirePoolSlot(filePath) {
  const pool = filePath.includes('jbod1') ? 'jbod1' : filePath.includes('media') ? 'media' : 'default';
  _poolReads[pool] = (_poolReads[pool] || 0) + 1;
  return pool;
}
function releasePoolSlot(pool) { if (pool && _poolReads[pool] > 0) _poolReads[pool]--; }

module.exports = function streamRoutes({ db, io, saveDB, HLS, OrionDB, getConfig, getEncoder, playbackCoordinator }) {
  const router = express.Router();

  const HLS_QUALITIES = new Set(['4k', '1080p', '720p', '480p', '360p', 'source']);
  const standardTypes = ['movies', 'tvShows', 'music', 'musicVideos'];

  function customRecords() {
    const output = [];
    for (const library of db.customLibraries || []) {
      for (const item of library.items || []) {
        output.push({ item, type: 'custom', library });
      }
    }
    return output;
  }

  function mediaRecord(mediaId) {
    const wanted = String(mediaId || '');
    for (const type of standardTypes) {
      const item = (db[type] || []).find(entry => String(entry.id) === wanted);
      if (item) return { item, type, library: null };
    }
    return customRecords().find(record => String(record.item.id) === wanted) || null;
  }

  const videoItems = () => [
    ...(db.movies || []),
    ...(db.tvShows || []),
    ...(db.musicVideos || []),
    ...customRecords()
      .filter(record => !AUDIO_MIME[path.extname(record.item.filePath || '').toLowerCase()])
      .map(record => record.item),
  ];
  const findVideoItem = mediaId => mediaRecord(mediaId)?.item || null;

  function clientToken(req) {
    const header = String(req.headers.authorization || '');
    if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
    return String(req.query.token || '').trim();
  }

  function requireRokuUser(req, res) {
    const session = orionAuth.lookup(clientToken(req));
    if (!session) {
      res.status(401).json({ error: 'Sign in on Orion before using the Roku player.', code: 'ROKU_SIGN_IN_REQUIRED' });
      return null;
    }
    const user = (db.users || []).find(entry => entry.id === session.userId);
    if (!user) {
      res.status(401).json({ error: 'This Orion profile no longer exists.', code: 'ROKU_PROFILE_MISSING' });
      return null;
    }
    return { user, access: resolveAccess(db, user) };
  }

  function recordVisibleToUser(record, user, access) {
    if (!record) return false;
    if (record.type === 'custom') return customLibraryVisibleToUser(record.library, user, access, db);
    return itemVisibleToUser(db, record.item, record.type, user, access);
  }

  const _folderArtworkCache = new Map();

  function artworkFolders(item) {
    const filePath = String(item?.filePath || item?.path || item?.mediaPath || item?.file || '');
    if (!filePath) return [];
    const mediaDir = path.dirname(filePath);
    const folders = [mediaDir];
    if (/season|series|disc|^s\d+/i.test(path.basename(mediaDir))) folders.push(path.dirname(mediaDir));
    return [...new Set(folders)];
  }

  function findFolderArtworkV5(item) {
    const folders = artworkFolders(item);
    if (!folders.length) return '';
    const mediaPath = String(item?.filePath || item?.path || item?.mediaPath || item?.file || '');
    const cacheKey = mediaPath || folders.join('|');
    if (_folderArtworkCache.has(cacheKey)) return _folderArtworkCache.get(cacheKey);

    const mediaStem = path.basename(mediaPath, path.extname(mediaPath));
    for (const folder of folders) {
      try {
        const files = fs.readdirSync(folder);
        const byLowerName = new Map(files.map(name => [name.toLowerCase(), name]));
        const folderName = path.basename(folder);
        const wanted = [
          `${mediaStem}.jpg`, `${mediaStem}.jpeg`, `${mediaStem}.png`, `${mediaStem}.webp`,
          'poster.jpg', 'poster.jpeg', 'poster.png', 'poster.webp',
          'folder.jpg', 'folder.jpeg', 'folder.png', 'folder.webp',
          `${folderName}.jpg`, `${folderName}.jpeg`, `${folderName}.png`, `${folderName}.webp`,
          `${mediaStem}-poster.jpg`, `${folderName}-poster.jpg`,
          'cover.jpg', 'cover.jpeg', 'cover.png', 'cover.webp',
          'movie.jpg', 'movie.png', 'tvshow.jpg', 'tvshow.png',
          'fanart.jpg', 'fanart.jpeg', 'fanart.png', 'fanart.webp',
        ];
        for (const requested of wanted) {
          const actual = byLowerName.get(requested.toLowerCase());
          if (!actual) continue;
          const imagePath = path.join(folder, actual);
          if (fs.statSync(imagePath).isFile()) {
            _folderArtworkCache.set(cacheKey, imagePath);
            return imagePath;
          }
        }
      } catch {}
    }
    _folderArtworkCache.set(cacheKey, '');
    return '';
  }

  function suppliedLocalArtwork(item) {
    const supplied = item?.thumbnail || item?.poster || item?.backdrop || item?.logo || '';
    if (!supplied || /^https?:\/\//i.test(String(supplied)) || String(supplied).startsWith('/api/')) return '';
    const value = String(supplied);
    try {
      if (path.isAbsolute(value) && fs.statSync(value).isFile()) return value;
      for (const folder of artworkFolders(item)) {
        const candidate = path.join(folder, value);
        if (fs.statSync(candidate).isFile()) return candidate;
      }
    } catch {}
    return '';
  }

  function safeImage(item) {
    const localArtwork = findFolderArtworkV5(item) || suppliedLocalArtwork(item);
    if (localArtwork && item?.id !== undefined && item?.id !== null) {
      return `/api/roku/artwork/${encodeURIComponent(String(item.id))}?v=5`;
    }
    const supplied = item?.thumbnail || item?.poster || item?.backdrop || item?.logo || '';
    const value = String(supplied || '');
    if (/^https?:\/\//i.test(value) || value.startsWith('/api/')) return value;
    return '';
  }

  function safeDescription(item) {
    return String(item?.overview || item?.description || item?.summary || item?.plot || '').trim();
  }

  function displayEpisodeTitle(item) {
    const season = item?.seasonNum || item?.season;
    const episode = item?.episodeNum || item?.episode;
    const code = season !== undefined && season !== null && episode !== undefined && episode !== null
      ? `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')} `
      : '';
    return code + (item?.episodeTitle || item?.title || 'Episode');
  }

  function cardFor(record, kind = null, section = '') {
    const item = record.item || record;
    const itemKind = kind || (record.type === 'music' ? 'music' : 'video');
    const isEpisode = record.type === 'tvShows';
    return {
      id: String(item.id || ''),
      title: isEpisode ? displayEpisodeTitle(item) : (item.title || item.name || 'Untitled'),
      subtitle: isEpisode ? (item.seriesTitle || item.showName || '') : (item.artist || item.year || item.group || ''),
      thumbnail: safeImage(item),
      backdrop: item.backdrop || '',
      description: safeDescription(item),
      year: item.year || null,
      rating: item.contentRating || '',
      kind: itemKind,
      section,
      showName: item.seriesTitle || item.showName || '',
      customLibraryId: record.library?.id || '',
    };
  }

  function showCards(episodes) {
    const groups = new Map();
    for (const episode of episodes || []) {
      const name = String(episode.seriesTitle || episode.showName || episode.title || 'Unknown Show').trim();
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(episode);
    }
    return [...groups.entries()].map(([showName, entries]) => {
      // Artwork is read from disk, so only look when a card is actually sent: doing it for every show froze the
      // server for over a minute on a cold start, and the watchdog then restarted it.
      let picked;
      const pick = () => picked || (picked = entries.slice(0, 6).find(entry => safeImage(entry)) || entries[0] || {});
      return {
        id: `show:${showName}`,
        title: showName,
        showName,
        subtitle: `${entries.length} episode${entries.length === 1 ? '' : 's'}`,
        get thumbnail() { return safeImage(pick()); },
        get backdrop() { return pick().backdrop || ''; },
        get description() { return safeDescription(pick()); },
        kind: 'show',
        section: 'tvShows',
      };
    }).sort((a, b) => a.title.localeCompare(b.title));
  }

  function genreCards(type, records) {
    const counts = new Map();
    for (const record of records) {
      for (const genre of record.item?.genres || []) {
        const name = String(genre || '').trim();
        if (name) counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .map(([name, count]) => ({
        id: `genre:${type}:${name}`,
        title: name,
        subtitle: `${count} title${count === 1 ? '' : 's'}`,
        kind: 'genre',
        section: `genre:${type}:${name}`,
      }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }



  function itemNetworks(item) {
    const values = [
      item?.network, item?.networks, item?.studio, item?.studios,
      item?.productionCompany, item?.productionCompanies,
      item?.publisher, item?.label,
    ];
    const names = [];
    for (const value of values) {
      const entries = Array.isArray(value) ? value : [value];
      for (const entry of entries) {
        const name = String(entry?.name || entry?.title || entry || '').trim();
        if (name && !names.some(existing => existing.toLowerCase() === name.toLowerCase())) names.push(name);
      }
    }

    const mediaPath = String(item?.filePath || item?.path || item?.mediaPath || item?.file || '');
    if (mediaPath) {
      const folder = path.dirname(mediaPath);
      const stem = path.basename(mediaPath, path.extname(mediaPath));
      const candidates = [
        path.join(folder, `${stem}.nfo`),
        path.join(folder, 'movie.nfo'),
        path.join(folder, 'tvshow.nfo'),
        path.join(path.dirname(folder), 'tvshow.nfo'),
      ];
      for (const nfoPath of candidates) {
        try {
          if (!fs.existsSync(nfoPath)) continue;
          const xml = fs.readFileSync(nfoPath, 'utf8');
          const pattern = /<(?:studio|network|productioncompany)>\s*([^<]+?)\s*<\/(?:studio|network|productioncompany)>/gi;
          let match;
          while ((match = pattern.exec(xml)) !== null) {
            const name = String(match[1] || '').trim();
            if (name && !names.some(existing => existing.toLowerCase() === name.toLowerCase())) names.push(name);
          }
        } catch {}
      }
    }
    return names;
  }

  function normalizeNetworkLogo(value) {
    const logo = String(value || '').trim();
    if (!logo) return '';
    if (/^https?:\/\//i.test(logo) || logo.startsWith('/api/')) return logo;
    if (logo.startsWith('/')) return `https://image.tmdb.org/t/p/w300${logo}`;
    return '';
  }

  function itemNetworkLogoHints(item) {
    const hints = new Map();
    const values = [
      item?.network, item?.networks, item?.studio, item?.studios,
      item?.productionCompany, item?.productionCompanies,
      item?.publisher, item?.label,
    ];
    for (const value of values) {
      for (const entry of Array.isArray(value) ? value : [value]) {
        if (!entry || typeof entry !== 'object') continue;
        const name = String(entry.name || entry.title || '').trim();
        const logo = normalizeNetworkLogo(
          entry.logo_path || entry.logoPath || entry.logo || entry.thumbnail || entry.image
        );
        if (name && logo) hints.set(name.toLowerCase(), logo);
      }
    }
    return hints;
  }

  function getJson(url, timeoutMs = 3500) {
    return new Promise((resolve, reject) => {
      const request = https.get(url, { headers: { Accept: 'application/json' } }, response => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          response.resume();
          reject(new Error(`HTTP ${response.statusCode}`));
          return;
        }
        let body = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { body += chunk; });
        response.on('end', () => {
          try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
        });
      });
      request.setTimeout(timeoutMs, () => request.destroy(new Error('request timeout')));
      request.on('error', reject);
    });
  }

  async function lookupNetworkLogo(name) {
    const cacheKey = String(name || '').trim().toLowerCase();
    if (!cacheKey) return '';
    if (_networkLogoCache.has(cacheKey)) return _networkLogoCache.get(cacheKey);

    const apiKey = String(getConfig()?.tmdbApiKey || '').trim();
    if (!apiKey) {
      _networkLogoCache.set(cacheKey, '');
      return '';
    }

    let logo = '';
    try {
      const url = 'https://api.themoviedb.org/3/search/company'
        + `?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(name)}&page=1`;
      const data = await getJson(url);
      const results = Array.isArray(data?.results) ? data.results : [];
      const exact = results.find(result => result?.logo_path
        && String(result.name || '').trim().toLowerCase() === cacheKey);
      const match = exact || results.find(result => result?.logo_path);
      logo = match?.logo_path ? `https://image.tmdb.org/t/p/w300${match.logo_path}` : '';
    } catch (_) {}
    _networkLogoCache.set(cacheKey, logo);
    return logo;
  }

  async function networkCards(type, records) {
    const counts = new Map();
    for (const record of records) {
      const logoHints = itemNetworkLogoHints(record.item);
      for (const name of itemNetworks(record.item)) {
        const key = name.toLowerCase();
        const current = counts.get(key) || { name, count: 0, thumbnail: '' };
        current.count += 1;
        if (!current.thumbnail && logoHints.has(key)) current.thumbnail = logoHints.get(key);
        counts.set(key, current);
      }
    }
    const entries = [...counts.values()].sort((a, b) => a.name.localeCompare(b.name));
    await Promise.all(entries.slice(0, 40).map(async entry => {
      if (!entry.thumbnail) entry.thumbnail = await lookupNetworkLogo(entry.name);
    }));
    return entries.map(({ name, count, thumbnail }) => ({
      id: `network:${type}:${name}`,
      title: name,
      subtitle: `${count} title${count === 1 ? '' : 's'}`,
      thumbnail,
      kind: 'network',
      section: `network:${type}:${name}`,
    }));
  }

  function rokuThemes() {
    try {
      const builtin = Object.values(require('../themes').themes || {});
      return [...builtin, ...(getConfig().customThemes || [])].map(theme => ({
        id: String(theme.id || theme.name || ''),
        title: theme.name || 'Orion Theme',
        subtitle: 'Apply this server theme',
        kind: 'theme',
        vars: theme.vars || {},
      }));
    } catch (_) {
      return [];
    }
  }

  async function startLibraryHls(item, {
    quality = 'source',
    audioTrack = 0,
    seekTime = 0,
    volumeLeveling = false,
  } = {}) {
    if (!item?.filePath) {
      const error = new Error('Media file is unavailable');
      error.status = 404;
      throw error;
    }
    if (!fs.existsSync(item.filePath)) {
      const error = new Error('Media file is unavailable');
      error.status = 404;
      throw error;
    }
    const selectedQuality = HLS_QUALITIES.has(quality) ? quality : 'source';
    const sessionId = await HLS.beginSession(
      item.filePath,
      selectedQuality,
      Math.max(0, Number.parseInt(audioTrack, 10) || 0),
      Math.max(0, Number.parseFloat(seekTime) || 0),
      item.videoCodec || null,
      item.audioCodec || null,
      volumeLeveling === true,
    );
    return {
      sessionId,
      quality: selectedQuality,
      playlistUrl: `/api/hls/${sessionId}/index.m3u8`,
    };
  }

  function playbackError(res, error) {
    const status = error?.status || (error?.code === 'PLAYBACK_CAPACITY' ? 503 : 500);
    return res.status(status).json({
      error: error?.message || 'Could not start playback',
      code: error?.code || 'PLAYBACK_START_FAILED',
      retryable: status === 503,
    });
  }

  // ── Progress tracking ─────────────────────────────────────────────────────────
  router.post('/progress/:mediaId', (req, res) => {
    const { position, duration, watched } = req.body;
    const allItems = [...db.movies, ...db.tvShows, ...(db.musicVideos||[])];
    const item = allItems.find(i => i.id === req.params.mediaId);
    if (!item) return res.status(404).json({ error: 'Not found' });

    item.progress = position || 0;
    item.progressDuration = duration || 0;
    item.lastWatched = new Date().toISOString();
    if (duration > 0) item.resumePct = Math.round((position / duration) * 100);

    if (!db.watchHistory) db.watchHistory = {};
    const userId = req.headers['x-user-id'] || req.query.userId || 'default';
    if (!db.watchHistory[userId]) db.watchHistory[userId] = {};
    const histEntry = db.watchHistory[userId][item.id] || { playCount: 0 };
    histEntry.lastWatched = item.lastWatched;
    histEntry.position = position;
    histEntry.duration = duration;
    histEntry.resumePct = item.resumePct;

    if (watched || (duration > 0 && position / duration >= 0.9)) {
      item.watched = true;
      item.watchedAt = new Date().toISOString();
      histEntry.playCount = (histEntry.playCount || 0) + 1;
      histEntry.resumePct = 100;
    }
    db.watchHistory[userId][item.id] = histEntry;
    const type = db.movies.includes(item) ? 'movies' : 'tvShows';
    OrionDB.markDirty(type);
    saveDB(false, type);
    res.json({ ok: true });
  });

  router.get('/progress/:mediaId', (req, res) => {
    const allItems = [...db.movies, ...db.tvShows, ...(db.musicVideos||[])];
    const item = allItems.find(i => i.id === req.params.mediaId);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json({ position: item.progress||0, duration: item.progressDuration||0, watched: item.watched||false, lastWatched: item.lastWatched||null });
  });

  // Next unwatched episode — returns full episode object with filePath
  const _tvNextCache = new Map();
  router.get('/tv/next/:showName', (req, res) => {
    const showName = decodeURIComponent(req.params.showName);
    const cached = _tvNextCache.get(showName);
    if (cached && Date.now() - cached.ts < 120000) return res.json(cached.episode);
    const episodes = db.tvShows.filter(ep => (ep.seriesTitle||ep.showName||'') === showName)
      .sort((a,b) => {
        const sa = a.seasonNum||1, sb = b.seasonNum||1;
        if (sa !== sb) return sa-sb;
        const ea = parseInt((a.fileName||'').match(/E(\d+)/i)?.[1]||0);
        const eb = parseInt((b.fileName||'').match(/E(\d+)/i)?.[1]||0);
        return ea-eb;
      });
    const next = episodes.find(ep => !ep.watched && !(ep.resumePct >= 90)) || episodes[0] || null;
    if (next) console.log(`[tv/next] ${showName} → ${next.title} filePath=${next.filePath||'MISSING'}`);
    _tvNextCache.set(showName, { episode: next, ts: Date.now() });
    res.json({ episode: next });
  });

  // ── HLS ───────────────────────────────────────────────────────────────────────
  // Stable, ID-based playback API.  Clients no longer need to expose a NAS path
  // to start a stream, and every supported client receives the same HLS format.
  router.post('/playback/decision', (req, res) => {
    const item = findVideoItem(req.body?.mediaId);
    if (!item) return res.status(404).json({ error: 'Media not found' });
    const client = ['web', 'desktop', 'roku'].includes(req.body?.client)
      ? req.body.client
      : 'web';
    const quality = HLS_QUALITIES.has(req.body?.quality)
      ? req.body.quality
      : (client === 'roku' ? '720p' : 'source');
    const ext = path.extname(item.filePath || '').toLowerCase();
    const directCompatible = ['.mp4', '.m4v'].includes(ext)
      && COPY_VIDEO_CODECS.has(String(item.videoCodec || '').toLowerCase())
      && ['aac', 'mp4a', 'mp4a-40-2'].includes(String(item.audioCodec || '').toLowerCase());

    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      mediaId: item.id,
      client,
      mode: 'hls',
      quality,
      directCompatible,
      startUrl: '/api/playback/start',
    });
  });

  router.post('/playback/start', async (req, res) => {
    const item = findVideoItem(req.body?.mediaId);
    if (!item) return res.status(404).json({ error: 'Media not found' });
    try {
      const playback = await startLibraryHls(item, req.body || {});
      // Waiting only for the first playable segment prevents hls.js from
      // receiving an initial 404 and entering its retry back-off.  The
      // response stays bounded, so an unusually slow or failing source still
      // returns control to the client rather than hanging the request.
      const startup = await HLS.waitForPlaylist(playback.sessionId, 10000);
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, mediaId: item.id, mode: 'hls', ready: startup.ready, ...playback });
    } catch (error) {
      console.error('[Playback] HLS start failed:', error.message);
      return playbackError(res, error);
    }
  });

  router.get('/playback/status', (_, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ playback: playbackCoordinator?.status?.() || null, hls: HLS.getStatus() });
  });

  router.post('/hls/start', async (req, res) => {
    const { filePath, mediaId, quality='source', audioTrack=0, seekTime=0, videoCodec=null, audioCodec=null } = req.body;
    if (mediaId) {
      const item = findVideoItem(mediaId);
      if (!item) return res.status(404).json({ error: 'Media not found' });
      try {
        return res.json({ ok: true, ...await startLibraryHls(item, { quality, audioTrack, seekTime }) });
      } catch (error) {
        return playbackError(res, error);
      }
    }
    if (!filePath) return res.status(400).json({ error: 'filePath required' });
    // Security: only allow media paths (same allowlist as /stream)
    if (!['/mnt/', '/var/lib/orion/'].some(p => String(filePath).startsWith(p))) return res.status(403).json({ error: 'Path not allowed' });
    try {
      let vCodec = videoCodec, aCodec = audioCodec;
      if (!vCodec || !aCodec) {
        const item = [...db.movies, ...db.tvShows].find(m => m.filePath === filePath);
        if (item) { vCodec = vCodec||item.videoCodec||null; aCodec = aCodec||item.audioCodec||null; }
      }
      const sessionId = await HLS.beginSession(filePath, quality, audioTrack, seekTime, vCodec, aCodec);
      res.json({ ok: true, sessionId, playlistUrl: `/api/hls/${sessionId}/index.m3u8`, ready: false, qualities: Object.keys(HLS.QUALITY_TIERS||QUALITY_TIERS) });
    } catch(e) { return playbackError(res, e); }
  });

  router.get('/hls/status', (_, res) => res.json(HLS.getStatus()));

  router.get('/hls/:sessionId/index.m3u8', (req, res) => {
    const playlist = HLS.getPlaylist(req.params.sessionId);
    if (!playlist) return res.status(404).send('Session not found');
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(playlist);
  });

  router.get('/hls/:sessionId/:segment', (req, res) => {
    const { sessionId, segment } = req.params;
    if (path.basename(segment) !== segment || segment.includes('..')) return res.status(400).end();
    if (!segment.endsWith('.ts') && !segment.endsWith('.m3u8')) return res.status(400).end();
    if (segment.endsWith('.m3u8')) {
      const playlist = HLS.getPlaylist(sessionId);
      if (!playlist) return res.status(404).end();
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-cache');
      return res.send(playlist);
    }
    const segPath = HLS.getSegment(sessionId, segment);
    if (!segPath) return res.status(404).end();
    const stat = fs.statSync(segPath);
    res.setHeader('Content-Type', 'video/mp2t');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Access-Control-Allow-Origin', '*');
    const stream = fs.createReadStream(segPath, { highWaterMark: 2*1024*1024 });
    stream.on('data', chunk => { if (res.write(chunk) === false) stream.pause(); });
    res.on('drain', () => stream.resume());
    stream.on('end', () => res.end());
    stream.on('error', () => res.end());
    req.on('close', () => stream.destroy());
  });

  router.delete('/hls/:sessionId', (req, res) => { HLS.stopSession(req.params.sessionId); res.json({ ok: true }); });

  // ── Roku catalogue ────────────────────────────────────────────────────────────
  // Roku gets a purpose-built, access-filtered catalogue rather than trying to
  // recreate Orion's database rules on a television.  These endpoints always
  // require a signed-in profile even when normal Orion GETs are public.
  const _rokuArtworkJobs = new Map();

  function rokuCompatibleArtwork(imagePath) {
    const stat = fs.statSync(imagePath);
    const key = require('crypto').createHash('sha1')
      .update(`roku-v5:${imagePath}:${stat.size}:${stat.mtimeMs}`)
      .digest('hex');
    const cacheDir = path.join(require('os').tmpdir(), 'orion-roku-artwork');
    const outputPath = path.join(cacheDir, `${key}.jpg`);
    if (fs.existsSync(outputPath)) return Promise.resolve(outputPath);
    if (_rokuArtworkJobs.has(key)) return _rokuArtworkJobs.get(key);
    fs.mkdirSync(cacheDir, { recursive: true });
    const tempPath = path.join(cacheDir, `${key}.${process.pid}.tmp.jpg`);
    const job = new Promise((resolve, reject) => {
      ffmpeg(imagePath)
        .outputOptions(['-frames:v 1', '-vf scale=300:-2', '-q:v 3', '-pix_fmt yuvj420p'])
        .format('mjpeg')
        .on('end', () => {
          try {
            fs.renameSync(tempPath, outputPath);
            resolve(outputPath);
          } catch (error) {
            reject(error);
          }
        })
        .on('error', error => {
          try { fs.unlinkSync(tempPath); } catch {}
          reject(error);
        })
        .save(tempPath);
    }).finally(() => _rokuArtworkJobs.delete(key));
    _rokuArtworkJobs.set(key, job);
    return job;
  }

  router.get('/roku/artwork/:mediaId', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const record = mediaRecord(req.params.mediaId);
    if (!record || !recordVisibleToUser(record, identity.user, identity.access)) {
      return res.status(404).end();
    }
    const imagePath = findFolderArtworkV5(record.item) || suppliedLocalArtwork(record.item);
    if (!imagePath || !/\.(jpe?g|png|webp)$/i.test(imagePath)) return res.status(404).end();
    try {
      if (!fs.statSync(imagePath).isFile()) return res.status(404).end();
    } catch {
      return res.status(404).end();
    }
    try {
      const convertedPath = await rokuCompatibleArtwork(imagePath);
      res.type('image/jpeg');
      res.set('Cache-Control', 'private, max-age=86400');
      return res.sendFile(path.resolve(convertedPath));
    } catch (error) {
      console.error('[Roku Artwork] Conversion failed:', imagePath, error.message);
      return res.status(500).end();
    }
  });

  router.get('/roku/users', (_, res) => {
    const users = (db.users || []).map(user => ({
      id: user.id,
      name: user.name,
      avatar: user.avatar || '👤',
      role: user.role || 'user',
      maxRating: user.maxRating || null,
    }));
    res.set('Cache-Control', 'no-store').json({ users });
  });

  // Older Orion installs can serve the other Home shelves without the holiday service.
  const holidayServiceFile = path.join(__dirname, '../services/holiday-collections.js');
  const holidaySettings = fs.existsSync(holidayServiceFile) ? require(holidayServiceFile).holidaySettings : null;
  const homeSections = [
    ['continueWatching', 'Continue Watching', 'showContinueWatching'],
    ['holidayCollections', 'Seasonal Collections'],
    ['recentMovies', 'Recent Movies', 'showRecentMovies', 'movies'],
    ['tvSeries', 'TV Series', 'showTVSeries', 'tvShows'],
    ['collections', 'Collections', 'showCollections', 'collections'],
    ['music', 'Music', 'showMusic', 'music'],
    ['musicVideos', 'Music Videos', 'showMusicVideos', 'musicVideos'],
    ['recentlyReleasedMovies', 'Recently Released Movies', 'showRecentlyReleasedMovies'],
    ['newEpisodes', 'Recently Added Episodes', 'showRecentlyReleasedTV'],
    ['recommendedMovies', 'Recommended Movies', 'showRecommendations'],
    ['recommendedShows', 'Recommended Shows', 'showRecommendations'],
  ];

  const { recommendations } = require('../services/recommendations');

  function configuredHomeRows({ user, config, settings, movies, tvEpisodes, rows, collections }) {
    const sectionById = new Map(homeSections.map(section => [section[0], section]));
    const ordered = [];
    for (const saved of Array.isArray(config.homeLayout) ? config.homeLayout : []) {
      const section = sectionById.get(saved?.id);
      if (!section) continue;
      sectionById.delete(saved.id);
      ordered.push({ section, visible: saved.visible !== false });
    }
    const seasonal = sectionById.get('holidayCollections');
    if (seasonal && ordered.length) {
      const after = ordered.findIndex(entry => entry.section[0] === 'continueWatching') + 1;
      ordered.splice(after, 0, { section: seasonal, visible: true });
      sectionById.delete('holidayCollections');
    }
    for (const section of sectionById.values()) ordered.push({ section, visible: true });

    const rowsById = new Map(rows.map(row => [row.id, row.items]));
    const now = Date.now();
    const day = 86400000;
    const toVideos = records => records.slice(0, 48).map(record =>
      cardFor(record, 'video', record.type));
    const newestShows = episodes => {
      const shows = new Map();
      for (const { item } of episodes) {
        const title = item.seriesTitle || item.showName;
        if (title && !shows.has(title)) shows.set(title, item);
      }
      return [...shows].slice(0, 48).map(([title, item]) => ({
        ...cardFor({ item, type: 'tvShows' }, 'show', 'tvShows'),
        id: 'show:' + title, title, showName: title, subtitle: item.year || '',
      }));
    };
    // Same picks as the web Home, limited to what this profile may see.
    const sharedPicks = (type, records) => {
      const visibleById = new Map(records.map(record => [String(record.item.id), record]));
      return recommendations(db, type).map(item => visibleById.get(String(item.id))).filter(Boolean);
    };
    const getItems = {
      continueWatching() {
        const history = db.watchHistory?.[user.id] || {};
        const weeks = Number(settings.continueWatchingWeeks || settings.continueWatchingWindow) || 16;
        const cutoff = now - weeks * 7 * day;
        const limit = Math.min(48, Math.max(1, Number(settings.continueWatchingMax) || 40));
        return toVideos([...movies, ...tvEpisodes].filter(({ item }) => {
          const progress = history[item.id];
          return progress && Number(progress.position) > 30 && Date.parse(progress.lastWatched) >= cutoff &&
            Number(progress.resumePct || 0) < (Number(settings.watchedThreshold) || 90);
        }).sort((left, right) => Date.parse(history[right.item.id].lastWatched) -
          Date.parse(history[left.item.id].lastWatched)).slice(0, limit));
      },
      holidayCollections() {
        if (!holidaySettings || user.collectionProfile?.showHolidayCollections === false ||
          user.collectionProfile?.hideCollectionTypes?.includes('holiday')) return [];
        const featured = holidaySettings(config).holidays.filter(holiday => holiday.active);
        return ['movies', 'tvShows'].flatMap(type => {
          const records = new Map((type === 'movies' ? movies : tvEpisodes).map(record => [String(record.item.id), record]));
          return featured.flatMap(holiday => {
            const id = `holiday-${holiday.id}-${type}`;
            const collection = collections.find(entry => entry.id === id && entry.generatedBy === 'seasonal-holidays');
            if (!collection?.mediaIds?.length) return [];
            const items = [];
            for (const mediaId of collection.mediaIds) {
              const record = records.get(String(mediaId));
              if (!record) continue;
              items.push(cardFor(record, 'video', type));
              if (items.length === 48) break;
            }
            const section = `collection:${id}`;
            return items.length ? [{ id: section, title: collection.name || 'Untitled Collection', section, items }] : [];
          });
        });
      },
      collections() {
        return collections.filter(collection => collection.type !== 'holiday').slice(0, 48).map(collectionCard);
      },
      recentlyReleasedMovies() {
        const days = Number(settings.recentlyReleasedDays) || 90;
        const cutoff = new Date(now - days * day).toISOString().slice(0, 10);
        return toVideos(movies.filter(({ item }) => item.releaseDate >= cutoff)
          .sort((a, b) => b.item.releaseDate.localeCompare(a.item.releaseDate)));
      },
      newEpisodes() {
        return newestShows(tvEpisodes.filter(({ item }) => Date.parse(item.addedAt) >= now - 90 * day)
          .sort((a, b) => Date.parse(b.item.addedAt) - Date.parse(a.item.addedAt)));
      },
      recommendedMovies() {
        return toVideos(sharedPicks('movies', movies).slice(0, 14));
      },
      recommendedShows() {
        return newestShows(sharedPicks('tv', tvEpisodes).slice(0, 14));
      },
    };

    return ordered.flatMap(({ section: [id, title, setting, browseSection], visible }) => {
      if (!visible || (setting && settings[setting] === false)) return [];
      const items = getItems[id]?.() || rowsById.get(browseSection) || [];
      if (id === 'holidayCollections') return items;
      return items.length ? [{ id, title, section: browseSection || '', items }] : [];
    });
  }

  function collectionCard(collection) {
    const count = (collection.mediaIds || []).length;
    return {
      id: String(collection.id || ''), title: collection.name || 'Untitled Collection',
      subtitle: `${count} title${count === 1 ? '' : 's'}`,
      thumbnail: collection.thumbnail || collection.poster || '', kind: 'collection',
      section: `collection:${collection.id}`,
    };
  }

  router.get('/roku/catalog', (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const { user, access } = identity;

    const movies = (db.movies || []).map(item => ({ item, type: 'movies' }))
      .filter(record => recordVisibleToUser(record, user, access));
    const tvEpisodes = (db.tvShows || []).map(item => ({ item, type: 'tvShows' }))
      .filter(record => recordVisibleToUser(record, user, access));
    const music = (db.music || []).map(item => ({ item, type: 'music' }))
      .filter(record => recordVisibleToUser(record, user, access));
    const musicVideos = (db.musicVideos || []).map(item => ({ item, type: 'musicVideos' }))
      .filter(record => recordVisibleToUser(record, user, access));
    const visibleCollections = (db.collections || [])
      .filter(collection => collectionVisibleToUser(collection, user, access));
    const userCard = { id: user.id, name: user.name, avatar: user.avatar || '👤', role: user.role || 'user', maxRating: user.maxRating || null };
    const shows = showCards(tvEpisodes.map(record => record.item));
    const libraryRows = [
      { id: 'movies', title: `Movies · ${movies.length}`, kind: 'video', section: 'movies', items: movies.slice(0, 48).map(record => cardFor(record, 'video', 'movies')) },
      { id: 'tvShows', title: `TV Shows · ${shows.length}`, kind: 'show', section: 'tvShows', items: shows.slice(0, 48) },
      { id: 'music', title: `Music · ${music.length}`, kind: 'music', section: 'music', items: music.slice(0, 48).map(record => cardFor(record, 'music', 'music')) },
      { id: 'musicVideos', title: `Music Videos · ${musicVideos.length}`, kind: 'video', section: 'musicVideos', items: musicVideos.slice(0, 48).map(record => cardFor(record, 'video', 'musicVideos')) },
    ];
    res.set('Cache-Control', 'no-store');
    if (req.query.home === '1') {
      const config = getConfig() || {};
      const savedSettings = require('../config').getSettings?.() || config.settings || {};
      const settings = { ...savedSettings, ...savedSettings.libSettings };
      const homeRows = configuredHomeRows({
        user, config, settings, movies, tvEpisodes, rows: libraryRows, collections: visibleCollections,
      });
      const trailerEnabled = settings.showHomeTrailers !== false;
      const heroRows = trailerEnabled
        ? homeRows.filter(row => row.section === 'movies' || row.section === 'tvShows').map(row => row.id)
        : [];
      return res.json({ user: userCard, home: { rows: homeRows, trailerEnabled, heroRows } });
    }

    const collections = visibleCollections.map(collectionCard);
    const customLibraries = (db.customLibraries || [])
      .filter(library => customLibraryVisibleToUser(library, user, access, db))
      .map(library => ({
        id: String(library.id || ''), title: library.name || 'Custom Library',
        subtitle: `${(library.items || []).length} item${(library.items || []).length === 1 ? '' : 's'}`,
        thumbnail: '', kind: 'section', section: `custom:${library.id}`,
        accentColor: library.color || '', icon: library.icon || '📁',
      }));
    const movieGenres = genreCards('movies', movies);
    const tvGenres = genreCards('tvShows', tvEpisodes);
    const musicGenres = genreCards('music', music);

    const rows = [
      ...libraryRows,
      { id: 'collections', title: `Collections · ${collections.length}`, kind: 'collection', section: 'collections', items: collections.slice(0, 48) },
      { id: 'movieGenres', title: `Movie Categories · ${movieGenres.length}`, kind: 'genre', section: 'genres:movies', items: movieGenres.slice(0, 48) },
      { id: 'tvGenres', title: `TV Categories · ${tvGenres.length}`, kind: 'genre', section: 'genres:tvShows', items: tvGenres.slice(0, 48) },
      { id: 'musicGenres', title: `Music Categories · ${musicGenres.length}`, kind: 'genre', section: 'genres:music', items: musicGenres.slice(0, 48) },
      { id: 'customLibraries', title: `Your Libraries · ${customLibraries.length}`, kind: 'section', section: 'customLibraries', items: customLibraries },
      { id: 'themes', title: 'Server Themes', kind: 'theme', section: 'themes', items: rokuThemes() },
    ].filter(row => row.items.length > 0 || ['collections', 'customLibraries'].includes(row.id));

    return res.json({ user: userCard, rows });
  });

  router.get('/roku/browse', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const { user, access } = identity;
    const section = String(req.query.section || '');
    const page = Math.max(0, Number.parseInt(req.query.page, 10) || 0);
    const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 80));
    let items = [];

    const typeRecords = type => (db[type] || []).map(item => ({ item, type }))
      .filter(record => recordVisibleToUser(record, user, access));
    if (['movies', 'music', 'musicVideos'].includes(section)) {
      const kind = section === 'music' ? 'music' : 'video';
      items = typeRecords(section).map(record => cardFor(record, kind, section));
    } else if (section === 'tvShows') {
      items = showCards(typeRecords('tvShows').map(record => record.item));
    } else if (section.startsWith('collections:')) {
      const type = section.slice('collections:'.length);
      const visibleIds = new Set(typeRecords(type).map(record => String(record.item?.id || '')));
      items = (db.collections || [])
        .filter(collection => collectionVisibleToUser(collection, user, access)
          && (collection.mediaIds || []).some(id => visibleIds.has(String(id))))
        .map(collection => ({
          id: String(collection.id || ''), title: collection.name || 'Untitled Collection',
          subtitle: `${(collection.mediaIds || []).length} title${(collection.mediaIds || []).length === 1 ? '' : 's'}`,
          thumbnail: collection.thumbnail || collection.poster || '', kind: 'collection', section: `collection:${collection.id}`,
        }));
    } else if (section.startsWith('networks:')) {
      const type = section.slice('networks:'.length);
      if (['movies', 'tvShows'].includes(type)) items = await networkCards(type, typeRecords(type));
    } else if (section.startsWith('network:')) {
      const [, type, ...networkParts] = section.split(':');
      const network = networkParts.join(':').toLowerCase();
      const records = typeRecords(type).filter(record => itemNetworks(record.item).some(value => value.toLowerCase() === network));
      items = type === 'tvShows'
        ? showCards(records.map(record => record.item))
        : records.map(record => cardFor(record, 'video', section));
    } else if (section === 'collections') {
      items = (db.collections || []).filter(collection => collectionVisibleToUser(collection, user, access)).map(collection => ({
        id: String(collection.id || ''), title: collection.name || 'Untitled Collection',
        subtitle: `${(collection.mediaIds || []).length} title${(collection.mediaIds || []).length === 1 ? '' : 's'}`,
        thumbnail: collection.thumbnail || collection.poster || '', kind: 'collection', section: `collection:${collection.id}`,
      }));
    } else if (section === 'themes') {
      items = rokuThemes();
    } else if (section.startsWith('genres:')) {
      const type = section.slice('genres:'.length);
      if (['movies', 'tvShows', 'music'].includes(type)) items = genreCards(type, typeRecords(type));
    } else if (section.startsWith('genre:')) {
      const [, type, ...genreParts] = section.split(':');
      const genre = genreParts.join(':');
      const allRecords = typeRecords(type);
      const records = allRecords.filter(record => (record.item.genres || []).some(value => String(value).toLowerCase() === genre.toLowerCase()));
      items = type === 'tvShows'
        ? showCards(records.map(record => record.item))
        : records.map(record => cardFor(record, type === 'music' ? 'music' : 'video', section));
    } else if (section.startsWith('collection:')) {
      const id = section.slice('collection:'.length);
      const collection = (db.collections || []).find(entry => String(entry.id) === id);
      if (collection && collectionVisibleToUser(collection, user, access)) {
        items = (collection.mediaIds || []).map(mediaRecord).filter(record => recordVisibleToUser(record, user, access))
          .map(record => cardFor(record, record.type === 'music' ? 'music' : 'video', section));
      }
    } else if (section.startsWith('custom:')) {
      const id = section.slice('custom:'.length);
      const library = (db.customLibraries || []).find(entry => String(entry.id) === id);
      if (library && customLibraryVisibleToUser(library, user, access, db)) {
        items = (library.items || []).map(item => ({ item, type: 'custom', library })).map(record => {
          const isAudio = !!AUDIO_MIME[path.extname(record.item.filePath || '').toLowerCase()];
          return cardFor(record, isAudio ? 'music' : 'video', section);
        });
      }
    }

    items.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    const total = items.length;
    res.set('Cache-Control', 'no-store').json({ section, page, limit, total, items: items.slice(page * limit, (page + 1) * limit) });
  });

  // Roku search uses the same server-side visibility rules as every other
  // Roku endpoint.  The TV never receives items that the signed-in profile
  // cannot browse or play.
  router.get('/roku/search', (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const { user, access } = identity;
    const query = String(req.query.query || '').trim().toLowerCase();
    if (!query) return res.set('Cache-Control', 'no-store').json({ query: '', total: 0, items: [] });
    const matches = item => [
      item?.title, item?.name, item?.artist, item?.album,
      item?.seriesTitle, item?.showName, item?.episodeTitle,
    ].some(value => String(value || '').toLowerCase().includes(query));
    const records = type => (db[type] || []).map(item => ({ item, type }))
      .filter(record => recordVisibleToUser(record, user, access) && matches(record.item));
    const items = [
      ...records('movies').map(record => cardFor(record, 'video', 'movies')),
      ...showCards(records('tvShows').map(record => record.item)),
      ...records('music').map(record => cardFor(record, 'music', 'music')),
      ...records('musicVideos').map(record => cardFor(record, 'video', 'musicVideos')),
      ...(db.collections || [])
        .filter(collection => collectionVisibleToUser(collection, user, access)
          && String(collection.name || '').toLowerCase().includes(query))
        .map(collection => ({
          id: String(collection.id || ''), title: collection.name || 'Untitled Collection',
          subtitle: `${(collection.mediaIds || []).length} title${(collection.mediaIds || []).length === 1 ? '' : 's'}`,
          thumbnail: collection.thumbnail || collection.poster || '', kind: 'collection', section: `collection:${collection.id}`,
        })),
    ].sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    res.set('Cache-Control', 'no-store').json({ query, total: items.length, items: items.slice(0, 100) });
  });

  router.get('/roku/episodes', (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const showName = String(req.query.showName || '').trim();
    if (!showName) return res.status(400).json({ error: 'showName is required' });
    const { user, access } = identity;
    const items = (db.tvShows || [])
      .filter(item => String(item.seriesTitle || item.showName || item.title || '') === showName)
      .map(item => ({ item, type: 'tvShows' }))
      .filter(record => recordVisibleToUser(record, user, access))
      .sort((a, b) => Number(a.item.seasonNum || a.item.season || 0) - Number(b.item.seasonNum || b.item.season || 0)
        || Number(a.item.episodeNum || a.item.episode || 0) - Number(b.item.episodeNum || b.item.episode || 0))
      .map(record => cardFor(record, 'video', 'tvShows'));
    res.set('Cache-Control', 'no-store').json({ title: showName, total: items.length, items });
  });

  // ── Roku playback ─────────────────────────────────────────────────────────────
  // Starts an authorized Roku HLS session and returns the final playlist URL.
  // Roku Video nodes are unreliable when asked to follow an HTTP redirect while
  // the first segment is still being generated.
  router.get('/roku/playback/:mediaId', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const record = mediaRecord(req.params.mediaId);
    if (!record || !recordVisibleToUser(record, identity.user, identity.access)) {
      return res.status(404).json({ error: 'This title is not available to the selected Orion profile.' });
    }
    const quality = HLS_QUALITIES.has(String(req.query.quality || '')) ? req.query.quality : '720p';
    try {
      const volumeLeveling = req.query.volumeLeveling === '1';
      const { sessionId } = await startLibraryHls(record.item, { quality, volumeLeveling });
      const startup = await HLS.waitForPlaylist(sessionId, 30000);
      if (!startup.ready) {
        return res.status(503).json({ error: startup.error || 'Stream startup timed out' });
      }
      res.set('Cache-Control', 'no-store').json({
        ok: true,
        mediaId: record.item.id,
        volumeLeveling,
        sessionId,
        playlistUrl: `/api/hls/${sessionId}/index.m3u8`,
      });
    } catch (error) {
      console.error('[Roku] Playback startup failed:', error.message);
      return playbackError(res, error);
    }
  });

  // Roku's Video node is most reliable with HLS.  This route accepts only an
  // Orion media id, starts a server-side HLS session, and redirects the Roku to
  // the playlist.  It never exposes the media file path to the TV.
  router.get('/roku/stream/:mediaId', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const record = mediaRecord(req.params.mediaId);
    if (!record || !recordVisibleToUser(record, identity.user, identity.access)) {
      return res.status(404).json({ error: 'This title is not available to the selected Orion profile.' });
    }
    const item = record.item;

    const quality = ['4k', '1080p', '720p', '480p', '360p', 'source'].includes(req.query.quality)
      ? req.query.quality
      : '720p';

    try {
      const { sessionId } = await startLibraryHls(item, { quality });

      // Do not redirect Roku until the playlist exists; Video nodes do not
      // reliably retry an initial 404 while ffmpeg is starting.
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        if (HLS.getPlaylist(sessionId)) {
          res.set('Cache-Control', 'no-store');
          return res.redirect(302, `/api/hls/${sessionId}/index.m3u8`);
        }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      return res.status(503).json({ error: 'Stream startup timed out' });
    } catch (error) {
      console.error('[Roku] Stream startup failed:', error.message);
      return playbackError(res, error);
    }
  });

  // ── Roku music ───────────────────────────────────────────────────────────────
  // Keep filesystem paths private from the Roku and retain HTTP Range support so
  // the Video node can seek without needing access to NAS paths.
  // ORION_ROKU_AUDIO_PLAYBACK_V1
  // Roku music: preserve profile access and serve an actual MP3 playback file.
  router.get('/roku/audio/:mediaId', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const record = mediaRecord(req.params.mediaId);
    if (!record || !recordVisibleToUser(record, identity.user, identity.access)) {
      return res.status(404).json({ error: 'This title is not available to the selected Orion profile.' });
    }
    const item = record.item;
    if (!item?.filePath || !fs.existsSync(item.filePath)) {
      return res.status(404).json({ error: 'Music file is unavailable' });
    }
    await require('../services/roku-audio-playback').serve(req, res, item);
  });

  // ── Roku IPTV catalogue ─────────────────────────────────────────────────────
  // A Roku pages large IPTV lists rather than downloading the entire provider
  // catalogue before its home screen can render.
  router.get('/roku/iptv', (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const page = Math.max(0, Number.parseInt(req.query.page, 10) || 0);
    const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 60));
    const query = String(req.query.query || '').trim().toLowerCase();
    let channels = (Array.isArray(db.iptvChannels) ? db.iptvChannels : [])
      .filter(channel => liveItemVisibleToUser(channel, 'iptvChannels', identity.user, identity.access, db));
    if (query) {
      channels = channels.filter(channel => `${channel.name || ''} ${channel.group || channel.category || ''}`.toLowerCase().includes(query));
    }
    channels = [...channels].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const total = channels.length;
    const items = channels.slice(page * limit, (page + 1) * limit).map(channel => ({
      id: String(channel.id || channel.tvgId || channel.url || ''),
      title: channel.name || 'Untitled channel',
      group: channel.group || channel.category || '',
      thumbnail: channel.logo || channel.tvgLogo || '',
      number: String(channel.number || channel.num || ''),
      epgId: String(channel.tvgId || channel.epgId || channel.id || ''),
    }));
    res.set('Cache-Control', 'no-store').json({ items, total, page, limit });
  });

  // Roku receives an Orion IPTV id, never a provider URL or its credentials.
  // The HLS engine normalizes the source to H.264/AAC before it reaches the TV.
  router.get('/roku/iptv/:channelId', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const channel = (db.iptvChannels || []).find(entry =>
      String(entry.id || entry.tvgId || entry.url || '') === String(req.params.channelId)
    );
    if (!channel?.url) return res.status(404).json({ error: 'IPTV channel not found' });
    if (!liveItemVisibleToUser(channel, 'iptvChannels', identity.user, identity.access, db)) {
      return res.status(404).json({ error: 'This channel is not available to the selected Orion profile.' });
    }

    const quality = ['1080p', '720p', '480p', '360p', 'source'].includes(req.query.quality)
      ? req.query.quality
      : '720p';
    try {
      const sessionId = await HLS.beginSession(channel.url, quality, 0, 0, null, null);
      const startup = await HLS.waitForPlaylist(sessionId, 30000);
      if (!startup.ready) return res.status(503).json({ error: startup.error || 'IPTV stream startup timed out' });
      res.set('Cache-Control', 'no-store');
      return res.redirect(302, `/api/hls/${sessionId}/index.m3u8`);
    } catch (error) {
      console.error('[Roku] IPTV startup failed:', error.message);
      return playbackError(res, error);
    }
  });

  // ── Main stream endpoint ──────────────────────────────────────────────────────
  router.get('/stream', async (req, res) => {
    const { path: filePath, transcode, quality, subtitle } = req.query;
    if (!filePath) return res.status(400).json({ error: 'No path provided' });

    const streamStart = Date.now();
    const clientKey   = `${req.ip}_${filePath}`;
    const sessionId   = `${req.ip}_${Date.now()}`;

    // Kill duplicate streams from same client
    const existingId = _pendingStreams.get(clientKey);
    if (existingId) {
      const existing = _activeSessions.get(existingId);
      if (existing?.ffmpegCmd) { try { existing.ffmpegCmd.kill('SIGKILL'); } catch {} }
      _activeSessions.delete(existingId);
      _pendingStreams.delete(clientKey);
    }
    _pendingStreams.set(clientKey, sessionId);
    pruneGraveyard();

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Range');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range');

    const isUNC = filePath.startsWith('\\\\') || filePath.startsWith('//');
    // Security: client-supplied paths are restricted to the media mounts
    // (same allowlist as /sf/preseg-file). Closes arbitrary-file read/transcode.
    const MEDIA_ALLOWED = ['/mnt/', '/var/lib/orion/'];
    if (!isUNC && !MEDIA_ALLOWED.some(p => filePath.startsWith(p))) return res.status(403).json({ error: 'Path not allowed' });
    if (!isUNC) {
      try { if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found: ' + filePath }); }
      catch(err) { return res.status(404).json({ error: 'Cannot access file: ' + err.message }); }
    }

    const ext = path.extname(filePath).toLowerCase();

    // Audio files — direct serve with range support
    if (AUDIO_MIME[ext]) {
      const mime = AUDIO_MIME[ext];
      try {
        const stat = fs.statSync(filePath);
        const total = stat.size;
        const range = req.headers.range;
        if (range) {
          const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
          const start = parseInt(startStr, 10);
          const end = endStr ? parseInt(endStr, 10) : total - 1;
          res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${total}`, 'Accept-Ranges': 'bytes', 'Content-Length': end-start+1, 'Content-Type': mime });
          fs.createReadStream(filePath, { start, end }).pipe(res);
        } else {
          res.writeHead(200, { 'Content-Length': total, 'Content-Type': mime, 'Accept-Ranges': 'bytes' });
          fs.createReadStream(filePath).pipe(res);
        }
      } catch(e) { res.status(500).json({ error: e.message }); }
      return;
    }

    const config = getConfig();
    const mediaItem = [...db.movies, ...db.tvShows].find(m => m.filePath === filePath);

    // Always probe the actual file for codec info — DB values can be stale or wrong
    // after metadata corruption / rescans. ffprobe result is cached per file.
    const probed = await probeFileCodecs(filePath);
    const probeVideoCodec  = probed.video    || mediaItem?.videoCodec?.toLowerCase() || null;
    const probeAudioCodec  = probed.audio    || mediaItem?.audioCodec?.toLowerCase() || null;
    const probeChannels    = probed.channels || 0;
    const probeBits        = probed.bits     || 8;

    const videoNeedsDecode = probeVideoCodec && !COPY_VIDEO_CODECS.has(probeVideoCodec);
    const isNativeContainer = NATIVE_EXTS.includes(ext);
    const needsTranscode = transcode === '1' || videoNeedsDecode || (!probeVideoCodec && !isNativeContainer);

    console.log(`[Stream] ${path.basename(filePath)} | video=${probeVideoCodec||'unknown'} audio=${probeAudioCodec||'unknown'} | transcode=${needsTranscode} forceEncode=${videoNeedsDecode}`);

    if (needsTranscode) {
      if (_activeSessions.size >= MAX_CONCURRENT_TRANSCODES) {
        if (_transcodeQueue.length >= 10) return res.status(503).set('Retry-After','15').json({ error: 'Queue full' });
        await new Promise(resolve => {
          _transcodeQueue.push({ res, filePath, resolve });
          req.once('close', () => { const idx = _transcodeQueue.findIndex(q => q.resolve === resolve); if (idx >= 0) _transcodeQueue.splice(idx, 1); });
        });
        if (res.writableEnded) return;
      }

      const seekTime   = parseFloat(req.query.seek) || 0;
      const audioTrack = parseInt(req.query.audio) || 0;
      const qualityTier = QUALITY_TIERS[quality] || null;

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Transfer-Encoding', 'chunked');
      res.setHeader('Cache-Control', 'no-cache, no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Playback-Session-Id', sessionId);
      if (mediaItem?.runtime > 0) res.setHeader('X-Content-Duration', String(mediaItem.runtime * 60));

      let ffmpegCmd, playbackClaim = null, clientClosed = false, firstChunk = true, retryCount = 0;
      let softwareFallback = false; // set true when GPU encoder fails → forces libx264 on retry
      const encoder = getEncoder ? getEncoder() : 'libx264';

      const cleanup = (toGraveyard = false) => {
        _activeSessions.delete(sessionId);
        if (_pendingStreams.get(clientKey) === sessionId) _pendingStreams.delete(clientKey);
        if (playbackClaim) {
          playbackCoordinator?.release(playbackClaim.key);
          playbackClaim = null;
        }
        processTranscodeQueue();
        if (ffmpegCmd) {
          if (toGraveyard && !firstChunk) { _sessionGraveyard.set(sessionId, { ffmpegCmd, filePath, seekTime, expiresAt: Date.now() + GRAVEYARD_TTL }); }
          else { try { ffmpegCmd.kill('SIGKILL'); } catch {} }
        }
      };

      req.on('close', () => { clientClosed = true; cleanup(true); });

      const tryTranscode = (forceEncode = false) => {
        if (clientClosed) return;

        const inputOptions = ['-probesize','200000','-analyzeduration','200000','-fflags', '+genpts+discardcorrupt+igndts+fastseek', '-err_detect', 'ignore_err'];
        if (seekTime > 10) {
          // Fast keyframe seek before input, then precise seek after
          inputOptions.push('-ss', String(Math.max(0, seekTime - 5)));
        } else if (seekTime > 0) {
          inputOptions.push('-ss', String(seekTime));
        }

        const outputSeek = seekTime > 10 ? 5 : 0;
        let videoCodec = 'copy', videoOptions = [], scaleFilter = null;
        if (forceEncode || qualityTier) {
          if (!softwareFallback && encoder.includes('amf')) {
            videoCodec = encoder;
            videoOptions = ['-usage','transcoding','-quality','balanced','-rc','cqp','-qp_i','22','-qp_p','24'];
            if (qualityTier) scaleFilter = qualityTier.scale;
          } else if (!softwareFallback && encoder.includes('nvenc')) {
            videoCodec = encoder; videoOptions = ['-preset','p1','-tune','ull','-rc','vbr','-cq','23','-b:v','0','-zerolatency','1'];
            if (qualityTier) scaleFilter = qualityTier.scale;
          } else if (!softwareFallback && encoder.includes('qsv')) {
            videoCodec = encoder; videoOptions = ['-preset','veryfast','-global_quality','23','-look_ahead','0'];
            if (qualityTier) scaleFilter = qualityTier.scale;
          } else if (!softwareFallback && encoder.includes('videotoolbox')) {
            videoCodec = encoder; videoOptions = ['-q:v','65'];
            if (qualityTier) scaleFilter = qualityTier.scale;
          } else {
            videoCodec = 'libx264';
            videoOptions = ['-preset','ultrafast','-tune','zerolatency','-crf', String(qualityTier?.crf || 23)];
            if (qualityTier) scaleFilter = qualityTier.scale;
          }
        }

        // Direct-stream fallback must share the same encoder budget as VOD
        // HLS.  Otherwise a few retrying browser streams can consume the GPU
        // StreamForge keeps ready for a live channel.
        if (videoCodec !== 'copy' && !playbackClaim && playbackCoordinator) {
          const claim = playbackCoordinator.acquire({
            key: `direct:${sessionId}`,
            kind: 'direct-stream',
            priority: 'interactive',
            requiresEncoder: true,
          });
          if (!claim.ok) {
            cleanup(false);
            return playbackError(res, Object.assign(new Error(claim.reason), {
              code: claim.code || 'PLAYBACK_CAPACITY', status: 503,
            }));
          }
          playbackClaim = claim;
          if (videoCodec.includes('nvenc') && Number.isInteger(claim.gpuId)) {
            videoOptions = ['-gpu', String(claim.gpuId), ...videoOptions];
          }
        }

        // Multichannel downmix: triggered by known codec OR channel count > 2
        const isMultichannel = probeChannels > 2 ||
          (probeAudioCodec && ['ac3','dts','truehd','eac3','dts-hd','dts-x','atmos'].some(c => probeAudioCodec.toLowerCase().includes(c)));
        const audioFilter = isMultichannel
          ? 'pan=stereo|c0=0.5*c0+0.707*c2+0.707*c4|c1=0.5*c1+0.707*c2+0.707*c5'
          : null;

        // For 10-bit source with software encode, add proper pixel format conversion
        const pixFmt = (probeBits >= 10 && videoCodec === 'libx264') ? 'yuv420p' : 'yuv420p';

        const outputOptions = [
          '-f mp4', '-movflags frag_keyframe+delay_moov+default_base_moof',
          '-max_muxing_queue_size 9999', '-map 0:v:0', `-map 0:a:${audioTrack}?`,
          '-avoid_negative_ts make_zero', '-max_interleave_delta', '500000000',
          ...(audioFilter ? ['-af', audioFilter] : []),
          '-ac', '2', '-ar', '48000', '-b:a', '192k',
        ];
        if (videoCodec !== 'copy') outputOptions.push('-pix_fmt', pixFmt, '-threads', '0', '-vsync', 'cfr');
        if (scaleFilter) outputOptions.push(`-vf scale=${scaleFilter}`);
        if (subtitle && subtitle !== '0') {
          const subIdx = parseInt(subtitle)||0;
          if (scaleFilter) { const idx = outputOptions.findIndex(o=>o.startsWith('-vf')); if (idx>=0) outputOptions[idx] = `-vf scale=${scaleFilter},subtitles='${filePath}':si=${subIdx}`; }
          else outputOptions.push(`-vf subtitles='${filePath}':si=${subIdx}`);
        }

        try {
          const workAheadMB    = parseInt(config.transcoding?.workAheadMB || '8', 10) || 8;
          const workAheadBytes = workAheadMB * 1024 * 1024;

          const chunkQueue = [];
          let queuedBytes  = 0;
          let ffmpegDone   = false;
          let ffmpegPaused = false;

          // Stall watchdog — if no data flows for 30s, end response so player can retry
          let lastDataAt = Date.now();
          const stallTimer = setInterval(() => {
            if (clientClosed || res.writableEnded) { clearInterval(stallTimer); return; }
            if (!ffmpegDone && Date.now() - lastDataAt > 15000) {
              clearInterval(stallTimer);
              console.warn(`[Transcode] Stall detected (30s no data) — ending stream for retry: ${path.basename(filePath)}`);
              try { ffmpegCmd?.kill('SIGKILL'); } catch {}
              if (!res.writableEnded) res.end();
            }
          }, 5000);

          function pumpToRes() {
            while (chunkQueue.length > 0) {
              if (clientClosed || res.writableEnded) { clearInterval(stallTimer); return; }
              const chunk = chunkQueue.shift();
              queuedBytes -= chunk.length;
              lastDataAt = Date.now();
              if (ffmpegPaused && queuedBytes < workAheadBytes / 2) {
                outStream.resume();
                ffmpegPaused = false;
              }
              if (!res.write(chunk)) return;
            }
            if (ffmpegDone && !res.writableEnded) { clearInterval(stallTimer); res.end(); }
          }

          ffmpegCmd = ffmpeg(filePath)
            .inputOptions(inputOptions)
            .videoCodec(videoCodec)
            .audioCodec('aac')
            .outputOptions([...outputOptions, ...videoOptions])
            .on('start', cmd => {
              _activeSessions.set(sessionId, { ffmpegCmd, filePath, startTime: Date.now(), bufferedSeconds: 0 });
              console.log(`[FFmpeg] ${path.basename(filePath)} cmd: ${cmd}`);
            })
            .on('progress', prog => {
              if (prog.timemark) {
                const p = prog.timemark.split(':');
                const secs = parseFloat(p[0]||0)*3600 + parseFloat(p[1]||0)*60 + parseFloat(p[2]||0);
                const sess = _activeSessions.get(sessionId);
                if (sess) sess.bufferedSeconds = secs + seekTime;
                lastDataAt = Date.now();
              }
            })
            .on('error', (err) => {
              clearInterval(stallTimer);
              if (clientClosed) return;
              const errMsg = err.message || '';
              if (!forceEncode && retryCount === 0 && /codec|muxer|copy|Invalid/i.test(errMsg)) {
                retryCount++; ffmpegCmd = null;
                console.log(`[Transcode] Copy failed, retrying with encode`);
                return tryTranscode(true);
              }
              if (forceEncode && retryCount === 0 && !softwareFallback &&
                  /amf|nvenc|qsv|encode|encoder/i.test(errMsg)) {
                retryCount++; ffmpegCmd = null; softwareFallback = true;
                console.log(`[Transcode] GPU encoder failed, retrying with libx264: ${errMsg.slice(0,80)}`);
                return tryTranscode(true);
              }
              console.error('[Transcode] Error:', errMsg.slice(0,200));
              cleanup(false);
              if (!res.writableEnded) res.end();
            })
            .on('end', () => {
              clearInterval(stallTimer);
              cleanup(false);
              ffmpegDone = true;
              pumpToRes();
            });

          const bufferStream = new PassThrough({ highWaterMark: workAheadBytes });
          const outStream    = ffmpegCmd.pipe(bufferStream);

          outStream.on('data', chunk => {
            if (firstChunk) { firstChunk = false; console.log(`[Transcode] First chunk in ${Date.now()-streamStart}ms: ${path.basename(filePath)}`); }
            if (clientClosed || res.writableEnded) return;
            lastDataAt = Date.now();
            chunkQueue.push(chunk);
            queuedBytes += chunk.length;
            if (!ffmpegPaused && queuedBytes >= workAheadBytes) {
              outStream.pause();
              ffmpegPaused = true;
            }
            pumpToRes();
          });

          res.on('drain', pumpToRes);
          outStream.on('end',   () => { ffmpegDone = true; pumpToRes(); });
          outStream.on('error', () => {
            clearInterval(stallTimer);
            cleanup(false);
            if (!res.writableEnded) res.end();
          });
        } catch(err) { console.error('[Transcode] Setup error:', err.message); if (!res.writableEnded) res.end(); }
      };

      tryTranscode(videoNeedsDecode); // force encode only if video codec needs decoding (e.g. hevc → h264_amf)

    } else {
      // Direct file streaming
      const isJbod1 = filePath.includes('jbod1');
      const HDD_BUFFER = isJbod1 ? 8*1024*1024 : 16*1024*1024; // larger buffers for NAS reads
      let fileSize = 0;
      try { fileSize = fs.statSync(filePath).size; } catch {}

      const mimeType = ext === '.webm' ? 'video/webm' : ext === '.mkv' ? 'video/x-matroska' : ext === '.avi' ? 'video/x-msvideo' : ext === '.mov' ? 'video/quicktime' : 'video/mp4';

      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'no-cache');

      const pool = acquirePoolSlot(filePath);
      res.on('close', () => releasePoolSlot(pool));
      res.on('finish', () => releasePoolSlot(pool));

      const range = req.headers.range;
      if (range && fileSize > 0) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10) || 0;
        const requestedEnd = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const end = Math.min(requestedEnd, fileSize - 1);
        res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${fileSize}`, 'Content-Length': end-start+1 });
        const stream = fs.createReadStream(filePath, { start, end, highWaterMark: HDD_BUFFER });
        stream.on('data', chunk => { if (res.write(chunk) === false) stream.pause(); });
        res.on('drain', () => stream.resume());
        stream.on('end', () => res.end());
        stream.on('error', err => { console.error('[Stream] Read error:', err.message); if (!res.writableEnded) res.end(); });
        req.on('close', () => stream.destroy());
      } else {
        if (fileSize > 0) res.setHeader('Content-Length', fileSize);
        const stream = fs.createReadStream(filePath, { highWaterMark: HDD_BUFFER });
        stream.on('data', chunk => { if (res.write(chunk) === false) stream.pause(); });
        res.on('drain', () => stream.resume());
        stream.on('end', () => res.end());
        stream.on('error', () => { if (!res.writableEnded) res.end(); });
        req.on('close', () => stream.destroy());
      }
    }
  });

  // Active streams status
  router.get('/streams', async (req, res) => {
    const filterPath = req.query.path || null;
    const sessions = [..._activeSessions.entries()]
      .filter(([, s]) => !filterPath || s.filePath === filterPath)
      .map(([id, s]) => ({
        sessionId: id,
        filePath: s.filePath,
        fileName: path.basename(s.filePath||''),
        durationMs: Date.now() - s.startTime,
        bufferedSeconds: s.bufferedSeconds || 0,
      }));
    res.json({ active: sessions.length, sessions });
  });

  // ── Live stream HLS buffer ────────────────────────────────────────────────
  // IPTV streams need a buffer to absorb network jitter from providers.
  // We transcode to HLS segments so the client always has 10 × 4s = 40s pre-buffered.
  // ── Live stream proxy (fMP4 pipe — no HLS.js needed) ─────────────────────
  const _liveProxies = new Map(); // sessionId → { proc, clients, url }

  router.delete('/stream/live/:sessionId', (req, res) => {
    const sess = _liveProxies.get(req.params.sessionId);
    if (sess) {
      try { sess.proc.kill('SIGKILL'); } catch {}
      _liveProxies.delete(req.params.sessionId);
      console.log('[LiveProxy] Killed:', req.params.sessionId);
    }
    res.json({ ok: true });
  });

  // Streaming fMP4 proxy — one FFmpeg process per client connection
  router.get('/stream/live/proxy', (req, res) => {
    const { url } = req.query;
    if (!url) return res.status(400).json({ error: 'url required' });
    // Security: ffmpeg accepts file://, rtmp:// etc. — only allow http(s) (SSRF/file-read)
    if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'url must be http(s)' });

    const { spawn } = require('child_process');
    const ffmpegBin = '/usr/bin/ffmpeg';
    const encoder = getEncoder ? getEncoder() : 'libx264';
    const sessionId = require('crypto').randomBytes(8).toString('hex');

    const vcodec = encoder.includes('amf')   ? 'h264_amf'
                 : encoder.includes('nvenc') ? 'h264_nvenc'
                 : 'libx264';

    const args = [
      // Fast stream open — don't waste time analyzing the live source
      '-probesize', '500000',
      '-analyzeduration', '500000',
      '-user_agent', 'Mozilla/5.0',
      '-fflags', '+genpts+discardcorrupt+nobuffer',
      '-flags', 'low_delay',
      '-err_detect', 'ignore_err',
      '-rtbufsize', '8M',
      '-i', url,
      '-map', '0:v:0', '-map', '0:a:0?',
      '-vcodec', vcodec,
    ];
    if (encoder.includes('amf'))        args.push('-quality', 'speed', '-rc', 'cbr', '-b:v', '4M');
    else if (encoder.includes('nvenc')) args.push('-preset', 'p2', '-b:v', '4M');
    else                                args.push('-preset', 'ultrafast', '-crf', '23');

    args.push(
      '-g', '60', '-keyint_min', '60', '-sc_threshold', '0',
      '-acodec', 'aac', '-b:a', '192k', '-ac', '2',
      '-avoid_negative_ts', 'make_zero',
      '-max_interleave_delta', '0',
      '-f', 'mp4',
      // delay_moov writes the moov atom once upfront — fixes Chromium stalling every fragment
      // empty_moov was the root cause of 1-3 second buffering cycles
      '-movflags', 'frag_keyframe+delay_moov+default_base_moof',
      '-frag_duration', '2000000',  // 2-second fragments — smooth without adding lag
      'pipe:1'
    );

    const proc = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    _liveProxies.set(sessionId, { proc, url });

    proc.stderr.on('data', d => {
      const line = d.toString().trim().split('\n').pop();
      if (line && !line.startsWith('frame=')) console.log('[LiveProxy]', line.slice(0, 120));
    });
    proc.on('error', err => console.error('[LiveProxy] spawn error:', err.message));

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Live-Session', sessionId);
    proc.stdout.pipe(res);

    req.on('close', () => {
      try { proc.kill('SIGKILL'); } catch {}
      _liveProxies.delete(sessionId);
      console.log('[LiveProxy] Client disconnected:', sessionId);
    });
    proc.on('exit', (code) => {
      _liveProxies.delete(sessionId);
      if (!res.writableEnded) res.end();
      if (code && code !== 255) console.warn('[LiveProxy] FFmpeg exit', code, url.slice(0, 60));
    });
  });

  return router;
};
