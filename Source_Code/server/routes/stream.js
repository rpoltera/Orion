'use strict';
/**
 * Orion Stream Routes
 * /api/stream, /api/hls/*, /api/progress/*, /api/subtitles/*
 */

const { FFMPEG, dataPath } = require('../platform');
const express = require('express');
const path    = require('path');
const fs      = require('fs');
const https   = require('https');
const ffmpeg  = require('fluent-ffmpeg');
const { PassThrough } = require('stream');
const { SeriesNames } = require('../services/series-names');
const { castAndCrew } = require('../services/cast-list');
const { liveInput } = require('../services/live-input');
const { WatchHistory } = require('../services/watch-history');
const { bestQuality, browserChoices, chosenQuality, isSendable, keepsSound, qualityChoices, tvFrom, ORDINARY_TV } = require('../services/playback-plan');
const { inOrder, inChanceOrder, episodeAfter } = require('../services/next-episode');
const { pictureStart } = require('../services/subtitle-files');
const { ArtColors } = require('../services/art-colors');
const { movieDetails, episodeDetails, showDetails, addStories, ...titleWords } = require('../services/title-details');
const { FolderArtwork } = require('../services/folder-artwork');
const { episodeInfo, nameInFile } = require('../services/episode-info');
const { NfoNetworks } = require('../services/nfo-networks');
const { showKey } = require('../services/watchlist');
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
const SUBTITLE_WAIT = 5000; // for ones found online; what takes longer is there next time
const SHUFFLED = 100; // episodes a TV gets at a time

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

module.exports = function streamRoutes({ db, io, saveDB, HLS, OrionDB, getConfig, getEncoder, playbackCoordinator, leadIn, mediaFacts, mediaPaths, audioTracks, movieScenes, seekPictures, playerExtras, watchlist, episodeWords, subtitleFiles, addedSubtitles }) {
  const router = express.Router();

  const HLS_QUALITIES = new Set(['4k', '1080p', '720p', '480p', '360p', 'source', 'original']);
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
    const token = clientToken(req);
    const session = orionAuth.lookup(token);
    if (!session) {
      res.status(401).json({ error: 'Sign in on Orion before using the Roku player.', code: 'ROKU_SIGN_IN_REQUIRED' });
      return null;
    }
    const user = (db.users || []).find(entry => entry.id === session.userId);
    if (!user) {
      res.status(401).json({ error: 'This Orion profile no longer exists.', code: 'ROKU_PROFILE_MISSING' });
      return null;
    }
    orionAuth.keepSignedIn(token);
    return { user, access: resolveAccess(db, user) };
  }

  function recordVisibleToUser(record, user, access) {
    if (!record) return false;
    if (record.type === 'custom') return customLibraryVisibleToUser(record.library, user, access, db);
    return itemVisibleToUser(db, record.item, record.type, user, access);
  }

  const seriesNames = new SeriesNames(() => db.tvShows);
  const seriesOf = item => seriesNames.of(item);
  const mediaPathOf = item => String(item?.filePath || item?.path || item?.mediaPath || item?.file || '');
  const artworkFolders = item => FolderArtwork.foldersOf(mediaPathOf(item));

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

  // Some saved artwork addresses point at the server's own "localhost", which a TV cannot reach.
  const reachableImage = value => String(value || '').replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?=\/api\/)/i, '');

  /** Address of the title's own logo, or ''. */
  function logoOf(item) {
    const logo = folderArtwork.findLogo(mediaPathOf(item));
    return logo && `/api/localimage?path=${encodeURIComponent(logo)}`;
  }

  function safeImage(item) {
    // From memory: reading the folders here, one per card, froze the server (see services/folder-artwork.js).
    if (folderArtwork.find(mediaPathOf(item)) && item?.id !== undefined && item?.id !== null) {
      return `/api/roku/artwork/${encodeURIComponent(String(item.id))}?v=5`;
    }
    const supplied = item?.thumbnail || item?.poster || item?.backdrop || item?.logo || '';
    const value = reachableImage(supplied);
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
    // Orion's list often holds only the show's name; the file's name has the episode's.
    return code + (item?.episodeTitle || nameInFile(String(item?.filePath || '')) || item?.title || 'Episode');
  }

  function cardFor(record, kind = null, section = '') {
    const item = record.item || record;
    const itemKind = kind || (record.type === 'music' ? 'music' : 'video');
    const isEpisode = record.type === 'tvShows';
    return {
      id: String(item.id || ''),
      title: isEpisode ? displayEpisodeTitle(item) : (item.title || item.name || 'Untitled'),
      subtitle: isEpisode ? (seriesOf(item)) : (item.artist || item.year || item.group || ''),
      thumbnail: safeImage(item),
      backdrop: item.backdrop || '',
      description: safeDescription(item),
      year: item.year || null,
      rating: item.contentRating || '',
      kind: itemKind,
      section,
      showName: seriesOf(item),
      customLibraryId: record.library?.id || '',
    };
  }

  function showCards(episodes, section = 'tvShows') {
    const groups = new Map();
    for (const episode of episodes || []) {
      const name = String(seriesOf(episode) || episode.title || 'Unknown Show').trim();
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
        section,
      };
    }).sort((a, b) => a.title.localeCompare(b.title));
  }

  // A seasonal collection is about certain episodes; the others name each show by any one of its episodes.
  const isSeasonal = collection => collection?.generatedBy === 'seasonal-holidays';

  const seasonOf = item => Number(item.seasonNum || item.season || 0);
  const seasonName = number => (number ? `Season ${number}` : 'Specials');

  /** One card per season, in order, specials last. */
  function seasonCards(showName, episodes, section) {
    const seasons = new Map();
    for (const episode of episodes) {
      const number = seasonOf(episode);
      if (!seasons.has(number)) seasons.set(number, []);
      seasons.get(number).push(episode);
    }
    return [...seasons].sort(([a], [b]) => (a || Infinity) - (b || Infinity)).map(([number, entries]) => ({
      ...cardFor({ item: entries[0], type: 'tvShows' }, 'season', section),
      ...showDetails(entries[0], showName, seasonName(number)), artColor: artColors.of(entries[0].backdrop), logo: logoOf(entries[0]),
      id: `season:${showName}:${number}`, title: seasonName(number), cardLabel: seasonName(number),
      subtitle: `${entries.length} episode${entries.length === 1 ? '' : 's'}`, showName, season: String(number),
    }));
  }

  /** An episode's card, saying which one it is: they all share the show's poster. */
  function episodeCard(item, seen) {
    const number = item.episodeNum || item.episode;
    return {
      ...cardFor({ item, type: 'tvShows' }, 'video', 'tvShows'),
      ...episodeDetails(item, seen, seriesOf(item)), artColor: artColors.of(item.backdrop), logo: logoOf(item),
      progress: Math.round(Number(seen?.resumePct || 0)),
      cardLabel: number ? `Episode ${number}` : '',
    };
  }

  /** A collection's cards: TV as series, never as single episodes. */
  function collectionItemCards(collection, records) {
    const section = `collection:${collection.id}`;
    const isTv = record => record.type === 'tvShows';
    return [
      ...showCards(records.filter(isTv).map(record => record.item), isSeasonal(collection) ? section : 'tvShows'),
      ...records.filter(record => !isTv(record)).map(record => cardFor(record, record.type === 'music' ? 'music' : 'video', section)),
    ];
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



  // Studio names from the info files, read in the background (never inside a request: see services/nfo-networks.js).
  const nfoNetworks = new NfoNetworks({
    file: dataPath('nfo-networks.json'),
    log: message => console.log(`[Networks] ${message}`),
  });
  const refreshNfoNetworks = () => nfoNetworks
    .refresh([...(db.movies || []), ...(db.tvShows || [])].map(item => item.filePath))
    .then(({ folders, changed }) => console.log(`[Networks] info files checked: ${folders} folders, ${changed} changed`))
    .catch(error => console.error(`[Networks] info files not checked: ${error.message}`));
  // Posters beside the media, known in advance in the same way.
  const folderArtwork = new FolderArtwork({
    file: dataPath('folder-artwork.json'),
    log: message => console.log(`[Artwork] ${message}`),
  });
  const refreshFolderArtwork = () => folderArtwork
    .refresh([...standardTypes.flatMap(type => db[type] || []), ...customRecords().map(record => record.item)].map(mediaPathOf))
    .then(({ folders, changed }) => console.log(`[Artwork] picture folders checked: ${folders}, ${changed} changed`))
    .catch(error => console.error(`[Artwork] picture folders not checked: ${error.message}`));
  const refreshFolders = () => refreshFolderArtwork().then(refreshNfoNetworks);
  nfoNetworks.load();
  folderArtwork.load();
  const artColors = ArtColors.shared();
  setTimeout(refreshFolders, 5 * 60 * 1000).unref();             // after the channels have settled
  setInterval(refreshFolders, 6 * 60 * 60 * 1000).unref();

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
    for (const name of nfoNetworks.names(mediaPath)) {
      if (!names.some(existing => existing.toLowerCase() === name.toLowerCase())) names.push(name);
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
    audioTrack = null,             // nothing picked: the English one
    seekTime = 0,
    volumeLeveling = false,
    tenBit = false,
    keepSound = false,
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
    const audio = await audioTracks.choose(item.filePath, audioTrack);
    const sessionId = await HLS.beginSession(
      item.filePath,
      selectedQuality,
      audio.index,
      Math.max(0, Number.parseFloat(seekTime) || 0),
      item.videoCodec || null,
      (audio.index > 0 && audio.codec) || item.audioCodec || null,
      volumeLeveling === true,
      tenBit === true,
      keepSound === true,
    );
    return {
      sessionId,
      audioTrack: audio.index,
      audioTracks: audio.tracks.map(({ index, label }) => ({ index, label })),
      quality: selectedQuality,
      playlistUrl: `/api/hls/${sessionId}/index.m3u8`,
    };
  }

  /** Direct play of a kind of picture no stream can carry: say so at once instead of trying for half a minute. */
  function checkSendable({ picture }, quality) {
    if (quality !== 'original' || !picture || isSendable(picture)) return;
    const error = new Error(`This file can only be played converted: ${picture.label}. Direct play is not possible for it.`);
    Object.assign(error, { status: 422, code: 'DIRECT_PLAY_IMPOSSIBLE' });
    throw error;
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
  const watchHistory = new WatchHistory({
    db,
    file: dataPath('watch-history.json'),
    log: message => console.error(`[History] ${message}`),
  });
  watchHistory.load();

  /** Notes how far someone is in a movie or episode. watched: true or false when the viewer said so themselves. */
  function recordProgress(item, userId, { position, duration, watched }) {
    item.progress = position || 0;
    item.progressDuration = duration || 0;
    item.lastWatched = new Date().toISOString();
    if (duration > 0) item.resumePct = Math.round((position / duration) * 100);

    if (!db.watchHistory) db.watchHistory = {};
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
    } else if (watched === false) {
      item.watched = false;
      item.resumePct = histEntry.resumePct = 0;
      histEntry.playCount = 0;
    }
    db.watchHistory[userId][item.id] = histEntry;
    const type = db.movies.includes(item) ? 'movies' : 'tvShows';
    OrionDB.markDirty(type);
    saveDB(false, type);
    watchHistory.changed();
  }

  router.post('/progress/:mediaId', (req, res) => {
    const { position, duration, watched } = req.body;
    const allItems = [...db.movies, ...db.tvShows, ...(db.musicVideos||[])];
    const item = allItems.find(i => i.id === req.params.mediaId);
    if (!item) return res.status(404).json({ error: 'Not found' });
    recordProgress(item, req.headers['x-user-id'] || req.query.userId || 'default', { position, duration, watched: watched || undefined });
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

  // The qualities the web player offers for a title, and a piece of nothing it measures its connection with.
  router.get('/playback/choices/:mediaId', async (req, res) => {
    const item = findVideoItem(req.params.mediaId);
    if (!item?.filePath) return res.status(404).json({ error: 'Media not found' });
    res.set('Cache-Control', 'no-store').json(browserChoices(await mediaFacts.of(item.filePath), path.extname(item.filePath).toLowerCase()));
  });
  const speedSample = Buffer.alloc(6 << 20);
  router.get('/playback/speed', (_, res) => {
    res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'identity' }).send(speedSample);
  });

  router.post('/playback/start', async (req, res) => {
    const item = findVideoItem(req.body?.mediaId);
    if (!item) return res.status(404).json({ error: 'Media not found' });
    try {
      void addedSubtitles.prepare(item).catch(error => console.warn('[Subtitles]', error.message));
      const facts = await mediaFacts.of(item.filePath);
      checkSendable(facts, req.body?.quality);
      const playback = await startLibraryHls(item, { ...req.body, keepSound: false, tenBit: Boolean(facts.picture?.deep) });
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
    const { filePath, mediaId, quality='source', audioTrack=null, seekTime=0, videoCodec=null, audioCodec=null } = req.body;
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
    if (!mediaPaths.isPlayable(filePath)) return res.status(403).json({ error: 'Path not allowed' });
    try {
      let vCodec = videoCodec, aCodec = audioCodec;
      if (!vCodec || !aCodec) {
        const item = [...db.movies, ...db.tvShows].find(m => m.filePath === filePath);
        if (item) { vCodec = vCodec||item.videoCodec||null; aCodec = aCodec||item.audioCodec||null; }
      }
      const audio = await audioTracks.choose(filePath, audioTrack);
      if (audio.index > 0 && audio.codec) aCodec = audio.codec;
      const sessionId = await HLS.beginSession(filePath, quality, audio.index, seekTime, vCodec, aCodec);
      res.json({ ok: true, sessionId, audioTrack: audio.index, playlistUrl: `/api/hls/${sessionId}/index.m3u8`, ready: false, qualities: Object.keys(HLS.QUALITY_TIERS||QUALITY_TIERS) });
    } catch(e) { return playbackError(res, e); }
  });

  router.get('/hls/status', (_, res) => res.json(HLS.getStatus()));

  router.get('/hls/:sessionId/index.m3u8', (req, res) => {
    const playlist = HLS.getPlaylist(req.params.sessionId);
    if (!playlist) return res.status(404).send('Session not found');
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(leadIn.insert(playlist, req.query));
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
    const opening = leadIn.segment(segment);
    if (opening) HLS.getPlaylist(sessionId);      // keeps the movie behind it going
    const segPath = opening || HLS.getSegment(sessionId, segment);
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
    const cacheDir = path.join(require('../services/artwork-cache').CACHE_DIR, 'roku');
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
    const imagePath = await folderArtwork.locate(mediaPathOf(record.item)) || suppliedLocalArtwork(record.item);
    if (!imagePath || !/\.(jpe?g|png|webp)$/i.test(imagePath)) return res.status(404).end();
    try {
      if (!fs.statSync(imagePath).isFile()) return res.status(404).end();
    } catch {
      return res.status(404).end();
    }
    try {
      const convertedPath = await rokuCompatibleArtwork(imagePath);
      res.type('image/jpeg');
      res.set('Cache-Control', 'private, max-age=604800, stale-while-revalidate=2592000');
      return res.sendFile(path.resolve(convertedPath), { cacheControl: false, dotfiles: 'allow' });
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
    ['watchlist', 'Watchlist'],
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

  /** What each shelf holds, by name, for the given records. */
  function shelfItems({ user, config, settings, movies, tvEpisodes, collections }) {
    const now = Date.now();
    const day = 86400000;
    const toVideos = records => records.slice(0, 48).map(record =>
      cardFor(record, 'video', record.type));
    const newestShows = episodes => {
      const shows = new Map();
      for (const { item } of episodes) {
        const title = seriesOf(item);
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
    return {
      continueWatching() {
        const history = db.watchHistory?.[user.id] || {};
        const weeks = Number(settings.continueWatchingWeeks || settings.continueWatchingWindow) || 16;
        const cutoff = now - weeks * 7 * day;
        const limit = Math.min(48, Math.max(1, Number(settings.continueWatchingMax) || 40));
        const series = new Set();
        const firstOfSeries = ({ item, type }) => {
          if (type !== 'tvShows') return true;
          const name = seriesOf(item);
          return !series.has(name) && Boolean(series.add(name));
        };
        return toVideos([...movies, ...tvEpisodes].filter(({ item }) => {
          const progress = history[item.id];
          return progress && Number(progress.position) > 30 && Date.parse(progress.lastWatched) >= cutoff &&
            Number(progress.resumePct || 0) < (Number(settings.watchedThreshold) || 90);
        }).sort((left, right) => Date.parse(history[right.item.id].lastWatched) -
          Date.parse(history[left.item.id].lastWatched)).filter(firstOfSeries).slice(0, limit))
          .map(card => ({
            ...card, progress: Math.round(Number(history[card.id]?.resumePct || 0)),
            ...(card.showName && { title: card.showName, subtitle: card.title }),
          }));
      },
      watchlist() {
        const keys = watchlist.keys(user.id);
        if (!keys.length) return [];
        const wanted = new Set(keys);
        const cards = new Map(movies.filter(({ item }) => wanted.has(String(item.id)))
          .map(record => [String(record.item.id), cardFor(record, 'video', record.type)]));
        const episodes = tvEpisodes.filter(({ item }) => wanted.has(showKey(seriesOf(item))));
        for (const card of newestShows(episodes)) cards.set(card.id, card);
        return keys.map(key => cards.get(key)).filter(Boolean).slice(0, 48);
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
            const members = collection.mediaIds.map(mediaId => records.get(String(mediaId))).filter(Boolean);
            const items = type === 'tvShows'
              ? collectionItemCards(collection, members).slice(0, 48)
              : toVideos(members);
            const section = `collection:${id}`;
            return items.length ? [{ id: section, title: collection.name || 'Untitled Collection', section, items }] : [];
          });
        });
      },
      collections() {
        return collections.filter(collection => collection.type !== 'holiday').slice(0, 48).map(collectionCard);
      },
      recentMovies() {
        const added = ({ item }) => Date.parse(item.addedAt) || 0;
        return toVideos([...movies].sort((a, b) => added(b) - added(a)));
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
      newestReleases() {
        const thisYear = new Date(now).getFullYear();
        return toVideos(movies.filter(({ item }) => Number(item.year) >= thisYear - 1 && Number(item.year) <= thisYear)
          .sort((a, b) => b.item.year - a.item.year || Date.parse(b.item.addedAt) - Date.parse(a.item.addedAt)));
      },
      newShows() {
        const begun = new Map();
        for (const { item } of tvEpisodes) {
          const name = seriesOf(item), added = Date.parse(item.addedAt) || 0;
          if (!(begun.get(name) <= added)) begun.set(name, added);
        }
        const first = name => begun.get(seriesOf(name.item));
        return newestShows([...tvEpisodes].sort((a, b) => first(b) - first(a)));
      },
      topRatedMovies() {
        return toVideos(movies.filter(({ item }) => item.voteCount >= 500 && item.rating >= 7).sort((a, b) => b.item.rating - a.item.rating));
      },
      topRatedShows() {
        return newestShows(tvEpisodes.filter(({ item }) => item.voteCount >= 200 && item.rating >= 8).sort((a, b) => b.item.rating - a.item.rating));
      },
      recommendedShows() {
        return newestShows(sharedPicks('tv', tvEpisodes).slice(0, 14));
      },
    };
  }

  function configuredHomeRows({ user, config, settings, movies, tvEpisodes, rows, collections }) {
    const sectionById = new Map(homeSections.map(section => [section[0], section]));
    const ordered = [];
    for (const saved of Array.isArray(config.homeLayout) ? config.homeLayout : []) {
      const section = sectionById.get(saved?.id);
      if (!section) continue;
      sectionById.delete(saved.id);
      ordered.push({ section, visible: saved.visible !== false });
    }
    // Shelves that came later than a saved layout go right behind Continue Watching.
    const later = ['watchlist', 'holidayCollections'].map(id => sectionById.get(id)).filter(Boolean);
    if (later.length && ordered.length) {
      const after = ordered.findIndex(entry => entry.section[0] === 'continueWatching') + 1;
      ordered.splice(after, 0, ...later.map(section => ({ section, visible: true })));
      later.forEach(([id]) => sectionById.delete(id));
    }
    for (const section of sectionById.values()) ordered.push({ section, visible: true });

    const rowsById = new Map(rows.map(row => [row.id, row.items]));
    const getItems = shelfItems({ user, config, settings, movies, tvEpisodes, collections });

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
      thumbnail: reachableImage(collection.thumbnail || collection.poster), kind: 'collection',
      section: `collection:${collection.id}`,
    };
  }

  // The rows of the TV and Movie pages. holidayCollections stands for one row per season of the year.
  const libraryRowsFor = {
    movies: [
      ['Continue Watching', 'continueWatching'], ['Recently Released Movies', 'newestReleases'], ['Recently Added Movies', 'recentMovies'],
      ['', 'holidayCollections'], ['Recommended Movies', 'recommendedMovies'], ['Top Rated', 'topRatedMovies'],
    ],
    tvShows: [
      ['Continue Watching', 'continueWatching'], ['Recently Added Episodes', 'newEpisodes'], ['New Shows', 'newShows'],
      ['', 'holidayCollections'], ['Recommended Shows', 'recommendedShows'], ['Top Rated', 'topRatedShows'],
    ],
  };

  /** Gives cards the words and the page colour a banner shows for them. records: what this viewer may see. */
  function bannerDetails(records, user) {
    const byId = new Map(), newestOf = new Map();
    for (const record of records) {
      const { item, type } = record;
      byId.set(String(item.id), record);
      if (type !== 'tvShows') continue;
      const name = seriesOf(item), known = newestOf.get(name);
      if (!known || Date.parse(item.addedAt) > Date.parse(known.addedAt)) newestOf.set(name, item);
    }
    const history = db.watchHistory?.[user.id] || {};
    const itemOf = card => (card.kind === 'show' ? newestOf.get(String(card.showName).trim()) : byId.get(card.id)?.item);
    const wordsOf = (card, item, shelf) => {
      if (card.kind === 'show') return showDetails(item, card.showName, shelf === 'newEpisodes' ? `New: ${displayEpisodeTitle(item)}` : '');
      return (byId.get(card.id).type === 'tvShows' ? episodeDetails : movieDetails)(item, history[card.id], seriesOf(item));
    };
    const onRow = async ({ id, title, section, items }) => {
      const cards = items.map(card => {
        const item = itemOf(card);
        return item ? { ...card, ...wordsOf(card, item, id), artColor: artColors.of(card.backdrop), logo: logoOf(item) } : card;
      });
      const isEpisode = card => byId.get(card.id)?.type === 'tvShows';
      if (id === 'continueWatching') await addStories(cards.filter(isEpisode), itemOf);
      return { id, title, section, items: cards };
    };
    return rows => Promise.all(rows.map(onRow));
  }

  router.get('/roku/library', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const { user, access } = identity;
    const type = String(req.query.type || '');
    if (!libraryRowsFor[type]) return res.status(400).json({ error: 'type must be movies or tvShows' });
    const records = (db[type] || []).map(item => ({ item, type })).filter(record => recordVisibleToUser(record, user, access));
    const config = getConfig() || {};
    const shelves = shelfItems({
      user, config, settings: { ...config.settings, ...config.settings?.libSettings },
      movies: type === 'movies' ? records : [], tvEpisodes: type === 'tvShows' ? records : [],
      collections: (db.collections || []).filter(collection => collectionVisibleToUser(collection, user, access)),
    });
    const rows = libraryRowsFor[type].flatMap(([title, shelf]) => {
      const items = shelves[shelf]();
      return shelf === 'holidayCollections' ? items : [{ id: shelf, title, items }];
    }).filter(row => row.items.length);
    res.set('Cache-Control', 'no-store').json({ section: type, rows: await bannerDetails(records, user)(rows) });
  });

  router.get('/roku/catalog', async (req, res) => {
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
      const homeRows = await bannerDetails([...movies, ...tvEpisodes], user)(configuredHomeRows({
        user, config, settings, movies, tvEpisodes, rows: libraryRows, collections: visibleCollections,
      }));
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
          thumbnail: reachableImage(collection.thumbnail || collection.poster), kind: 'collection', section: `collection:${collection.id}`,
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
        thumbnail: reachableImage(collection.thumbnail || collection.poster), kind: 'collection', section: `collection:${collection.id}`,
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
        items = collectionItemCards(collection, (collection.mediaIds || []).map(mediaRecord)
          .filter(record => recordVisibleToUser(record, user, access)));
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
    // First position of each starting letter, for the TV's # A-Z bar.
    const letters = {};
    items.forEach((item, index) => {
      const first = String(item.title || '').normalize('NFD').charAt(0).toUpperCase();
      const letter = /[A-Z]/.test(first) ? first : '#';
      if (!(letter in letters)) letters[letter] = index;
    });
    res.set('Cache-Control', 'no-store').json({ section, page, limit, total, letters, items: items.slice(page * limit, (page + 1) * limit) });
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
    const nums = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, ii: 2, iii: 3, iv: 4 };
    const plain = text => String(text || '').normalize('NFKD').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[a-z]+/g, word => nums[word] || word).replace(/[^a-z0-9]/g, '');
    const wanted = plain(query.replace(/^(play|find|watch|search for) /, '')) || '?';
    const matches = item => [
      item?.title, item?.name, item?.artist, item?.album,
      item?.seriesTitle, item?.showName, item?.episodeTitle,
    ].some(value => value && plain(value).includes(wanted));
    const records = type => (db[type] || []).map(item => ({ item, type }))
      .filter(record => recordVisibleToUser(record, user, access) && matches(record.item));
    const items = [
      ...records('movies').map(record => cardFor(record, 'video', 'movies')),
      ...showCards(records('tvShows').map(record => record.item)),
      ...records('music').map(record => cardFor(record, 'music', 'music')),
      ...records('musicVideos').map(record => cardFor(record, 'video', 'musicVideos')),
      ...(db.collections || [])
        .filter(collection => collectionVisibleToUser(collection, user, access)
          && plain(collection.name).includes(wanted))
        .map(collection => ({
          id: String(collection.id || ''), title: collection.name || 'Untitled Collection',
          subtitle: `${(collection.mediaIds || []).length} title${(collection.mediaIds || []).length === 1 ? '' : 's'}`,
          thumbnail: reachableImage(collection.thumbnail || collection.poster), kind: 'collection', section: `collection:${collection.id}`,
        })),
    ].sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    res.set('Cache-Control', 'no-store').json({ query, total: items.length, items: items.slice(0, 100) });
  });

  const showOf = item => String(seriesOf(item) || item.title || '').trim();

  /** The episodes of one show that this viewer may watch. */
  const episodesOf = (showName, { user, access }) => (db.tvShows || [])
    .filter(item => showOf(item) === showName && recordVisibleToUser({ item, type: 'tvShows' }, user, access));

  function nextUp(record, identity) {
    if (record.type !== 'tvShows') return null;
    const next = episodeAfter(episodesOf(showOf(record.item), identity), record.item, seasonOf);
    if (!next) return null;
    const { title, subheading, facts, backdrop } = episodeCard(next);
    return { id: String(next.id), title, heading: subheading, facts, backdrop };
  }

  router.get('/roku/episodes', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const showName = String(req.query.showName || '').trim();
    if (!showName) return res.status(400).json({ error: 'showName is required' });
    const { user, access } = identity;
    const seasonal = (db.collections || []).find(collection =>
      isSeasonal(collection) && `collection:${collection.id}` === req.query.section);
    const only = seasonal && new Set((seasonal.mediaIds || []).map(String));
    const items = inOrder(episodesOf(showName, identity).filter(item => !only || only.has(String(item.id))), seasonOf);
    // season: 'list' asks for the seasons (a show with only one goes straight to its episodes), a number for that
    // season's episodes; without it every episode is listed.
    const season = String(req.query.season || '');
    const answer = (heading, listing, cards) => res.set('Cache-Control', 'no-store')
      .json({ title: showName, heading, listing, listed: watchlist.has(user.id, showKey(showName)), total: cards.length, items: cards });
    const history = db.watchHistory?.[user.id] || {};
    const answerEpisodes = async (heading, episodes) => {
      const cards = episodes.map(item => episodeCard(item, history[item.id]));
      if (season) await addStories(cards, card => episodes[cards.indexOf(card)]);
      return answer(heading, 'episodes', cards);
    };
    if (season === 'list' && new Set(items.map(seasonOf)).size > 1) {
      return answer(showName, 'seasons', seasonCards(showName, items, seasonal ? req.query.section : 'tvShows'));
    }
    if (/^\d+$/.test(season)) {
      return answerEpisodes(`${showName} · ${seasonName(Number(season))}`, items.filter(item => seasonOf(item) === Number(season)));
    }
    return answerEpisodes(showName, items);
  });

  // ── Watchlist, the same one on the TVs and in the browser ─────────────────────
  /** What a title is kept as: a movie by its id, an episode as its whole show. */
  /** An episode may still be filed under the name of a download; the web page calls its show by that name. */
  const filedKey = item => showKey(String(item.seriesTitle || item.showName || '').trim());
  const watchlistKey = ({ item, type }) => (type === 'tvShows' ? showKey(seriesOf(item)) : String(item.id));

  router.get('/watchlist', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const { user, access } = identity;
    await watchlist.load();
    const keys = watchlist.keys(user.id), wanted = new Set(keys), titles = new Map(), otherNames = new Set();
    const visible = (item, type) => recordVisibleToUser({ item, type }, user, access);
    for (const item of db.movies || []) if (wanted.has(String(item.id)) && visible(item, 'movies')) titles.set(String(item.id), { ...item, type: 'movies' });
    for (const item of db.tvShows || []) {
      const key = showKey(seriesOf(item));
      if (!wanted.has(key)) continue;
      otherNames.add(filedKey(item));
      if (!titles.has(key) && visible(item, 'tvShows')) titles.set(key, { ...item, type: 'tvShows', showName: seriesOf(item) });
    }
    res.set('Cache-Control', 'no-store').json({ keys: [...new Set([...keys, ...otherNames])], items: keys.map(key => titles.get(key)).filter(Boolean) });
  });

  /** key: a movie's or an episode's id, or show:<name>. */
  router.route('/watchlist').put(changeWatchlist).post(changeWatchlist);      // a TV can only post

  async function changeWatchlist(req, res) {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const asked = String(req.body?.key || '');
    const record = mediaRecord(asked);
    const show = !record && (db.tvShows || []).find(item => showKey(seriesOf(item)) === asked || filedKey(item) === asked);
    if (!record && !show) return res.status(404).json({ error: 'Orion does not have this title.' });
    await watchlist.set(identity.user.id, watchlistKey(record || { item: show, type: 'tvShows' }), req.body.wanted === true);
    res.json({ ok: true });
  }

  // ── Skip Intro, the next episode and the pictures while fast-forwarding ───────
  router.get('/next-episode/:mediaId', (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const next = mediaRecord(nextUp(title.record, title)?.id);
    if (next) playerExtras.lookAhead(next);
    res.set('Cache-Control', 'no-store').json({ autoplay: playerExtras.settings().autoplayNext, item: next && { ...next.item, type: next.type } });
  });

  /** A show's episodes in chance order, for Shuffle on a TV. */
  router.get('/shuffle/:showName', (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const episodes = inChanceOrder(episodesOf(req.params.showName, identity).filter(item => item.filePath && seasonOf(item) > 0)).slice(0, SHUFFLED);
    const history = db.watchHistory?.[identity.user.id] || {};
    res.set('Cache-Control', 'no-store').json({ title: req.params.showName, items: episodes.map(item => episodeCard(item, history[item.id])) });
  });

  // ── What the banners and the player say about a title ───────
  const programOf = item => ({ mediaId: item.id, filePath: String(item.filePath || ''), season: item.seasonNum || item.season, episode: item.episodeNum || item.episode });
  const ownWords = item => episodeWords.of(programOf(item));
  const pictureOf = item => episodeWords.pictureOf(programOf(item)).catch(() => '');
  const episodesSeenBy = (name, { user, access }) => {
    const wanted = showKey(name);
    return (db.tvShows || []).filter(item => (showKey(seriesOf(item)) === wanted || filedKey(item) === wanted)
      && recordVisibleToUser({ item, type: 'tvShows' }, user, access));
  };

  router.get('/title-words/season/:name/:season', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const episodes = episodesSeenBy(req.params.name, identity).filter(item => Number(item.seasonNum || item.season || 1) === Number(req.params.season));
    const all = await Promise.all(episodes.map(async item => {
      const [{ name, story }, picture] = await Promise.all([ownWords(item), pictureOf(item)]);
      return [item.id, { name, story, picture, length: titleWords.length(item.runtime) }];
    }));
    res.set('Cache-Control', 'no-store').json(Object.fromEntries(all));
  });

  router.get('/title-words/show/:name', async (req, res) => {
    const identity = requireRokuUser(req, res);
    if (!identity) return;
    const episodes = episodesSeenBy(req.params.name, identity);
    const newest = titleWords.newestOf(episodes);
    if (!newest) return res.status(404).json({ error: 'Orion does not have this show.' });
    const words = titleWords.isNew(newest) ? await ownWords(newest) : {};
    res.set('Cache-Control', 'no-store').json(titleWords.showWords(episodes, seriesOf(newest), newest, words));
  });

  router.get('/title-words/:mediaId', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const { record: { type }, item } = title;
    if (type !== 'tvShows') return res.set('Cache-Control', 'no-store').json(titleWords.movieWords(item));
    const [words, picture] = await Promise.all([ownWords(item), pictureOf(item)]);
    res.set('Cache-Control', 'no-store').json({ ...titleWords.episodeWords(item, seriesOf(item), words), picture });
  });

  router.get('/markers/:mediaId', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    res.set('Cache-Control', 'no-store').json({ skipIntro: playerExtras.settings().skipIntro, ...await playerExtras.marks(title.record) });
  });

  /** The same on the clock of the TV that is playing it, which counts the clips too. */
  router.get('/roku/markers/:mediaId', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const { intro, credits } = await playerExtras.marks(title.record);
    const clock = (time, after) => Math.round(leadIn.clockTime(title.record, title.user, time, { after }));
    res.set('Cache-Control', 'no-store').json({
      skipIntro: playerExtras.settings().skipIntro,
      intro: intro && { from: clock(intro.from, true), to: clock(intro.to) },
      credits: credits && { from: clock(credits.from, true) },
    });
  });

  // A TV asks once, when it starts to play, so it is kept waiting while they are being made.
  router.get('/seek-pictures/:mediaId.bif', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const where = { from: Number(req.query.from) || 0, gaps: leadIn.gaps(req.query.clips) };
    const pictures = await seekPictures.read(title.item.filePath, 90000, where).catch(() => null);
    if (!pictures) return res.status(404).end();
    res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=3600' }).send(pictures);
  });

  // Everything the Roku's movie page shows about one title.
  /** The movie or episode asked for, or null once the TV has had its answer. */
  function titleFor(req, res) {
    const identity = requireRokuUser(req, res);
    if (!identity) return null;
    const record = mediaRecord(req.params.mediaId);
    if (!record || !recordVisibleToUser(record, identity.user, identity.access)) {
      res.status(404).json({ error: 'This title is not available to the selected Orion profile.' });
      return null;
    }
    return { user: identity.user, access: identity.access, record, item: record.item };
  }

  /** Quality when the viewer picked none. Trailers in front can only be joined to a picture of their own kind. */
  const automaticQuality = (record, facts, tv) =>
    bestQuality(facts, leadIn.expected(record) && facts.picture?.kind !== 'h264' ? { ...ORDINARY_TV, direct: tv.direct } : tv);

  /** Without a pick: those the owner wants to come on by themselves, or the forced ones in the language being heard, which only cover what is said in another. */
  function subtitleFor(facts, audio, asked) {
    const wanted = Number.parseInt(asked, 10);
    if (Number.isInteger(wanted)) return facts.subtitles.some(track => track.index === wanted) ? wanted : -1;
    const heard = facts.sounds[audio]?.language, chosen = addedSubtitles.wanted(facts.subtitles);
    if (chosen >= 0) return chosen;
    return facts.subtitles.find(track => track.forced && heard && track.language === heard)?.index ?? -1;
  }

  /** Waits for something no longer than that; it goes on in the background. */
  const inTime = (work, wait) => new Promise(resolve => { const timer = setTimeout(resolve, wait); work.catch(error => console.warn('[Subtitles]', error.message)).finally(() => { clearTimeout(timer); resolve(); }); });

  /** What the TV's Settings panel offers for a title. */
  async function playbackChoices(record, query) {
    await inTime(addedSubtitles.prepare(record.item), SUBTITLE_WAIT);
    const facts = await mediaFacts.of(record.item.filePath);
    const audio = await audioTracks.choose(record.item.filePath, query.audio);
    const tv = tvFrom(query), automatic = automaticQuality(record, facts, tv);
    return {
      facts, tv, automatic,
      choices: {
        video: facts.picture?.label || '',
        qualities: qualityChoices(facts, automatic, tv.direct),
        audioTrack: audio.index,
        audioTracks: audio.tracks.map(({ index, label }) => ({ index, label })),
        subtitle: subtitleFor(facts, audio.index, query.subtitle),
        subtitles: facts.subtitles.map(({ index, label }) => ({ index, label })),
      },
    };
  }

  router.get('/roku/title/:mediaId', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const { user, record, item } = title;
    const names = (value, most) => (Array.isArray(value) ? value : [value])
      .map(entry => String(entry?.name || entry || '').trim()).filter(Boolean).slice(0, most).join(', ');
    const seen = db.watchHistory?.[user.id]?.[item.id];
    const unfinished = Number(seen?.position) > 60 && Number(seen.resumePct || 0) < 90;
    const isEpisode = record.type === 'tvShows';
    leadIn.cinema.lookAhead(item);
    playerExtras.lookAhead(record);
    await watchlist.load();
    const [{ choices }, castCrew, episode] = await Promise.all([
      playbackChoices(record, req.query),
      castAndCrew(item, isEpisode),
      isEpisode ? episodeInfo(item.filePath) : {},
    ]);
    const card = cardFor(record);
    if (episode.name) card.title = displayEpisodeTitle({ ...item, episodeTitle: episode.name });
    const details = (isEpisode ? episodeDetails : movieDetails)(item, unfinished ? seen : null, card.showName);
    res.set('Cache-Control', 'no-store').json({
      ...card, ...details,
      subheading: episode.name || details.subheading,
      artColor: await artColors.soon(item.backdrop),
      logo: logoOf(item),
      description: episode.plot || card.description,
      runtime: Math.round(episode.runtime || Number(item.runtime) || 0),
      score: Number(item.rating) > 0 ? Number(item.rating).toFixed(1) : '',
      genres: names(item.genres, 4),
      director: names(item.director, 2),
      cast: names(item.cast, 6),
      castCrew,
      resumeAt: unfinished ? Math.floor(seen.position) : 0,
      watched: Number(seen?.resumePct || 0) >= 90,
      listed: watchlist.has(user.id, watchlistKey(record)),
      ...choices,
    });
  });

  router.post('/roku/progress/:mediaId', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const { user, record, item } = title;
    const { watched } = req.body || {};
    const { seconds } = await mediaFacts.of(item.filePath);
    const duration = seconds || (Number(item.runtime) || 0) * 60;
    const position = typeof watched === 'boolean' ? 0 : leadIn.movieTime(record, user, req.body?.position);
    recordProgress(item, user.id, { position: Math.min(position, duration || position), duration, watched });
    res.json({ ok: true });
  });

  // Taken out ahead of time, as soon as the viewer picks them.
  // ── Scenes from the movie itself, for one without a trailer ───────────────────
  router.get('/roku/scenes/:mediaId', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const id = await movieScenes.open(title.item.filePath, title.record.type === 'tvShows' ? 'episode' : 'movie');
    res.set('Cache-Control', 'no-store').json({ url: id ? `/api/roku/scenes/${id}/index.m3u8` : '' });
  });

  // The TV's player asks for these without a sign-in; the id of the showing is the key, as with /hls.
  router.get('/roku/scenes/:showing/index.m3u8', (req, res) => {
    const playlist = movieScenes.playlist(req.params.showing);
    if (!playlist) return res.status(404).end();
    res.set({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }).send(playlist);
  });

  router.get('/roku/scenes/:showing/:index.ts', async (req, res) => {
    const scene = await movieScenes.scene(req.params.showing, Number(req.params.index)).catch(() => null);
    if (!scene) return res.status(404).end();
    res.set({ 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' }).send(scene);
  });

  router.get('/roku/subtitles/:mediaId/:track/ready', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const { subtitles } = await mediaFacts.of(title.item.filePath);
    try {
      await subtitleFiles.file(title.item.filePath, subtitles, Number(req.params.track));
      res.json({ ok: true });
    } catch (error) { res.status(404).json({ error: error.message }); }
  });

  router.get('/roku/subtitles/:mediaId/:track.srt', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const { subtitles } = await mediaFacts.of(title.item.filePath);
    const where = { from: Number(req.query.from) || 0, gaps: leadIn.gaps(req.query.clips) };
    try {
      const text = await subtitleFiles.srt(title.item.filePath, subtitles, Number(req.params.track), where);
      res.set({ 'Content-Type': 'application/x-subrip; charset=utf-8', 'Cache-Control': 'no-store' }).send(text);
    } catch (error) { res.status(404).json({ error: error.message }); }
  });

  /** Address of the subtitles for this very stream, or '' when they can't be had in the time a viewer will wait. */
  async function subtitleAddress(item, facts, track, { from, clips, patience }) {
    if (track < 0) return '';
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(reject, patience, new Error('not ready in time')); });
    try {
      await Promise.race([subtitleFiles.file(item.filePath, facts.subtitles, track), late]);
      return `/api/roku/subtitles/${encodeURIComponent(item.id)}/${track}.srt?from=${from}${clips && `&${clips}`}`;
    } catch (error) {
      console.warn(`[Subtitles] ${error.message.split('\n')[0]}`);
      return '';
    } finally { clearTimeout(timer); }
  }

  router.get('/roku/playback/:mediaId', async (req, res) => {
    const title = titleFor(req, res);
    if (!title) return;
    const { user, record, item } = title;
    try {
      const { facts, tv, automatic, choices } = await playbackChoices(record, req.query);
      const asked = String(req.query.quality || '');
      const quality = chosenQuality(asked === 'best' || HLS_QUALITIES.has(asked) ? asked : '720p', automatic, tv);
      checkSendable(facts, quality);
      const volumeLeveling = req.query.volumeLeveling === '1';
      // In a party everybody has to be at the same place in the title, so nothing is put in between.
      const together = req.query.together === '1';
      const seekTime = !together ? leadIn.begin(record, user, req.query.from, db.watchHistory?.[user.id]?.[item.id]?.position)
        : req.query.clock === '1' ? leadIn.movieTime(record, user, req.query.from) : Math.max(0, Number(req.query.from) || 0);
      const untouched = quality === 'original';
      const clipsChosen = together ? Promise.resolve('') : leadIn.choose(record, user, seekTime, { wanted: !untouched || facts.picture?.kind === 'h264', seconds: facts.seconds });
      const startAt = untouched ? pictureStart(item.filePath, seekTime) : seekTime;
      const subtitles = Promise.all([clipsChosen, startAt]).then(([clips, from]) => subtitleAddress(item, facts, choices.subtitle, {
        from, clips, patience: Number.parseInt(req.query.subtitle, 10) >= 0 ? 24000 : 6000,
      }));
      const { sessionId } = await startLibraryHls(item, {
        quality, volumeLeveling, audioTrack: choices.audioTrack, seekTime, tenBit: Boolean(facts.picture?.deep),
        keepSound: keepsSound(facts.sounds[choices.audioTrack], tv),
      });
      const startup = await HLS.waitForPlaylist(sessionId, 30000);
      if (!startup.ready) {
        return res.status(503).json({ error: startup.error || 'Stream startup timed out' });
      }
      const [clips, subtitleUrl, startedAt] = await Promise.all([clipsChosen, subtitles, startAt]);
      const following = nextUp(record, title);
      if (following) {
        const next = mediaRecord(following.id);
        leadIn.cinema.lookAhead(next?.item);
        void addedSubtitles.prepare(next?.item).catch(error => console.warn('[Subtitles]', error.message));
        playerExtras.lookAhead(next);
      }
      playerExtras.lookAhead(record);
      const { autoplayNext, seekPictures: pictures } = playerExtras.settings();
      res.set('Cache-Control', 'no-store').json({
        ok: true,
        mediaId: item.id,
        volumeLeveling,
        sessionId,
        startedAt,
        quality,
        picture: facts.picture?.kind || '',
        length: Math.floor(leadIn.clockLength(record, user, facts.seconds)),
        nextUp: following,
        autoplayNext,
        seekPicturesUrl: pictures === 'never' ? '' : `/api/seek-pictures/${encodeURIComponent(item.id)}.bif?from=${startedAt}${clips && `&${clips}`}`,
        ...choices,
        subtitleUrl,
        playlistUrl: leadIn.address(`/api/hls/${sessionId}/index.m3u8`, clips),
      });
    } catch (error) {
      console.error('[Roku] Playback startup failed:', error.message);
      return playbackError(res, error);
    }
  });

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

    const isUNC = process.platform === 'win32' && /^(\\\\|\/\/)/.test(filePath);
    if (!mediaPaths.isPlayable(filePath)) return res.status(403).json({ error: 'Path not allowed' });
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
    const itself = req.query.itself === '1';           // direct play is forced: the file, whatever is in it
    const needsTranscode = !itself && (transcode === '1' || videoNeedsDecode || (!probeVideoCodec && !isNativeContainer));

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
      const audioTrack = (await audioTracks.choose(filePath, req.query.audio)).index;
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
  router.get('/stream/live/proxy', async (req, res) => {
    const asked = String(req.query.url || '');
    const channel = (db.iptvChannels || []).find(entry => asked === `iptv:${entry.id}` || entry.url === asked);
    if (!channel && req.ordinaryUser) return res.status(403).json({ error: 'This channel is not in Orion' });
    const url = channel?.url || asked;
    if (!url) return res.status(400).json({ error: 'url required' });
    // Security: ffmpeg accepts file://, rtmp:// etc. — only allow http(s) (SSRF/file-read)
    if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'url must be http(s)' });

    const input = await liveInput(url, ['-user_agent', 'Orion/1.0 (https://github.com/rpoltera/Orion)']);
    if (res.destroyed) return;                                       // they went to another channel meanwhile

    const { spawn } = require('child_process');
    const ffmpegBin = FFMPEG;
    const encoder = getEncoder?.() || 'libx264';                     // null in Orion's first seconds
    const sessionId = require('crypto').randomBytes(8).toString('hex');

    const vcodec = encoder.includes('amf')   ? 'h264_amf'
                 : encoder.includes('nvenc') ? 'h264_nvenc'
                 : 'libx264';

    const args = [
      // Fast stream open — don't waste time analyzing the live source
      '-probesize', '500000',
      '-analyzeduration', '500000',
      '-fflags', '+genpts+discardcorrupt+nobuffer',
      '-flags', 'low_delay',
      '-err_detect', 'ignore_err',
      '-rtbufsize', '8M',
      ...input.args,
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
