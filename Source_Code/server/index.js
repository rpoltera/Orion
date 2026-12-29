'use strict';
/**
 * Orion Media Server — New Entry Point
 *
 * Route modules:
 *   routes/settings.js    — /api/config, /api/settings, /api/ai/*, /api/hardware
 *   routes/users.js       — /api/users/*, /api/groups/*, /api/auth/*, /api/setup/*
 *   routes/collections.js — /api/collections/*
 *   routes/library.js     — /api/library/* (browse, detail, delete, reset)
 *   routes/scanner.js     — /api/library/scan, probe, dedup, cleanup
 *   routes/scheduler.js   — /api/scheduler/*, /api/custom-libraries/*
 *   routes/stream.js      — /api/stream, /api/hls/*, /api/progress/*
 *   routes/trailers.js    — /api/trailers/*, /api/tv-trailers/*
 */
require('./loop-monitor');   // times sync child_process calls + event-loop delay
require('./restart-survival');   // [RESTART-SURVIVE] scan for channel ffmpegs left by the previous process (before any channel starts)
require('./loop-watchdog');      // [LOOP-WATCHDOG] SIGKILL self if the event loop is unresponsive for 60 s (systemd restarts, channels survive)
const { FFMPEG, FFPROBE, dataPath } = require('./platform');
const express    = require('express');
const http       = require('http');
const { Server } = require('socket.io');
const cors       = require('cors');
const path       = require('path');
const fs         = require('fs');
const ffmpeg     = require('fluent-ffmpeg');

const multer = require('multer');
const { loadConfig, getConfig, getSettings, updateConfig, updateSettings, saveConfig, PATHS } = require('./config');
const logger   = require('./logger');
const OrionDB  = require('./database');
const HLS      = require('./hls');
const { PlaybackCoordinator } = require('./services/playback-coordinator');
const { buildAutoCollections } = require('./services/autocollections');
const { db, loadDB, saveDB, rebuildIndex, findById, _idx } = require('./db');
const { scanDirectory, deduplicateMedia, getQualityScore, isTrailerOrExtra, MOVIE_EXTS, VIDEO_EXTS, AUDIO_EXTS } = require('./services/scanner');
const { createLibraryAdder } = require('./services/library-adder');
const { createFirstAdded } = require('./services/first-added');
const { createLibraryWatcher } = require('./services/library-watcher');
const { findEncoder } = require('./services/hardware-encoder');
const { releaseInterruptedTasks, runAgain } = require('./services/scheduler-recovery');
const { OutsideAccess, visitor } = require('./services/outside-access');
const { OutsideCheck } = require('./services/outside-check');
const { Updates, APP_FILES } = require('./services/updates');
const { PlayerSite } = require('./services/player-site');
const { DebugLog } = require('./services/debug-log');
const { addDefaultTasks, offerLaterTasks } = require('./services/default-tasks');
const { RealPosters } = require('./services/real-posters');
const { MusicArt } = require('./services/music-art');
const { PosterFiles } = require('./services/poster-files');
const { createMediaPaths } = require('./services/media-paths');
const { isDiscImage, probeDiscImage } = require('./services/disc-image');
const { Cinema, audience: audienceOf, ADULTS } = require('./services/cinema');
const { ArchiveClips, ArchiveSite } = require('./services/archive-clips');
const { sameName } = require('./services/episode-info');
const { AdBreaks } = require('./services/ad-breaks');
const { EpisodeWords } = require('./services/episode-words');
const { Requests } = require('./services/requests');
const { OwnedTitles } = require('./services/owned-titles');
const { RequestLinks } = require('./services/request-links');
const { TwoStep } = require('./services/two-step');
const { SignIns, describeDevice } = require('./services/sign-ins');
const tvClip = require('./services/tv-clip');
const { LeadIn } = require('./services/lead-in');
const { MediaFacts } = require('./services/media-facts');
const { AudioTracks } = require('./services/audio-tracks');
const { ViewingDiary } = require('./services/viewing-diary');
const { NewsLetter } = require('./services/news-letter');
const { TitleHelper } = require('./services/title-helper');
const { Downloads } = require('./services/downloads');
const { travelCopy } = require('./services/travel-copy');
const { itemVisibleToUser, resolveAccess } = require('./services/media-access');
const { SubtitleFiles } = require('./services/subtitle-files');
const { OnlineSubtitles, HeardSubtitles } = require('./services/subtitle-finders');
const { AddedSubtitles, FactsWithSubtitles } = require('./services/added-subtitles');
const { MovieScenes } = require('./services/movie-scenes');
const { Intros } = require('./services/intros');
const { SeekPictures } = require('./services/seek-pictures');
const { PlayerExtras } = require('./services/player-extras');
const { Watchlist } = require('./services/watchlist');
const { WatchTimes } = require('./services/watch-times');
const { NowWatching } = require('./services/now-watching');
const { WatchTogether } = require('./services/watch-together');
const { PasswordResets } = require('./services/password-resets');
const { UserRules } = require('./services/user-rules');
const { SeriesNames } = require('./services/series-names');
const { fetchMovieMeta, fetchTMDBMovie, fetchTVMeta, fetchMusicVideoMeta, decodeHtmlEntities, axiosPool } = require('./services/metadata');

const app    = express();
const server = http.createServer(app);
const SERVER_PORT = 3001;
const playerSite = new PlayerSite({ server, serverPort: SERVER_PORT, wanted: () => getSettings().playerPort, isOutside: req => visitor(req).outside });
const outsideAccess = new OutsideAccess({ auth: require('./auth') });
const updates = new Updates({ file: dataPath('updates.json') });
const outsideCheck = new OutsideCheck({ file: dataPath('outside.json'), port: () => playerSite.port || SERVER_PORT });
const io     = new Server(server, { cors: { origin: '*' }, allowRequest: (req, answer) => answer(null, outsideAccess.allows(req)) });

app.use(cors());
// gzip JSON/HTML/JS/CSS responses. /api/sf/channels alone is ~4.8 MB per load.
// HLS (/sf/*), ranged/video responses and streaming text are left alone.
app.use(require('compression')({
  threshold: 1024,
  filter: (req, res) => {
    if (req.path.startsWith('/sf/') || req.headers.range) return false;
    const ct = String(res.getHeader('Content-Type') || '');
    return /^(application\/json|text\/html|text\/css|application\/javascript|text\/javascript|image\/svg\+xml)/i.test(ct);
  },
}));
app.use(express.json({ limit: '50mb' }));
app.use((req, res, next) => { res.setHeader('Vary', 'Accept-Encoding'); next(); });
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(logger.requestLogger);
const debugLog = new DebugLog();
debugLog.follow();
app.use(debugLog.requests());
app.use(playerSite.middleware());
app.use(outsideCheck.middleware());
app.use(outsideAccess.middleware());
// Short enough to type with a remote: http://<server>/get/googletv
app.get('/get/:app', (req, res, next) => (APP_FILES[req.params.app] ? res.redirect(APP_FILES[req.params.app]) : next()));        // before every route, so a new one is never open to the outside by accident

ffmpeg.setFfmpegPath(FFMPEG);
ffmpeg.setFfprobePath(FFPROBE);
console.log('[FFmpeg] Using', FFMPEG);

// Shared state
let cachedEncoder = null;
let metadataQueue = [];
let _isProcessingQueue = false;
const _detailCache  = new Map();
const _versionsMap  = new Map();
const _trailerOverrides = {};
const _blockedVideoIds  = new Set();

// One encoder admission controller is shared by library HLS and StreamForge.
// It protects the live-TV standby GPU from VOD work without hard-coding a
// particular card model or count.
const playbackCoordinator = new PlaybackCoordinator({
  getGpuCount: () => {
    try { return require('./capabilities')().gpuCount || 1; } catch (_) { return 1; }
  },
  getConfig,
});

try { if (fs.existsSync(PATHS.TRAILER_OVERRIDES_FILE)) Object.assign(_trailerOverrides, JSON.parse(fs.readFileSync(PATHS.TRAILER_OVERRIDES_FILE, 'utf8'))); } catch {}
try { if (fs.existsSync(PATHS.BLOCKED_VIDEO_IDS_FILE)) JSON.parse(fs.readFileSync(PATHS.BLOCKED_VIDEO_IDS_FILE, 'utf8')).forEach(id => _blockedVideoIds.add(id)); } catch {}

function saveTrailerOverrides() { try { fs.writeFileSync(PATHS.TRAILER_OVERRIDES_FILE, JSON.stringify(_trailerOverrides, null, 2)); } catch {} }
function saveBlockedVideoIds()  { try { fs.writeFileSync(PATHS.BLOCKED_VIDEO_IDS_FILE, JSON.stringify([..._blockedVideoIds])); } catch {} }


// ── Path traversal protection ──────────────────────────────────────────────
// Validates that a requested file path is under one of the allowed library
// or cache roots. Used by /api/localimage and /api/thumb to prevent arbitrary
// file reads (/etc/passwd, /var/lib/orion/orion.db, ssh keys, etc).
// Roots the directory browser may list. Unlike getAllowedImageRoots,
// this cannot be limited to configured libraries: /browse exists so the
// user can navigate to a folder that is not a library yet. It allows the
// usual mount points for media plus anything already configured.
// Override with ORION_BROWSE_ROOTS=/mnt:/srv/media
function getAllowedBrowseRoots() {
  const roots = new Set();

  const fromEnv = (process.env.ORION_BROWSE_ROOTS || '')
    .split(':').map(x => x.trim()).filter(Boolean);

  if (fromEnv.length) {
    for (const r of fromEnv) roots.add(path.resolve(r));
    return [...roots];
  }

  for (const r of ['/mnt', '/media', '/srv', '/home', '/data', '/volume1']) {
    try { if (fs.existsSync(r)) roots.add(path.resolve(r)); } catch {}
  }

  // Anything already configured as a library, in case it lives elsewhere.
  try {
    for (const r of getAllowedImageRoots()) roots.add(r);
  } catch {}

  return [...roots];
}

function isBrowseAllowed(p) {
  let resolved;
  try { resolved = path.resolve(p); } catch { return false; }
  return getAllowedBrowseRoots().some(root =>
    resolved === root || resolved.startsWith(root + path.sep)
  );
}

function getAllowedImageRoots() {
  const roots = new Set();
  roots.add(path.resolve(dataPath('music-art')));
  try {
    const lp = (db && db.libraryPaths) || {};
    for (const arr of Object.values(lp)) {
      if (Array.isArray(arr)) for (const r of arr) if (r) roots.add(path.resolve(r));
    }
  } catch {}
  try {
    const cfg = getConfig() || {};
    for (const k of ['moviePaths','tvShowPaths','musicPaths','musicVideoPaths']) {
      const arr = cfg[k];
      if (Array.isArray(arr)) for (const r of arr) if (r) roots.add(path.resolve(r));
    }
  } catch {}
  try { if (PATHS.THUMB_DIR) roots.add(path.resolve(PATHS.THUMB_DIR)); } catch {}
  return [...roots];
}
// Files a player may ask for: media in the mounted folders, the libraries, or Orion's own data folder.
const mediaPaths = createMediaPaths({
  roots: () => [...getAllowedBrowseRoots(), PATHS.DATA_DIR],
  extensions: [...MOVIE_EXTS, ...AUDIO_EXTS],
});

function isPathAllowed(filePath) {
  if (!filePath) return false;
  let resolved;
  try { resolved = path.resolve(filePath); } catch { return false; }
  const roots = getAllowedImageRoots();
  if (!roots.length) return false;
  return roots.some(root => resolved === root || resolved.startsWith(root + path.sep));
}
const ALLOWED_IMAGE_EXT = new Set(['.jpg','.jpeg','.png','.gif','.webp','.bmp']);

// Hardware detection
async function detectHardwareAccel() {
  if (cachedEncoder) return cachedEncoder;

  const config = getConfig();
  const configuredHardware = String(config.transcoding?.hardware || 'auto').toLowerCase();

  // Respect an explicit CPU choice.  This is also the safe escape hatch for
  // containers where nvidia-smi works but CUDA/NVENC itself is unavailable.
  if (configuredHardware === 'cpu') {
    cachedEncoder = 'libx264';
    console.log('[Server] Hardware encoder: libx264 (CPU selected in settings)');
    return cachedEncoder;
  }

  // Seeing /dev/nvidia0 only proves that the device node was mounted.  It
  // does not prove CUDA or NVENC can initialize inside an LXC.  Verify the
  // encoder with a one-frame local test before sending real playback to it.
  try {
    if (require('fs').existsSync('/dev/nvidia0')) {
      const { execFileSync } = require('child_process');
      const ffmpegPath = FFMPEG;
      execFileSync(ffmpegPath, [
        '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=1',
        '-frames:v', '1', '-c:v', 'h264_nvenc', '-f', 'null', '-'
      ], { timeout: 8000, stdio: 'pipe' });
      cachedEncoder = 'h264_nvenc';
      console.log('[Server] Hardware encoder: h264_nvenc (CUDA/NVENC test passed)');
      return cachedEncoder;
    }
  } catch (error) {
    const detail = String(error.stderr || error.message || 'unknown error')
      .replace(/\s+/g, ' ').slice(0, 180);
    cachedEncoder = 'libx264';
    console.warn(`[Server] CUDA/NVENC test failed; using libx264: ${detail}`);
    return cachedEncoder;
  }
  cachedEncoder = await findEncoder({ ffmpeg: FFMPEG, hardware: configuredHardware });
  console.log(`[HW] Detected encoder: ${cachedEncoder}`);
  return cachedEncoder;
}

// Metadata queue
function queueMetadata(items, type, { force = false } = {}) {
  const toQueue = (items||[]).filter(i => (force || !i.metadataFetched) && (i.title || i.seriesTitle));
  metadataQueue.push(...toQueue.map(item => ({ item, type, force })));
  if (!_isProcessingQueue) processMetadataQueue();
}

async function processMetadataQueue() {
  if (_isProcessingQueue || !metadataQueue.length) return;
  _isProcessingQueue = true;
  let consecutive404 = 0;
  while (metadataQueue.length) {
    const { item, type, force } = metadataQueue.shift();
    if (!item || (item.metadataFetched && !force)) continue;
    try {
      const config = getConfig();
      const meta = (type === 'movies') ? await fetchMovieMeta(item.title, item.year, config)
                 : (type === 'tvShows') ? await fetchTVMeta(item.seriesTitle || item.title, config)
                 : (type === 'musicVideos') ? await fetchMusicVideoMeta(item.fileName || item.title, config)
                 : null;
      if (meta) {
        // Normalize: metadata services return 'poster', DB/frontend expect 'thumbnail'
        if (meta.poster && !meta.thumbnail) meta.thumbnail = meta.poster;
        const existingArtistImage = item.artistImage;
        Object.assign(item, { ...meta, metadataFetched: true });
        // A failed remote lookup must not erase a portrait that was already found.
        if (type === 'musicVideos' && !item.artistImage && existingArtistImage) {
          item.artistImage = existingArtistImage;
        }
        saveDB(false, type);
        io.emit('metadata:updated', { id: item.id, type, item: { ...item } });
        if (type === 'tvShows') invalidateGroupedCache();
        consecutive404 = 0;
      } else {
        // Mark as attempted so we don't retry every startup
        item.metadataFetched = true;
        consecutive404++;
        // Back off if hitting lots of 404s
        if (consecutive404 > 20) await new Promise(r => setTimeout(r, 2000));
      }
    } catch(e) {
      if (!e.message?.includes('404')) console.error('[Metadata] Queue error:', e.message);
      item.metadataFetched = true;
    }
    // MusicBrainz asks clients to stay at or below one request per second.
    // Music-video metadata performs a MusicBrainz lookup, so pace that queue
    // instead of getting rate-limited midway through a library refresh.
    await new Promise(r => setTimeout(r, type === 'musicVideos' ? 1100 : 100));
  }
  _isProcessingQueue = false;
}

// Versions map builder
function buildVersionsMap(movies) {
  const norm = s => (s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const groups = new Map();
  for (const m of movies) {
    if (isTrailerOrExtra(m.fileName)) continue;
    const key = `${norm(m.title)}__${m.year||''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ filePath: m.filePath, fileName: m.fileName, size: m.size, id: m.id, quality: getQualityScore(m.fileName||'') });
  }
  _versionsMap.clear();
  for (const versions of groups.values()) {
    const sorted = versions.sort((a,b)=>(b.size||0)-(a.size||0));
    for (const v of sorted) _versionsMap.set(v.id, sorted);
  }
}

let _libraryRouteRef = null; // set after route mount
const invalidateGroupedCache = () => { if (_libraryRouteRef?.invalidateGroupedCache) _libraryRouteRef.invalidateGroupedCache(); };

// Shared deps passed to route modules
const firstAdded = createFirstAdded({ file: path.join(PATHS.DATA_DIR, 'first-added.json') });
// What new titles get before they are filed: movies the day they first came, episodes the proper name of their show.
const SETTLE = { movies: items => firstAdded.settle(items), tvShows: items => seriesNames.settle(items) };
const settleDates = (type, items) => SETTLE[type]?.(items) || 0;
let _libraryAdder = null;
function libraryAdder() {
  _libraryAdder ||= createLibraryAdder({
    db, saveDB, queueMetadata, settleDates,
    onAdded: (type, items) => {
      io.emit('library:updated', { type, count: items.length });
      if (global._sfInvalidateMedia) global._sfInvalidateMedia(); // refresh SF media cache
    },
  });
  return _libraryAdder;
}

let _libraryWatcher = null;
function libraryWatcher() {
  const media = { movies: MOVIE_EXTS, tvShows: VIDEO_EXTS, music: AUDIO_EXTS, musicVideos: VIDEO_EXTS };
  _libraryWatcher ||= createLibraryWatcher({
    getRoots: () => db.libraryPaths || {},
    adder: libraryAdder(),
    scanFolder: (folder, type) => {
      const { findLocalImages, findLocalMetadata } = require('./routes/scanner');
      return scanDirectory(folder, type, { maxDepth: 0, findLocalImages, findLocalMetadata });
    },
    isMedia: (type, file) => (media[type] || []).includes(path.extname(file).toLowerCase()),
  });
  return _libraryWatcher;
}

// Trailers and pre-rolls with a movie: Settings > Extras & Pre-Roll.
const clipTools = { cacheDir: PATHS.TRAILER_CACHE_DIR, ffmpeg: FFMPEG };
const prepareClip = async file => (await tvClip.prepare(clipTools.cacheDir, clipTools.ffmpeg, file, { quietly: true, even: true }))
  && tvClip.cut(clipTools.cacheDir, clipTools.ffmpeg, file);
const archive = new ArchiveClips({
  dir: path.join(PATHS.TRAILER_CACHE_DIR, 'archive'),
  prepare: prepareClip,
  audienceOf: async (title, year) => {
    const movie = await fetchTMDBMovie(title, year, getConfig());
    return movie && sameName(movie.title, title) ? audienceOf(movie.contentRating, null) : null;
  },
});
const askTmdb = async (page, params = {}) => (await axiosPool.get(`https://api.themoviedb.org/3/${page}`, { params: { ...params, api_key: getConfig().tmdbApiKey } })).data;
const episodeWords = new EpisodeWords({
  ask: page => askTmdb(page),
  canAsk: () => Boolean(getConfig().tmdbApiKey),
  showIdOf: ({ mediaId, filePath }) => db.tvShows.find(item => item.id === mediaId || item.filePath === filePath)?.tmdbId,
});
const adBreaks = new AdBreaks({ store: path.join(PATHS.TRAILER_CACHE_DIR, 'ad-breaks.json'), ffmpeg: clipTools.ffmpeg });
const cinema = new Cinema({ db, getSettings, archive, adBreaks, ...clipTools });
const leadIn = new LeadIn({ cinema, ...clipTools });
const filmFacts = new MediaFacts();
const isEpisode = ({ filePath }) => db.tvShows.some(item => item.filePath === filePath);
const addedSubtitles = new AddedSubtitles({
  dir: path.join(PATHS.DATA_DIR, 'subtitles-added'), file: path.join(PATHS.DATA_DIR, 'subtitles.json'), facts: filmFacts,
  finders: { online: new OnlineSubtitles(), heard: new HeardSubtitles({ ffmpeg: FFMPEG || 'ffmpeg' }) },
  describe: item => (isEpisode(item) ? { episode: { tmdbId: item.tmdbId, title: item.seriesTitle || item.title, season: item.seasonNum, number: item.episode } } : { movie: { tmdbId: item.tmdbId, title: item.title, year: item.year } }),
  log: message => console.log(`[Subtitles] ${message}`),
});
const mediaFacts = new FactsWithSubtitles(filmFacts, addedSubtitles);
const subtitleFiles = new SubtitleFiles({ dir: path.join(PATHS.DATA_DIR, 'subtitles'), log: message => console.log(`[Subtitles] ${message}`) });
setTimeout(() => subtitleFiles.tidy(), 30 * 60 * 1000).unref();
const audioTracks = new AudioTracks({ language: 'eng', facts: mediaFacts });
const movieScenes = new MovieScenes({ facts: mediaFacts, sounds: audioTracks });

// Skip Intro, the next episode by itself, pictures while fast-forwarding, and the watchlist.
const seriesNames = new SeriesNames(() => db.tvShows);
const log = name => message => console.error(`[${name}] ${message}`);
const seekPictures = new SeekPictures({
  dir: path.join(PATHS.DATA_DIR, 'seek-pictures'), facts: mediaFacts, log: log('SeekPictures'),
  mode: () => playerExtras.settings().seekPictures,
  files: () => [...db.movies, ...db.tvShows].filter(({ filePath }) => filePath)
    .sort((a, b) => (Date.parse(b.addedAt) || 0) - (Date.parse(a.addedAt) || 0)).map(({ filePath }) => filePath),
});
const playerExtras = new PlayerExtras({
  getSettings, seekPictures, episodes: () => db.tvShows, seriesOf: item => seriesNames.of(item),
  intros: new Intros({ store: path.join(PATHS.DATA_DIR, 'intros.json'), ffmpeg: clipTools.ffmpeg }),
});
const watchlist = new Watchlist({ file: path.join(PATHS.DATA_DIR, 'watchlist.json'), log: log('Watchlist') });
const owned = new OwnedTitles(db);
const requestLinks = new RequestLinks({ file: path.join(PATHS.DATA_DIR, 'request-links.json'), tvdbIdOf: async tmdbId => (await askTmdb(`tv/${tmdbId}/external_ids`, {})).tvdb_id });
const requests = new Requests({ file: path.join(PATHS.DATA_DIR, 'requests.json'), ask: askTmdb, canAsk: () => Boolean(getConfig().tmdbApiKey), isOwned: title => owned.has(title), links: requestLinks }).start();
const twoStep = new TwoStep({ file: path.join(PATHS.DATA_DIR, 'two-step.json') });
const watchTimes = new WatchTimes({ file: path.join(PATHS.DATA_DIR, 'watch-times.json'), people: () => db.users || [], log: log('WatchTimes') }).watch();
const signIns = new SignIns({
  file: path.join(PATHS.DATA_DIR, 'sign-ins.json'), post: new PasswordResets({ file: path.join(PATHS.DATA_DIR, 'password-mail.json') }), people: () => db.users || [], log: log('SignIns'),
  describe: req => describeDevice(req), familiar: (user, req) => watchTimes.find(WatchTimes.traits(req))?.userId === user.id,
});
seekPictures.tidy().then(() => setInterval(() => seekPictures.fill().catch(error => log('SeekPictures')(error.message)), 5000).unref());
const stockClips = () => cinema.stock().catch(error => console.error('[Cinema]', error.message));
setTimeout(stockClips, 5 * 60 * 1000).unref();
setInterval(stockClips, 6 * 60 * 60 * 1000).unref();

const deps = () => ({
  db, io, saveDB, rebuildIndex, OrionDB, PATHS, findById, settleDates, playerSite, outsideCheck,
  _detailCache, _versionsMap, _trailerOverrides, saveTrailerOverrides,
  _blockedVideoIds, saveBlockedVideoIds,
  get cachedEncoder() { return cachedEncoder; },
  getEncoder: () => cachedEncoder,
  getConfig, getSettings, updateConfig, updateSettings, saveConfig,
  HLS, ffmpegStatic: FFMPEG, cinema, leadIn, mediaFacts, mediaPaths, audioTracks, movieScenes, playerExtras, seekPictures, watchlist, episodeWords, subtitleFiles, addedSubtitles, twoStep, signIns,
  playbackCoordinator,
  metadataQueue, queueMetadata, scanDirectory, deduplicateMedia,
  buildVersionsMap, invalidateGroupedCache,
  invalidateCache: () => {}, detectHardwareAccel,
});

// Posters and album covers: once a day by the scheduler, and a while after each start.
const posterFiles = new PosterFiles({ db, wanted: () => getSettings().postersBesideMedia === true, roots: type => db.libraryPaths?.[type] || [], log: line => console.log(line) });
const realPosters = new RealPosters({ db, files: posterFiles, key: () => getConfig().tmdbApiKey, log: line => console.log(line),
  saved: type => { saveDB(false, type); if (type === 'tvShows') invalidateGroupedCache(); },
  changed: (type, item) => { if (type === 'movies') io.emit('metadata:updated', { id: item.id, type, item: { ...item } }); } });
const musicArt = new MusicArt({ db, saved: type => saveDB(false, type), log: line => console.log(line) });
async function collectArtwork() {
  const [posters, covers] = await Promise.all([realPosters.run(), musicArt.run()]);
  return { posters, covers };
}
setTimeout(() => { realPosters.settleAddresses(); collectArtwork().catch(error => console.error('[Artwork]', error.message)); }, 4 * 60 * 1000).unref();

// Live updates. An ordinary user hears that something changed; names of files and running tasks are for admins and the home.
const liveNews = { rules: null, everyone: io.emit.bind(io) };
io.emit = (event, ...news) => (event === 'library:updated' ? liveNews.everyone(event, ...news) : io.to('house').emit(event, ...news));
io.on('connection', socket => {
  if (!liveNews.rules?.isOrdinary(socket.request)) socket.join('house');
  console.log('[Socket] Connected:', socket.id);
  socket.on('disconnect', () => console.log('[Socket] Disconnected:', socket.id));
});

// Device registry: tracks IPs that hit IPTV/HLS endpoints
const _devicesPath = dataPath('sf', 'devices.json');
let _devices = {};
try { _devices = JSON.parse(fs.readFileSync(_devicesPath, 'utf8')); } catch {}
let _devicesDirty = false;
setInterval(() => {
  if (_devicesDirty) {
    _devicesDirty = false;
    try { fs.writeFileSync(_devicesPath, JSON.stringify(_devices, null, 2)); } catch (e) { console.error('[Devices] save failed:', e.message); }
  }
}, 5000);

function _trackDevice(req) {
  const url = req.url || '';
  // Only track on IPTV/HLS/M3U endpoints (where players actually hit)
  if (!/^\/(sf\/(hls|stream|iptv|preseg-file)|api\/stream\/live\/proxy|api\/sf\/channels)/.test(url)) return;
  const ip = (req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket?.remoteAddress || req.ip || 'unknown';
  if (!ip || ip === 'unknown') return;
  const ua = req.headers['user-agent'] || '';
  const key = ip.replace(/^::ffff:/, '');
  if (!_devices[key]) {
    _devices[key] = { ip: key, name: '', firstSeen: Date.now(), lastSeen: Date.now(), userAgent: ua, hits: 1 };
  } else {
    _devices[key].lastSeen = Date.now();
    _devices[key].userAgent = ua;
    _devices[key].hits = (_devices[key].hits || 0) + 1;
  }
  _devicesDirty = true;
}

// Log control-plane requests; skip high-frequency media delivery (HLS segments,
// preseg files) which can generate 1000+ log lines per minute under load.
const _quietReq = /\/(sf\/(hls|preseg-file|stream|iptv|preseg-channel)|api\/hls\/[^/]+\/[^/]+\.ts|api\/stream\/live\/(proxy|$))/;
app.use((req, res, next) => {
  if (!_quietReq.test(req.url)) console.log(`[REQ] ${req.method} ${req.url}`);
  _trackDevice(req);
  next();
});

async function start() {
  loadConfig();
  await loadDB();
  if (settleDates('movies', db.movies)) saveDB(false, 'movies');
  const renamed = settleDates('tvShows', db.tvShows);
  if (renamed) { rebuildIndex('tvShows'); saveDB(false, 'tvShows'); console.log(`[Library] ${renamed} episodes are filed under the proper name of their show`); }

  // The HLS route existed but its engine was never initialized, leaving the
  // player to fall back to one-off direct FFmpeg streams.  Use the system
  // FFmpeg on Linux so the current hardware encoder remains available.
  HLS.init(
    PATHS.DATA_DIR,
    FFMPEG,
    { get value() { return cachedEncoder || 'libx264'; } },
    playbackCoordinator,
  );

  // ── API authentication (fix-05) ────────────────────────────────
  // Registered before any /api route so it covers both the `api`
  // router and streamforge's directly-mounted /api/sf/* handlers.
  // /sf/* (HLS, m3u, xmltv) is deliberately NOT covered — players
  // cannot send an Authorization header.
  const orionAuth = require('./auth');
  if (process.env.ORION_DISABLE_AUTH === '1') {
    console.warn('[Auth] ORION_DISABLE_AUTH=1 — API authentication is OFF');
  } else {
    const userRules = new UserRules({ db, auth: orionAuth, channels: () => require('./streamforge').channels() });
    app.use('/api', orionAuth.middleware);
    app.use(userRules.middleware());
    liveNews.rules = userRules;
    const userOf = req => userRules.userOf(req);
    watchTimes.startWith(_devices);
    app.use(watchTimes.middleware(userOf));
    app.use('/api', require('./routes/watch-times')({ watchTimes, userOf }));
    const libraryItem = wanted => { for (const type of ['movies', 'tvShows', 'musicVideos', 'music']) { const item = (db[type] || []).find(({ id, filePath }) => String(id) === wanted || filePath === wanted); if (item) return item; } return null; };
    const nowWatching = new NowWatching({
      watchTimes, itemOf: libraryItem, deviceOf: req => watchTimes.find(WatchTimes.traits(req)),
      channelOf: wanted => [...require('./streamforge').channels(), ...(db.iptvChannels || [])].find(({ id, url }) => String(id) === wanted || url === wanted) || null,
    });
    app.use(nowWatching.middleware());
    const diary = new ViewingDiary({ file: path.join(PATHS.DATA_DIR, 'viewing-diary.json'), itemOf: id => [...db.movies, ...db.tvShows].find(item => String(item.id) === id),
      isPerson: id => (db.users || []).some(user => user.id === id) });
    diary.start(() => nowWatching.titlesOn());
    const letter = new NewsLetter({
      file: path.join(PATHS.DATA_DIR, 'news-letter.json'), people: () => db.users || [], library: () => db, post: new PasswordResets({ file: path.join(PATHS.DATA_DIR, 'password-mail.json') }),
      sees: (user, item, type) => itemVisibleToUser(db, item, type, user),
    });
    letter.start();
    const mayWatch = (user, type) => { const access = resolveAccess(db, user); return db[type].filter(item => itemVisibleToUser(db, item, type, user, access)); };
    const ai = { isSetUp: () => require('./streamforge').ai.isSetUp(), ask: (...words) => require('./streamforge').ai.ask(...words) };
    app.use('/api', require('./routes/helper')({ ai, userOf, helper: new TitleHelper({ ask: ai.ask, titles: user => ({ movies: mayWatch(user, 'movies'), episodes: mayWatch(user, 'tvShows') }) }) }));
    const kindOf = id => { for (const [type, kind] of [['movies', 'movies'], ['tvShows', 'shows']]) { const item = db[type].find(other => String(other.id) === id); if (item) return { item, kind, type }; } return null; };
    const downloads = new Downloads({
      file: path.join(PATHS.DATA_DIR, 'downloads.json'), dir: path.join(PATHS.DATA_DIR, 'downloads'), people: () => db.users || [], find: kindOf,
      sees: (user, { item, type }) => itemVisibleToUser(db, item, type, user), make: travelCopy({ facts: new MediaFacts(), encoder: () => cachedEncoder }),
    }).start();
    app.use('/api', require('./routes/downloads')({ downloads, userOf }));
    app.use('/api', require('./routes/your-year')({ diary, letter, userOf }));
    app.use('/api', require('./routes/now-watching')({ nowWatching, watchTimes, userOf, people: () => db.users || [] }));
    app.use('/api', require('./routes/requests')({ requests, userOf }));
    app.use('/api', require('./routes/request-links')({ links: requestLinks }));
    app.use('/api', require('./routes/sign-in-safety')({
      twoStep, signIns, userOf, people: () => db.users || [], auth: orionAuth,
      isPassword: req => require('./routes/users').verifyPin(String(req.body?.password || ''), req.person.password || req.person.pin),
    }));
    app.use('/api', require('./routes/watch-together')({
      together: new WatchTogether().watch(), userOf, people: () => db.users || [], sees: (user, item) => itemVisibleToUser(db, item, item.type, user),
      titleOf: id => ['movies', 'tvShows'].flatMap(type => { const item = (db[type] || []).find(other => String(other.id) === String(id)); return item ? [{ ...item, type }] : []; })[0],
      linkFor: (_, code) => { const { address } = new PasswordResets({ file: path.join(PATHS.DATA_DIR, 'password-mail.json') }).account; return address ? `${address}/?together=${code}` : ''; },
    }));
    console.log('[Auth] API authentication enabled');
  }

  // Devices API — list, rename, delete
  app.get('/api/sf/devices', (req, res) => {
    const list = Object.values(_devices).sort((a,b)=>b.lastSeen - a.lastSeen);
    res.json({ devices: list });
  });
  app.patch('/api/sf/devices/:ip', express.json(), (req, res) => {
    const ip = req.params.ip;
    if (!_devices[ip]) return res.status(404).json({ error: 'not found' });
    if (typeof req.body?.name === 'string') _devices[ip].name = req.body.name.slice(0, 80);
    _devicesDirty = true;
    res.json({ ok: true, device: _devices[ip] });
  });
  app.delete('/api/sf/devices/:ip', (req, res) => {
    delete _devices[req.params.ip];
    _devicesDirty = true;
    res.json({ ok: true });
  });

  // Mount routes AFTER db is loaded
  const api = express.Router();
  require('./services/holiday-collections').installHolidayCollections(api, { db, saveDB, getConfig, updateConfig, io });
  api.get('/health', (_, res) => res.json({ ok: true, movies: db.movies.length, tv: db.tvShows.length }));
  try { api.use('/', require('./routes/settings')(deps())); } catch(e) { console.error('[Routes] settings failed:', e.message); }
  api.use('/', require('./routes/outside')({ outsideCheck }));
  api.use('/', require('./routes/updates')({ updates }));
  setTimeout(() => updates.check().catch(error => console.log('[Updates]', error.message)), 3 * 60 * 1000).unref();
  try { api.use('/', require('./routes/users')(deps())); } catch(e) { console.error('[Routes] users failed:', e.message); }
  try { api.use('/collections', require('./routes/collections')(deps())); } catch(e) { console.error('[Routes] collections failed:', e.message); }
  try { _libraryRouteRef = require('./routes/library')({ ...deps(), _trailerOverrides }); api.use('/library', _libraryRouteRef); } catch(e) { console.error('[Routes] library failed:', e.message); }
  try { api.use('/library', require('./routes/scanner')(deps())); } catch(e) { console.error('[Routes] scanner failed:', e.message); }

  let autoCollectionStatus = { running: false, phase: 'idle', done: 0, total: 0, current: '', lastResult: null, error: null };
  let autoCollectionPromise = null;
  const setAutoCollectionStatus = (patch) => {
    autoCollectionStatus = { ...autoCollectionStatus, ...patch };
    io.emit('autocollections:status', autoCollectionStatus);
  };
  const runAutoCollectionBuild = async (source = 'manual') => {
    if (autoCollectionPromise) return autoCollectionPromise;
    setAutoCollectionStatus({ running: true, phase: 'starting', done: 0, total: 11, current: 'Preparing collection builder', error: null });
    autoCollectionPromise = (async () => {
      try {
        const result = await buildAutoCollections({
          db, saveDB, getConfig,
          onProgress: progress => setAutoCollectionStatus({ ...progress, running: true }),
        });
        const currentConfig = getConfig().autocollections || {};
        updateConfig({ autocollections: { ...currentConfig, lastRun: new Date().toISOString(), lastResult: result } });
        setAutoCollectionStatus({ running: false, phase: 'complete', done: 11, total: 11, current: `Built ${result.total} collections`, lastResult: result, error: null });
        io.emit('collections:rebuilt', result);
        console.log(`[Collections] ${source}: built ${result.total} collections (${result.categories} genre categories)`);
        return result;
      } catch (error) {
        const message = error?.message || String(error);
        setAutoCollectionStatus({ running: false, phase: 'error', current: message, error: message });
        console.error('[Collections] build failed:', message);
        throw error;
      } finally {
        autoCollectionPromise = null;
      }
    })();
    return autoCollectionPromise;
  };

  /** Starts one of Orion's own workers the way the browser does; it goes on by itself. */
  async function startWorker(route) {
    const response = await fetch(`http://127.0.0.1:3001${route}`, { method: 'POST', headers: { 'X-Orion-Internal': '1' } });
    if (!response.ok) throw new Error(`${route} returned HTTP ${response.status}`);
    return response.json().catch(() => ({ status: 'started' }));
  }

  // ── runTask — handles all scheduled task types ───────────────────────────
  const runTask = async (task) => {
    const type = (task.type || task.name || '').toLowerCase();
    const storedTask = (db.scheduledTasks || []).find(t => t.id === task.id);
    if (!storedTask) throw new Error(`Scheduled task no longer exists: ${task.id}`);

    // Record the start before any work begins.  A scan or optimization can take
    // longer than the browser request, but the Scheduler page must still show
    // that it actually launched.
    storedTask.lastRun = new Date().toISOString();
    storedTask.lastStatus = 'running';
    delete storedTask.lastError;
    saveDB(true, 'scheduledTasks');
    io.emit('scheduler:taskStart', { id: storedTask.id, name: storedTask.name });
    console.log(`[Scheduler] Running task: ${task.name} (${type})`);

    try {
    if (type.includes('normalize')) {
      // Queue media scheduled in the configured window, then let the
      // Normalizer drain it. Conversion itself is rate-limited by the
      // dispatcher and its playback policy.
      try {
        const http = require('http');
        const body = JSON.stringify({});
        await new Promise((resolve, reject) => {
          const rq = http.request({
            host: '127.0.0.1', port: 3001,
            path: '/api/sf/normalizer/queue-scheduled',
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(body),
              'X-Orion-Internal': '1'
            },
            timeout: 120000
          }, r => {
            let out = '';
            r.on('data', c => out += c);
            r.on('end', () => {
              console.log('[Scheduler] normalize queued:', out.slice(0, 200));
              resolve();
            });
          });
          rq.on('error', reject);
          rq.on('timeout', () => { rq.destroy(); reject(new Error('timeout')); });
          rq.write(body);
          rq.end();
        });
      } catch (e) {
        console.error('[Scheduler] normalize task failed:', e.message);
      }

    } else if (type.includes('scan') && !type.includes('metadata')) {
      // Look only at folders that changed since the last check.
      await libraryWatcher().checkNow();

    } else if (type.includes('artwork')) {
      storedTask.lastResult = await collectArtwork();

    } else if ((type.includes('metadata') || type.includes('refresh')) && !type.includes('musicvideo')) {
      // Re-queue all items missing metadata
      for (const libType of ['movies','tvShows','music','musicVideos']) {
        // A movie or show that only lacks its poster is a matter for the poster search, which never takes another title's.
        const missing = (db[libType]||[]).filter(i => !i.metadataFetched || (!i.thumbnail && libType !== 'movies' && libType !== 'tvShows'));
        if (missing.length) queueMetadata(missing, libType, { force: true });
      }
      void realPosters.run();

    } else if (type.includes('collection')) {
      io.emit('collections:rebuilding');
      storedTask.lastResult = await runAutoCollectionBuild('scheduler');

    } else if (type.includes('backup')) {
      const OrionDB = require('./database');
      const backed = OrionDB.backup(PATHS.DATA_DIR);
      if (backed) console.log(`[Scheduler] Backup written: ${backed}`);

    } else if (type.includes('optimize')) {
      // [DBOPT_v1] full cleanup
      const fs = require('fs');
      const pathMod = require('path');
      const summary = { startTime: Date.now() };
      for (const libType of ['movies','tvShows','music','musicVideos']) {
        const before = (db[libType] || []).length;
        if (!before) continue;
        const kept = (db[libType] || []).filter(it => {
          const fp = it && (it.filePath || it.path);
          if (!fp) return true;
          try { return fs.existsSync(fp); } catch { return true; }
        });
        const dropped = before - kept.length;
        if (dropped > 0) {
          db[libType] = kept;
          saveDB(true, libType);
          summary['lib_' + libType + '_dropped'] = dropped;
        }
      }
      try {
        const sf = require('./streamforge');
        if (typeof sf.cleanupPresegOrphans === 'function') {
          summary.preseg_dropped = sf.cleanupPresegOrphans();
        }
      } catch (e) { console.error('[Scheduler/optimize] preseg:', e.message); }
      const SF_DIR = dataPath('sf');
      try {
        const tempBase = pathMod.join(SF_DIR, 'preseg_temp');
        const queuePath = pathMod.join(SF_DIR, 'preseg-queue.json');
        let activeIds = new Set();
        if (fs.existsSync(queuePath)) {
          try {
            const q = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
            if (Array.isArray(q)) for (const it of q) if (it && it.mediaId) activeIds.add(it.mediaId);
          } catch {}
        }
        if (fs.existsSync(tempBase)) {
          const cutoff = Date.now() - 24*60*60*1000;
          let deleted = 0;
          for (const ent of fs.readdirSync(tempBase, { withFileTypes: true })) {
            if (!ent.isDirectory()) continue;
            if (activeIds.has(ent.name)) continue;
            const dp = pathMod.join(tempBase, ent.name);
            try {
              const st = fs.statSync(dp);
              if (st.mtimeMs < cutoff) { fs.rmSync(dp, { recursive: true, force: true }); deleted++; }
            } catch {}
          }
          summary.preseg_temp_deleted = deleted;
        }
      } catch (e) { console.error('[Scheduler/optimize] preseg_temp:', e.message); }
      try {
        const presegBase = pathMod.join(SF_DIR, 'preseg');
        const presegPath = pathMod.join(SF_DIR, 'preseg.json');
        let knownIds = new Set();
        if (fs.existsSync(presegPath)) {
          try {
            const pdb = JSON.parse(fs.readFileSync(presegPath, 'utf8'));
            knownIds = new Set(Object.keys(pdb));
          } catch {}
        }
        if (fs.existsSync(presegBase)) {
          let deleted = 0;
          for (const ent of fs.readdirSync(presegBase, { withFileTypes: true })) {
            if (!ent.isDirectory()) continue;
            if (knownIds.has(ent.name)) continue;
            const dp = pathMod.join(presegBase, ent.name);
            try { fs.rmSync(dp, { recursive: true, force: true }); deleted++; } catch {}
          }
          summary.preseg_orphan_deleted = deleted;
        }
      } catch (e) { console.error('[Scheduler/optimize] preseg orphans:', e.message); }
      try {
        const OrionDB = require('./database');
        const dbStats = OrionDB.optimize();
        if (dbStats) {
          summary.vacuum_ok = dbStats.vacuumOk;
          summary.vacuum_bytes_freed = (dbStats.vacuumBefore || 0) - (dbStats.vacuumAfter || 0);
        }
      } catch (e) { console.error('[Scheduler/optimize] DB optimize:', e.message); }
      summary.durationMs = Date.now() - summary.startTime;
      console.log('[Scheduler/optimize] DONE: ' + JSON.stringify(summary));

    } else if (type.includes('clearlog') || type.includes('clear debug')) {
      debugLog.clear();
      console.log('[Scheduler] Debug log cleared');

    } else if (type.includes('checkupdate') || type.includes('check update')) {
      const { version, latest, isNew } = await updates.check();
      storedTask.lastResult = { version, latest, isNew };
      console.log(`[Scheduler] Update check completed: ${isNew ? `${latest} is available` : `${version} is the newest`}`);

    } else if (type.includes('trailer')) {
      storedTask.lastResult = await startWorker('/api/tv-trailers/download-all');

    } else if (type.includes('thumbnail')) {
      storedTask.lastResult = await startWorker('/api/generate-thumbnails');

    } else if (type.includes('musicvideo') || type.includes('music video')) {
      // Queue music video metadata
      const hasLastFm = Boolean(getConfig().lastfmKey);
      const missing = (db.musicVideos||[]).filter(i =>
        !i.metadataFetched || !i.thumbnail || (hasLastFm && !i.artistImage)
      );
      if (missing.length) queueMetadata(missing, 'musicVideos', { force: true });

    } else {
      throw new Error(`No handler is configured for task type "${type}"`);
    }

      storedTask.lastRun = new Date().toISOString();
      storedTask.lastStatus = 'success';
      delete storedTask.lastError;
      saveDB(true, 'scheduledTasks');
      io.emit('scheduler:taskDone', { id: storedTask.id, name: storedTask.name, status: 'success' });
    } catch (error) {
      storedTask.lastRun = new Date().toISOString();
      storedTask.lastStatus = 'error';
      storedTask.lastError = error?.message || String(error);
      saveDB(true, 'scheduledTasks');
      io.emit('scheduler:taskDone', { id: storedTask.id, name: storedTask.name, status: 'error', error: storedTask.lastError });
      console.error(`[Scheduler] ${task.name} failed:`, storedTask.lastError);
      throw error;
    }
  };

  try { api.use('/', require('./routes/scheduler')({ ...deps(), runTask })); } catch(e) { console.error('[Routes] scheduler failed:', e.message); }

  const isNewServer = addDefaultTasks(db);
  const laterTasks = offerLaterTasks(db, { offered: getSettings().offeredTasks, keep: offeredTasks => { updateSettings({ offeredTasks }); saveConfig(); } });
  if (isNewServer || laterTasks.length) saveDB(true, 'scheduledTasks');
  const released = releaseInterruptedTasks(db.scheduledTasks);
  if (released.length) {
    saveDB(true, 'scheduledTasks');
    console.log(`[Scheduler] released tasks cut off by the restart: ${released.join(', ')}`);
  }
  runAgain(db.scheduledTasks, { run: runTask });

  // SCHEDULER_TICK_v1 — fire due tasks every 60s
  setInterval(() => {
    try {
      const tasks = db.scheduledTasks || [];
      const now = new Date();
      const curHour = now.getHours();
      const curMin  = now.getMinutes();
      const minuteStart = new Date(now); minuteStart.setSeconds(0,0);
      const curDate = now.toISOString().slice(0,10);
      for (const task of tasks) {
        if (!task.enabled) continue;
        const st = task.scheduleTime || (task.hour!=null ? `${String(task.hour).padStart(2,'0')}:${String(task.minute||0).padStart(2,'0')}` : '03:00');
        const [taskHour, taskMin] = st.split(':').map(Number);
        if (curHour !== taskHour || curMin !== taskMin) continue;
        const lastRun = task.lastRun ? new Date(task.lastRun) : null;
        if (lastRun && lastRun >= minuteStart) continue;  // already ran this minute
        const sched = (task.schedule || task.frequency || 'daily').toLowerCase();
        let shouldRun = false;
        if (sched === 'hourly')      shouldRun = !lastRun || (now - lastRun) > 50*60*1000;
        else if (sched === 'daily')  shouldRun = true;   // once-per-day guard removed
        else if (sched === 'weekly') shouldRun = !lastRun || (now - lastRun) > 6.5*24*60*60*1000;
        else if (sched === 'monthly')shouldRun = !lastRun || (now - lastRun) > 29*24*60*60*1000;
        if (shouldRun) {
          console.log(`[Scheduler] tick firing: ${task.name}`);
          Promise.resolve(runTask(task)).catch(e => console.error('[Scheduler] task error:', e && e.message));
        }
      }
    } catch (e) { console.error('[Scheduler] tick error:', e.message); }
  }, 60 * 1000);
  console.log('[Scheduler] periodic tick started (60s)');

  // New movies and episodes are added as they arrive, not only at the nightly scan.
  libraryWatcher().start();
  try { api.use('/', require('./routes/stream')(deps())); } catch(e) { console.error('[Routes] stream failed:', e.message); }
  try { api.use('/', require('./routes/trailers')(deps())); } catch(e) { console.error('[Routes] trailers failed:', e.message); }
  try { api.use('/', require('./routes/cinema')(deps())); } catch(e) { console.error('[Routes] cinema failed:', e.message); }
  try { api.use('/', require('./routes/images')(deps())); } catch(e) { console.error('[Routes] images failed:', e.message); }
  try { api.use('/', require('./routes/thumbnails')(deps())); } catch(e) { console.error('[Routes] thumbnails failed:', e.message); }
  try { api.use('/assistant', require('./routes/assistant')(deps())); } catch(e) { console.error('[Routes] assistant failed:', e.message); }
  try {
    const sfFile = path.join(__dirname, 'streamforge.js');
    if (fs.existsSync(sfFile)) {
      // Expose invalidateMediaCache so scanner can call it after scans
      global._sfInvalidateMedia = () => { try { require('./streamforge').invalidateMediaCache(); } catch {} };
      // sfDataDir is configurable — defaults to AppData/Orion/sf if not set
      const cfg = getConfig();
      const sfDataDir = cfg.sfDataDir && cfg.sfDataDir.trim()
        ? cfg.sfDataDir.trim()
        : path.join(PATHS.DATA_DIR, 'sf');
      require('./streamforge')(app, {
        mediaPaths,
        ffmpegPath:  FFMPEG,
        ffprobePath: FFPROBE,
        hwEncoder:   cachedEncoder || 'libx264',
        getEncoder:  () => cachedEncoder || 'libx264',
        DATA_DIR:    sfDataDir,
        orionDb:     db,
        episodeWords,
        playbackCoordinator,
        cinema,
      });
      console.log(`[StreamForge] Mounted at /api/sf — data dir: ${sfDataDir}`);
    }
  } catch(e) { console.warn('[StreamForge] Failed to mount:', e.message); }

  // ── Inline stubs for endpoints not yet extracted ──────────────────────────

  // Live IPTV proxy — transcodes any stream format to HLS for browser playback
  // Handles MPEG-TS, HLS, RTMP, and any format FFmpeg can read
  const liveSessions = {};
  api.get('/stream/live/proxy', async (req, res) => {
    const { url } = req.query;
    if (!url) return res.status(400).json({ error: 'url required' });
    try {
      const decodedUrl = decodeURIComponent(url);
      const { spawn } = require('child_process');
      const ffmpegPath = FFMPEG;
      const encoder = cachedEncoder || 'libx264';
      const args = [
        '-probesize','5000000','-analyzeduration','5000000',
        '-fflags','+genpts+discardcorrupt+nobuffer',
        '-err_detect','ignore_err',
        '-user_agent', 'Orion/1.0 (https://github.com/rpoltera/Orion)',
        '-reconnect','1','-reconnect_streamed','1','-reconnect_delay_max','5',
        '-i', decodedUrl,
        '-map','0:v:0?','-map','0:a:0?',
        '-vcodec','copy',
        '-acodec','aac','-b:a','192k','-ac','2',
        '-avoid_negative_ts','make_zero',
        '-max_interleave_delta','500000000',
        '-f','mpegts','pipe:1'
      ];
      // Try copy mode first — if stream is already H264 this is instant
      // Browser gets MPEG-TS which HLS.js can handle
      res.setHeader('Content-Type','video/mp2t');
      res.setHeader('Cache-Control','no-cache');
      res.setHeader('Access-Control-Allow-Origin','*');
      console.log('[LiveProxy] DEBUG args:', JSON.stringify(args));
      const proc = spawn(ffmpegPath, args, { stdio:['ignore','pipe','pipe'] });
      proc.stdout.pipe(res);
      proc.stderr.on('data', d => {
        const l = d.toString().trim().split('\n').pop();
        if (l && !l.startsWith('frame=') && !l.startsWith('size=')) console.log('[LiveProxy]', l.slice(0,100));
      });
      proc.on('error', err => { if (!res.headersSent) res.status(500).end(); });
      proc.on('exit', () => { if (!res.writableEnded) res.end(); });
      req.on('close', () => { setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, 3000); });
    } catch(e) { if (!res.headersSent) res.status(500).json({ error: e.message }); }
  });

  // ── NAS Shares management ────────────────────────────────────────────────────
  api.get('/nas/shares', (req, res) => {
    try {
      const fstab = fs.readFileSync('/etc/fstab', 'utf8');
      const shares = [];
      for (const line of fstab.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const parts = trimmed.split(/[ \t]+/);
        if (parts.length >= 3 && parts[1] && (parts[2] === 'cifs' || parts[0].startsWith('//'))) {
          // Parse credentials file if present
          let user = '';
          const credMatch = parts[3]?.match(/credentials=([^,]+)/);
          if (credMatch) {
            try {
              const cred = fs.readFileSync(credMatch[1], 'utf8');
              user = cred.match(/username=(.+)/)?.[1]?.trim() || '';
            } catch {}
          } else {
            user = parts[3]?.match(/username=([^,]+)/)?.[1] || '';
          }
          shares.push({
            source: parts[0],
            mountPoint: parts[1],
            type: parts[2],
            options: parts[3] || '',
            user,
            mounted: (() => { try { require('child_process').execFileSync('mountpoint', ['-q', parts[1]], { stdio: 'ignore' }); return true; } catch { return false; } })()
          });
        }
      }
      res.json({ shares });
    } catch(e) { res.status(500).json({ error: e.message }); }
  });

  // Claude sec-fix: run mount/umount without a shell, and only on absolute paths
  const _nasRun = (cmd, mp) => {
    mp = String(mp || '');
    if (!mp.startsWith('/') || mp.includes('..') || /[\s'"`$;&|<>\\]/.test(mp)) throw new Error('invalid mountPoint');
    require('child_process').execFileSync(cmd, [mp]);
  };
  api.post('/nas/shares', (req, res) => {
    const { source, mountPoint, user, password } = req.body;
    if (!source || !mountPoint) return res.status(400).json({ error: 'source and mountPoint required' });
    if (!String(mountPoint).startsWith('/') || String(mountPoint).includes('..') || /[\s'"`$;&|<>\\]/.test(String(mountPoint) + String(source)))
      return res.status(400).json({ error: 'invalid source or mountPoint' });
    if (/[\r\n,]/.test(String(user || '')) || /[\r\n]/.test(String(password || ''))) return res.status(400).json({ error: 'invalid credentials' });
    try {
      // Create mount point
      fs.mkdirSync(mountPoint, { recursive: true });
      // Write credentials file
      const credFile = `/etc/cifs-${mountPoint.replace(/\//g, '-')}.cred`;
      fs.writeFileSync(credFile, `username=${user||'guest'}
password=${password||''}
`, { mode: 0o600 });
      // Add to fstab
      const fstab = fs.readFileSync('/etc/fstab', 'utf8');
      const line = `${source}  ${mountPoint}  cifs  credentials=${credFile},iocharset=utf8,file_mode=0755,dir_mode=0755,noperm,_netdev  0  0
`;
      fs.writeFileSync('/etc/fstab', fstab + line);
      // Mount
      _nasRun('mount', mountPoint);
      res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
  });

  api.delete('/nas/shares', (req, res) => {
    const { mountPoint } = req.body;
    if (!mountPoint) return res.status(400).json({ error: 'mountPoint required' });
    try {
      // Unmount
      try { _nasRun('umount', mountPoint); } catch {}
      // Remove from fstab
      const fstab = fs.readFileSync('/etc/fstab', 'utf8');
      const lines = fstab.split('\n').filter(l => !l.includes(mountPoint));
      fs.writeFileSync('/etc/fstab', lines.join('\n'));
      res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
  });

  api.post('/nas/mount', (req, res) => {
    const { mountPoint } = req.body;
    try {
      _nasRun('mount', mountPoint);
      res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
  });

  api.post('/nas/umount', (req, res) => {
    const { mountPoint } = req.body;
    try {
      _nasRun('umount', mountPoint);
      res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
  });

  // Directory browser — lets the web UI browse server filesystem
  api.get('/browse', async (req, res) => {
    const dirPath = req.query.path || '/';

    // H2 + safety: this endpoint runs as root and reads any path the
    // caller names. Reject traversal sequences, and read asynchronously
    // so a large or unresponsive directory cannot freeze the process.
    if (typeof dirPath !== 'string' || dirPath.includes('..') || dirPath.includes('\0')) {
      return res.status(400).json({ error: 'invalid path' });
    }

    // Root '/' is a special case: rather than listing the filesystem
    // root, return the allowed roots as the starting points.
    if (dirPath === '/') {
      return res.json({
        path: '/',
        dirs: getAllowedBrowseRoots().sort().map(r => ({ name: r, path: r })),
        files: []
      });
    }

    if (!isBrowseAllowed(dirPath)) {
      console.warn('[Security] Blocked /browse outside allowed roots: ' + dirPath);
      return res.status(403).json({
        error: 'path outside allowed roots',
        allowed: getAllowedBrowseRoots()
      });
    }

    try {
      const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
      const dirs = entries
        .filter(e => e.isDirectory() && !e.name.startsWith('.'))
        .map(e => ({
          name: e.name,
          path: require('path').join(dirPath, e.name),
          type: 'directory'
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      res.json({ path: dirPath, dirs, parent: require('path').dirname(dirPath) });
    } catch(e) {
      res.status(400).json({ error: e.message });
    }
  });

  // System stats
  api.get('/system/stats', (_, res) => {
    const os = require('os');
    const mem = process.memoryUsage();
    const cpus = os.cpus();
    const totalMem = os.totalmem(), freeMem = os.freemem();
    res.json({
      uptime: Math.round(process.uptime()),
      cpu: { model: cpus[0]?.model||'Unknown', cores: cpus.length, usagePercent: 0 },
      memory: { totalMB: Math.round(totalMem/1024/1024), usedMB: Math.round((totalMem-freeMem)/1024/1024), freeMB: Math.round(freeMem/1024/1024), usedPercent: Math.round(((totalMem-freeMem)/totalMem)*100), heapUsedMB: Math.round(mem.heapUsed/1024/1024) },
      bandwidth: { currentMbps: 0, totalGB: 0, history: [] },
      streams: { active: 0, queued: 0, max: 3 },
      loadTier: 'normal',
    });
  });
  api.get('/system/clients', (_, res) => res.json({ clients: [], count: 0 }));

  api.use('/', require('./routes/debug')({ debugLog }));

  // Activity log
  const _activityLog = db.activityLog || [];
  api.get('/activity', (req, res) => {
    const limit = parseInt(req.query.limit) || 50;
    res.json(_activityLog.slice(-limit).reverse());
  });
  api.post('/activity', (req, res) => {
    const { mediaId, title, type, action, position, duration } = req.body;
    _activityLog.push({ mediaId, title, type, action, position, duration, ts: new Date().toISOString() });
    if (_activityLog.length > 500) _activityLog.splice(0, _activityLog.length - 500);
    res.json({ ok: true });
  });

  // Server load
  api.get('/server/load', (_, res) => res.json({ tier: { label: 'normal', maxConcurrent: 3, queueMax: 10 }, activeSessions: 0 }));

  // Streams info (track probing)
  api.get('/streams', async (req, res) => {
    const { path: filePath } = req.query;
    if (!mediaPaths.isPlayable(filePath)) return res.json({ audio: [], subtitles: [], chapters: [], duration: 0 });
    try {
      const discImage = isDiscImage(filePath);
      const sendTracks = (err, meta) => {
        if (err) return res.json({ audio: [], subtitles: [], chapters: [], duration: 0 });
        const duration = Number(meta.format?.duration) || 0;
        const audio = (meta.streams || []).filter(s => s.codec_type === 'audio').map((s, i) => ({
          index: i, codec: s.codec_name, language: s.tags?.language || 'und',
          title: s.tags?.title || null, channels: s.channels, default: s.disposition?.default === 1,
        }));
        const subtitles = (discImage ? [] : meta.streams || []).filter(s => s.codec_type === 'subtitle').map((s, i) => ({
          index: i, codec: s.codec_name, language: s.tags?.language || 'und',
          title: s.tags?.title || null, forced: s.disposition?.forced === 1,
        }));
        const chapters = (meta.chapters || []).map(c => ({
          title: c.tags?.title || `Chapter ${c.id + 1}`,
          start: parseFloat(c.start_time) || 0,
          end: parseFloat(c.end_time) || 0,
        }));
        res.setHeader('X-Content-Duration', String(duration));
        res.json({ duration, audio, subtitles, chapters });
      };
      if (discImage) {
        const disc = await probeDiscImage(filePath);
        return sendTracks(null, disc.metadata);
      }
      ffmpeg.ffprobe(filePath, sendTracks);
    } catch(e) { res.json({ audio: [], subtitles: [], chapters: [], duration: 0 }); }
  });

  // Continue watching
  api.get('/continue-watching', (req, res) => {
    const userId = req.query.userId || req.headers['x-user-id'] || 'default';
    const history = db.watchHistory?.[userId] || {};
    const items = [...db.movies, ...db.tvShows]
      .filter(i => i.progress > 30 && !i.watched && history[i.id])
      .sort((a, b) => new Date(b.lastWatched||0) - new Date(a.lastWatched||0))
      .slice(0, 20)
      .map(i => ({ ...i, resumePct: i.resumePct || 0 }));
    res.json({ items });
  });

  // Recently released
  api.get('/recently-released/movies', (req, res) => {
    const days = req.query.days ? parseInt(req.query.days) : (req.query.months ? parseInt(req.query.months)*30 : 90);
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const items = db.movies
      .filter(m => m.releaseDate && m.releaseDate >= cutoff)
      .sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || ''))
      .slice(0, 40);
    res.json({ items, total: items.length });
  });
  api.get('/recently-released/tv', (req, res) => {
    const days = req.query.days ? parseInt(req.query.days) : (req.query.months ? parseInt(req.query.months)*30 : 90);
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const seen = new Set();
    const items = db.tvShows
      .filter(ep => ep.releaseDate && ep.releaseDate >= cutoff)
      .sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || ''))
      .filter(ep => { const k = ep.seriesTitle||ep.showName; if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, 40);
    res.json({ items, total: items.length });
  });

  // Recommendations (shared with the TV Home so every screen shows the same titles)
  const { recommendations } = require('./services/recommendations');
  api.get('/recommendations/:type', (req, res) => {
    res.json({ items: recommendations(db, req.params.type) });
  });

  // IPTV channels — persisted to a dedicated JSON file (not SQLite, avoids table whitelist issues)
  const IPTV_FILE = require('path').join(PATHS.DATA_DIR, 'iptv_channels.json');
  const saveIPTV = () => {
    try { require('fs').writeFileSync(IPTV_FILE, JSON.stringify(db.iptvChannels || []), 'utf8'); }
    catch(e) { console.error('[IPTV] Save failed:', e.message); }
  };
  // Load saved channels on startup
  try {
    const saved = JSON.parse(require('fs').readFileSync(IPTV_FILE, 'utf8'));
    if (Array.isArray(saved)) { db.iptvChannels = saved; console.log(`[IPTV] Loaded ${saved.length} channels from file`); }
  } catch {}

  api.get('/iptv/channels', (_, res) => res.json({ channels: db.iptvChannels || [] }));

  // What the channels show, for the banner and the guide
  const { ChannelGuide, loadedGuide } = require('./services/on-now');
  const { IptvGuide, linksIn } = require('./services/iptv-guide');
  const { LiveChannelGuide } = require('./services/live-channel-guide');
  const liveChannels = () => require('./streamforge').liveChannels();
  const iptvGuide = new IptvGuide({
    file: require('path').join(PATHS.DATA_DIR, 'iptv-guide-links.json'), dataFile: require('path').join(PATHS.DATA_DIR, 'iptv-guide.json'), channels: () => [...(db.iptvChannels || []), ...liveChannels()],
  });
  iptvGuide.start();
  const channelGuide = new ChannelGuide([iptvGuide.source(), loadedGuide(() => require('./streamforge').guide())]);
  api.use(require('./routes/iptv-guide')({ guide: channelGuide, links: iptvGuide, channels: () => db.iptvChannels || [] }));
  require('./streamforge').showLiveGuide(new LiveChannelGuide({ guide: channelGuide, channels: liveChannels }).start());

  // Delete a single channel
  api.delete('/iptv/channels/:id', (req, res) => {
    db.iptvChannels = (db.iptvChannels || []).filter(c => c.id !== req.params.id);
    saveIPTV();
    res.json({ ok: true, total: db.iptvChannels.length });
  });

  // Bulk delete — body: { ids: [...] }
  api.post('/iptv/channels/remove-bulk', (req, res) => {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'ids array required' });
    const idSet = new Set(ids);
    db.iptvChannels = (db.iptvChannels || []).filter(c => !idSet.has(c.id));
    saveIPTV();
    res.json({ ok: true, removed: ids.length, total: db.iptvChannels.length });
  });

  // Clear all channels
  api.delete('/iptv/channels', (req, res) => {
    db.iptvChannels = [];
    saveIPTV();
    res.json({ ok: true });
  });

  // The name is what follows the details; a detail such as a logo's address can hold a comma of its own.
  const nameOn = line => line.replace(/^#EXTINF:?[^,"]*(?:"[^"]*"[^,"]*)*,?/i, '').trim();
  // Many lists hold words such as "InsertLogoHere" where the logo belongs.
  const logoOn = logo => (/^(https?:\/\/|data:image\/|\/)/i.test(String(logo || '').trim()) ? logo.trim() : '');
  // Names saved before that was understood still carry the details in front.
  db.iptvChannels = (db.iptvChannels || []).map(c => ({
    ...c, logo: logoOn(c.logo), name: /="[^"]*",/.test(c.name) ? c.name.slice(c.name.lastIndexOf('",') + 2).trim() || c.name : c.name,
  }));

  /** Adds a playlist's channels that are not in the list yet; null when it is not a playlist. */
  const addPlaylist = raw => {
    if (!raw.replace(/^\uFEFF/, '').trim().startsWith('#EXTM3U')) return null;
    const channels = [];
    const lines = raw.split(/\r?\n/);
    let meta = {};
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('#EXTINF')) {
        const idMatch      = line.match(/tvg-id="([^"]*)"/);
        const logoMatch    = line.match(/tvg-logo="([^"]*)"/);
        const grpMatch     = line.match(/group-title="([^"]*)"/);
        const numMatch     = line.match(/tvg-chno="([^"]*)"/);
        const countryMatch = line.match(/tvg-country="([^"]*)"/);
        const langMatch    = line.match(/tvg-language="([^"]*)"/);
        meta = {
          name:     nameOn(line),
          tvgId:    idMatch      ? idMatch[1]          : '',
          logo:     logoOn(logoMatch?.[1]),
          group:    grpMatch     ? grpMatch[1]         : '',
          num:      numMatch     ? numMatch[1]         : '',
          country:  countryMatch ? countryMatch[1].toUpperCase() : '',
          language: langMatch    ? langMatch[1]        : '',
        };
      } else if (line.startsWith('http') || line.startsWith('rtmp') || line.startsWith('rtp') || line.startsWith('udp')) {
        if (meta.name) {
          channels.push({ id: require('crypto').randomUUID(), name: meta.name, url: line, logo: meta.logo, group: meta.group, tvgId: meta.tvgId, num: meta.num, country: meta.country, language: meta.language });
        }
        meta = {};
      }
    }
    db.iptvChannels = db.iptvChannels || [];
    const existingUrls = new Set(db.iptvChannels.map(c => c.url));
    const newChannels = channels.filter(c => !existingUrls.has(c.url) && existingUrls.add(c.url));
    db.iptvChannels = [...db.iptvChannels, ...newChannels];
    saveIPTV();
    try { iptvGuide.add(linksIn(raw)); } catch (error) { console.warn('[IPTV guide]', error.message); }      // the guide the playlist names
    if (newChannels.length) void iptvGuide.refresh({ all: true }).catch(() => {});
    console.log(`[IPTV] Added ${newChannels.length} channels, total: ${db.iptvChannels.length}`);
    return newChannels.length;
  };

  // A playlist file sent as it is
  api.post('/iptv/upload', multer({ storage: multer.memoryStorage(), limits:{fileSize:50*1024*1024} }).single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const added = addPlaylist(req.file.buffer.toString('utf8'));
    if (added === null) return res.status(400).json({ error: 'Not a valid M3U file' });
    res.json({ ok: true, added, total: db.iptvChannels.length });
  });

  // A playlist from a link, or as text
  api.post('/iptv/load', async (req, res) => {
    try {
      const { url, text } = req.body || {};
      let raw = text || '';
      if (url) {
        const https = require('https'), http = require('http');
        raw = await new Promise((resolve, reject) => {
          const mod = url.startsWith('https') ? https : http;
          const request = mod.get(url, { headers: { 'User-Agent': 'Orion/1.0 (https://github.com/rpoltera/Orion)' } }, (r) => {
            if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
              const mod2 = r.headers.location.startsWith('https') ? https : http;
              mod2.get(r.headers.location, { headers: { 'User-Agent': 'Orion/1.0 (https://github.com/rpoltera/Orion)' } }, (r2) => {
                let d = ''; r2.on('data', c => d += c); r2.on('end', () => resolve(d));
              }).on('error', reject);
            } else {
              let d = ''; r.on('data', c => d += c); r.on('end', () => resolve(d));
            }
          });
          request.on('error', reject);
          request.setTimeout(15000, () => { request.destroy(); reject(new Error('Timeout')); });
        });
      }
      const added = addPlaylist(raw);
      if (added === null) return res.status(400).json({ error: 'Not a valid M3U playlist' });
      res.json({ channels: db.iptvChannels, added, total: db.iptvChannels.length });
    } catch (e) {
      res.status(500).json({ error: 'IPTV load failed: ' + e.message });
    }
  });
  api.get('/iptv/list', (req, res) => {
    const channels = db.iptvChannels || [];
    const m3u = '#EXTM3U\n' + channels.map(c => `#EXTINF:-1 tvg-id="${c.id||''}" tvg-name="${c.name||''}" tvg-logo="${c.logo||''}",${c.name||''}\n${c.url||''}`).join('\n');
    res.setHeader('Content-Type', 'application/x-mpegurl');
    res.send(m3u);
  });

  // ── IPTV channel health check ─────────────────────────────────────────────
  // Tests a single URL with a short timeout — run server-side to bypass CORS.
  // Returns { ok, status, ms } where ok=true means we got any HTTP response.
  api.post('/iptv/check', async (req, res) => {
    const { url } = req.body || {};
    if (!url) return res.status(400).json({ error: 'url required' });
    const https = require('https'), http = require('http');
    const t0 = Date.now();
    try {
      await new Promise((resolve, reject) => {
        const mod = url.startsWith('https') ? https : http;
        const req2 = mod.request(url, {
          method: 'HEAD',
          headers: { 'User-Agent': 'Orion/1.0 (https://github.com/rpoltera/Orion)' },
          timeout: 2000,
        }, (r) => {
          r.destroy(); // don't download body
          const ok = r.statusCode < 500;
          resolve({ ok, status: r.statusCode });
        });
        req2.on('timeout', () => { req2.destroy(); reject(new Error('timeout')); });
        req2.on('error', reject);
        req2.end();
      }).then(({ ok, status }) => {
        res.json({ ok, status, ms: Date.now() - t0 });
      });
    } catch (e) {
      res.json({ ok: false, error: e.message, ms: Date.now() - t0 });
    }
  });

  // Chapters
  api.get('/chapters/:mediaId', (req, res) => {
    const item = [...db.movies, ...db.tvShows].find(i => i.id === req.params.mediaId);
    if (!item) return res.json({ chapters: [], introEnd: 0, outroStart: null });
    res.json({ chapters: item.chapters || [], introEnd: item.introEnd || 0, outroStart: item.outroStart || null });
  });
  api.put('/chapters/:mediaId', (req, res) => {
    const item = [...db.movies, ...db.tvShows].find(i => i.id === req.params.mediaId);
    if (!item) return res.status(404).json({ error: 'Not found' });
    const { chapters, introEnd, outroStart } = req.body;
    if (chapters) item.chapters = chapters;
    if (introEnd !== undefined) item.introEnd = introEnd;
    if (outroStart !== undefined) item.outroStart = outroStart;
    saveDB(false, db.movies.includes(item) ? 'movies' : 'tvShows');
    res.json({ ok: true });
  });

  // Intro detection
  api.get('/intro-detect', (req, res) => res.json({ status: 'idle' }));
  api.post('/intro-detect', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));

  // Logs
  api.get('/logs', (_, res) => res.json({ logs: [] }));
  api.delete('/logs', (_, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));

  // Random media
  api.get('/random/:type', (req, res) => {
    const arr = db[req.params.type] || db.movies;
    res.json(arr[Math.floor(Math.random() * arr.length)] || null);
  });

  // Bandwidth
  api.post('/bandwidth', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.get('/bandwidth', (req, res) => res.json({ history: [] }));

  // Ratings, favorites, queue
  api.get('/ratings/:userId', (req, res) => res.json({}));
  api.put('/ratings/:userId/:mediaId', (req, res) => {
    const item = [...db.movies, ...db.tvShows].find(i => i.id === req.params.mediaId);
    if (item) { item.userRating = req.body.rating; saveDB(false); }
    res.json({ ok: true });
  });
  api.delete('/ratings/:userId/:mediaId', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.get('/favorites/:userId', (req, res) => res.json({ favorites: [] }));
  api.post('/favorites/:userId/:mediaId', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.delete('/favorites/:userId/:mediaId', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.get('/queue/:userId', (req, res) => res.json({ queue: [] }));
  api.put('/queue/:userId', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.delete('/queue/:userId', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));

  // Device
  api.post('/device/register', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.get('/device/profiles', (_, res) => res.json({ profiles: [] }));

  // Webhooks
  api.put('/webhooks', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.post('/webhooks/test', (req, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));

  // Home page
  api.get('/home/:userId', (req, res) => res.json({ sections: [] }));

  // Export
  api.get('/export/watch-history/:userId', (req, res) => res.json({ history: [] }));
  api.get('/export/m3u', (req, res) => { res.setHeader('Content-Type', 'application/x-mpegurl'); res.send('#EXTM3U\n'); });
  api.get('/export/xmltv', (req, res) => { res.setHeader('Content-Type', 'application/xml'); res.send('<?xml version="1.0"?><tv></tv>'); });

  // Search
  api.get('/search', (req, res) => {
    const q = (req.query.q || '').toLowerCase();
    if (!q) return res.json({ results: [] });
    const norm = s => (s||'').toLowerCase();
    const movies = db.movies.filter(m => norm(m.title).includes(q)).slice(0, 10).map(m => ({ ...m, _type: 'movie' }));
    const seen = new Set();
    const shows = db.tvShows.filter(ep => {
      const name = ep.seriesTitle||ep.showName||'';
      if (!norm(name).includes(q) || seen.has(name)) return false;
      seen.add(name); return true;
    }).slice(0, 10).map(ep => ({ ...ep, _type: 'tvShow' }));
    res.json({ results: [...movies, ...shows] });
  });

  // Poster cache
  api.get('/postercache/status', (_, res) => res.json({ status: 'idle', cached: 0 }));
  api.post('/postercache/start', (_, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));

  // Pretranscode
  api.get('/pretranscode/status', (_, res) => res.json({ status: 'idle' }));
  api.post('/pretranscode/start', (_, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.post('/pretranscode/stop', (_, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));

  // Metadata reset per type
  api.post('/library/:type/metadata/reset', async (req, res) => {
    const { type } = req.params;
    if (!db[type]) return res.status(404).json({ error: 'Not found' });
    db[type] = db[type].map(i => ({ ...i, metadataFetched: false, thumbnail: null, backdrop: null, overview: null, rating: null, tmdbId: null }));
    rebuildIndex(type);
    saveDB(true);
    metadataQueue = metadataQueue.filter(e => e.type !== type);
    if (type === 'tvShows') {
      const seen = new Set();
      const reps = db.tvShows.filter(ep => {
        const name = ep.seriesTitle || ep.showName || '';
        if (!name || seen.has(name)) return false;
        seen.add(name); return true;
      });
      metadataQueue.push(...reps.map(item => ({ item, type })));
      console.log(`[Metadata] Reset and requeued ${reps.length} unique shows`);
      res.json({ ok: true, queued: reps.length });
    } else {
      metadataQueue.push(...db[type].map(item => ({ item, type })));
      console.log(`[Metadata] Reset and requeued ${db[type].length} ${type} items`);
      res.json({ ok: true, queued: db[type].length });
    }
    // Explicitly start processing
    if (!_isProcessingQueue) processMetadataQueue();
  });

  // Metadata reset all
  api.post('/library/metadata/reset-all', async (req, res) => {
    metadataQueue = [];
    let total = 0;
    for (const type of ['movies','tvShows','music','musicVideos']) {
      if (db[type]?.length) {
        db[type] = db[type].map(i => ({ ...i, metadataFetched: false, thumbnail: null, backdrop: null, overview: null, rating: null, tmdbId: null }));
        queueMetadata(db[type], type);
        total += db[type].length;
      }
    }
    saveDB(true);
    res.json({ ok: true, queued: total });
  });

  // Cleanup extras
  api.post('/library/cleanup-extras', async (req, res) => {
    const before = db.movies.length;
    db.movies = db.movies.filter(m => !isTrailerOrExtra(m.fileName||''));
    const removed = before - db.movies.length;
    if (removed > 0) { rebuildIndex('movies'); saveDB(true, 'movies'); }
    res.json({ ok: true, removed });
  });

  // Auto collections
  api.get('/autocollections/config', (_, res) => res.json(getConfig().autocollections || {}));
  api.put('/autocollections/config', (req, res) => { updateConfig({ autocollections: { ...(getConfig().autocollections||{}), ...req.body } }); res.json(getConfig().autocollections); });
  api.post('/autocollections/run', (_, res) => {
    runAutoCollectionBuild('manual').catch(() => {});
    res.status(202).json({ ok: true, status: 'started' });
  });
  api.get('/autocollections/status', (_, res) => res.json(autoCollectionStatus));
  api.post('/autocollections/franchises', (_, res) => {
    runAutoCollectionBuild('franchises').catch(() => {});
    res.status(202).json({ ok: true, status: 'started' });
  });
  api.post('/autocollections/refresh-thumbnails', (_, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.get('/autocollections/streaming/status', (_, res) => res.json({ running: false, done: 0, total: 0 }));
  api.post('/autocollections/streaming/run', (_, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.get('/categories', (_, res) => res.json({ categories: db.categories || [] }));

  // TMDB search proxy
  api.get('/tmdb/search', async (req, res) => {
    const { q, type } = req.query;
    if (!q) return res.json({ results: [] });
    try {
      const config = getConfig();
      const key = config.tmdbApiKey || ' ';
      const endpoint = type === 'tv'
        ? `https://api.themoviedb.org/3/search/tv?api_key=${key}&query=${encodeURIComponent(q)}`
        : `https://api.themoviedb.org/3/search/movie?api_key=${key}&query=${encodeURIComponent(q)}`;
      const r = await axiosPool.get(endpoint, { timeout: 8000 });
      res.json(r.data);
    } catch(e) { res.json({ results: [] }); }
  });

  // Local image serving
  const { artworkFile } = require('./services/artwork-cache');
  const IMAGE_CACHE_CONTROL = 'public, max-age=86400, stale-while-revalidate=2592000';
  const sendImage = async (req, res, imgPath) => {
    const file = await artworkFile(imgPath, req.query.w);
    if (file !== imgPath) res.type('image/jpeg');
    res.setHeader('Cache-Control', IMAGE_CACHE_CONTROL);
    res.sendFile(path.resolve(file), { cacheControl: false, dotfiles: 'allow' }, error => {
      if (error && !res.headersSent) res.status(404).end();
    });
  };

  const { posterFile } = require('./services/remote-poster');
  api.get('/poster', async (req, res) => {
    try {
      const file = await posterFile(String(req.query.u || ''));
      if (!file) return res.status(403).end();
      res.setHeader('Cache-Control', IMAGE_CACHE_CONTROL);
      res.sendFile(file, { cacheControl: false, dotfiles: 'allow' });
    } catch (error) {
      console.error('[Poster]', error.message);
      res.status(502).end();
    }
  });

  api.get('/localimage', async (req, res) => {
    const { path: imgPath } = req.query;
    if (!imgPath) return res.status(400).end();
    const ext = path.extname(imgPath).toLowerCase();
    if (!ALLOWED_IMAGE_EXT.has(ext)) return res.status(403).end();
    if (!isPathAllowed(imgPath)) {
      console.warn(`[Security] Blocked /localimage outside allowed roots: ${imgPath}`);
      return res.status(403).end();
    }
    try {
      if (!fs.existsSync(imgPath)) return res.status(404).end();
      const mime = { '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.gif':'image/gif', '.webp':'image/webp', '.bmp':'image/bmp' }[ext] || 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      await sendImage(req, res, imgPath);
    } catch { res.status(404).end(); }
  });

  // Thumb serving
  api.get('/thumb', async (req, res) => {
    const { path: imgPath } = req.query;
    if (!imgPath) return res.status(400).end();
    const ext = path.extname(imgPath).toLowerCase();
    if (!ALLOWED_IMAGE_EXT.has(ext)) return res.status(403).end();
    if (!isPathAllowed(imgPath)) {
      console.warn(`[Security] Blocked /thumb outside allowed roots: ${imgPath}`);
      return res.status(403).end();
    }
    try {
      if (!fs.existsSync(imgPath)) return res.status(404).end();
      res.setHeader('Content-Type', 'image/jpeg');
      await sendImage(req, res, imgPath);
    } catch { res.status(404).end(); }
  });

  api.get('/metadata/status', (_, res) => {
    const moviesFetched = db.movies.filter(m => m.metadataFetched).length;
    const tvFetched = db.tvShows.filter(ep => ep.metadataFetched).length;
    res.json({
      running: _isProcessingQueue,
      movies:  { total: db.movies.length,  fetched: moviesFetched },
      tvShows: { total: db.tvShows.length, fetched: tvFetched },
    });
  });
  api.get('/metadata/providers/status', (_, res) => res.json({ status: 'idle' }));
  api.post('/metadata/providers/refresh', (_, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));
  api.post('/metadata/providers/stop', (_, res) => res.status(501).json({ ok: false, error: 'Not implemented' }));

  // Prerolls
  api.get('/prerolls/next', (_, res) => {
    const prerolls = (db.prerolls || []).filter(p => p.enabled !== false);
    if (!prerolls.length) return res.json(null);
    res.json(prerolls[Math.floor(Math.random() * prerolls.length)]);
  });

  // Overlays
  api.get('/overlays/:id', (req, res) => res.json({ overlay: null }));

  // Subtitles
  const videoOf = id => ['movies', 'tvShows', 'musicVideos'].map(type => (db[type] || []).find(item => item.id === id)).find(Boolean) || findById(id);
  api.use(require('./routes/subtitles')({ find: videoOf, facts: mediaFacts, files: subtitleFiles, added: addedSubtitles }));

  app.use('/api', api);

  // Orion IPTV — standalone kiosk web app (served to the Android/Formuler shell).
  // Mounted before the React build so it is never shadowed by the SPA catch-all.
  // Health reports from the Orion IPTV box app arrive as a query on its logo.
  app.use('/iptv-app/logo.png', (req, res, next) => {
    if (req.query.r) console.log('[Box] ' + ['r','ch','ahead','t','stalls','reconnects','dropped','player','v']
      .map(k => k + '=' + String(req.query[k] || '').replace(/[^\w./-]/g, '').slice(0, 20)).join(' '));
    next();
  });
  const iptvAppPath = path.join(__dirname, 'iptv-app');
  if (fs.existsSync(iptvAppPath)) {
    app.use('/iptv-app', express.static(iptvAppPath));
  }

  // Serve React build
  const buildPath = path.join(__dirname, '..', 'build');
  if (fs.existsSync(buildPath)) {
    // The names of these files change with every version, so a browser may keep them. index.html is asked for each time.
    app.use('/static', express.static(path.join(buildPath, 'static'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(buildPath));
    app.get('*', (req, res) => { if (!req.path.startsWith('/api')) res.sendFile(path.join(buildPath, 'index.html')); else res.status(404).json({ error: 'Not found' }); });
  }

  // Hardware detection (background) — delay to let NVIDIA drivers initialize
  setTimeout(() => {
    detectHardwareAccel().then(enc => { cachedEncoder = enc; console.log('[Server] Hardware encoder:', enc); });
  }, 3000);

  // Queue missing metadata
  setTimeout(async () => {
    // Fast backfill — read each directory once, cache contents, look up in memory
    // Cooperative yielding: this task walks ~39k items doing synchronous disk reads.
    // Without yields it froze the whole server (every channel's HLS handling and
    // the freeze guard) for ~66 s after each boot.
    let _coopT = Date.now();
    const _coop = async () => { if (Date.now() - _coopT > 15) { await new Promise(r => setImmediate(r)); _coopT = Date.now(); } };
    const dirCache = new Map();
    const readDir = (d) => {
      if (dirCache.has(d)) return dirCache.get(d);
      try { const files = new Set(fs.readdirSync(d).map(f => f.toLowerCase())); dirCache.set(d, files); return files; }
      catch(e) { dirCache.set(d, new Set()); return new Set(); }
    };
    const POSTER_NAMES = ['poster.jpg','poster.png','folder.jpg','folder.png','cover.jpg','cover.png'];
    const FANART_NAMES = ['fanart.jpg','fanart.png','backdrop.jpg','backdrop.png','background.jpg'];
    const findImg = (dirs, names) => {
      for (const dir of dirs) {
        const files = readDir(dir);
        for (const n of names) { if (files.has(n)) return path.join(dir, n); }
      }
      return null;
    };

    let localUpdated = 0;
    for (const type of ['movies','tvShows','music','musicVideos']) {
      for (const item of (db[type]||[])) {
        await _coop();
        if ((item.thumbnail && item.backdrop) || !item.filePath) continue;
        try {
          const episodeDir = path.dirname(item.filePath);
          const showDir    = path.dirname(episodeDir);
          const dirs = showDir !== episodeDir ? [showDir, episodeDir] : [episodeDir];
          if (!item.thumbnail) {
            const p = findImg(dirs, POSTER_NAMES);
            if (p) { item.thumbnail = `/api/localimage?path=${encodeURIComponent(p)}`; localUpdated++; }
          }
          if (!item.backdrop) {
            const f = findImg(dirs, FANART_NAMES);
            if (f) item.backdrop = `/api/localimage?path=${encodeURIComponent(f)}`;
          }
        } catch(e) {}
      }
    }
    dirCache.clear();
    if (localUpdated > 0) {
      saveDB(true);
      invalidateGroupedCache();
      console.log(`[Startup] Backfilled local images for ${localUpdated} items`);
    } else {
      console.log(`[Startup] No local images found to backfill`);
    }

    // NFO backfill — read NFO files for items that haven't had metadata fetched yet
    const NFO_TAG  = (xml, n) => { const m = xml.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)<\\/${n}>`, 'i')); return m ? m[1].trim() : null; };
    const NFO_TAGS = (xml, n) => { const rx = new RegExp(`<${n}[^>]*>([\\s\\S]*?)<\\/${n}>`, 'gi'); const r = []; let m; while ((m = rx.exec(xml))) r.push(m[1].trim()); return r; };
    let nfoUpdated = 0;
    for (const type of ['movies','tvShows','music','musicVideos']) {
      for (const item of (db[type]||[])) {
        await _coop();
        if (item.metadataFetched || !item.filePath) continue;
        const base = path.basename(item.filePath, path.extname(item.filePath));
        const dir  = path.dirname(item.filePath);
        const par  = path.dirname(dir);
        const nfoCandidates = [
          path.join(dir, `${base}.nfo`),
          path.join(dir, 'movie.nfo'), path.join(dir, 'tvshow.nfo'),
          path.join(par, 'tvshow.nfo'), path.join(par, 'movie.nfo'),
        ];
        let xml = null;
        for (const c of nfoCandidates) { try { xml = fs.readFileSync(c, 'utf8'); break; } catch {} }
        if (!xml) continue;
        const title = NFO_TAG(xml, 'title');
        if (!title) continue;
        item.title    = item.title || title;
        item.overview = item.overview || NFO_TAG(xml, 'plot') || NFO_TAG(xml, 'outline');
        item.year     = item.year   || parseInt(NFO_TAG(xml, 'year')    || '') || null;
        item.rating   = item.rating || parseFloat(NFO_TAG(xml, 'rating') || '') || null;
        item.runtime  = item.runtime|| parseInt(NFO_TAG(xml, 'runtime') || '') || null;
        if (!item.genres?.length)  item.genres  = NFO_TAGS(xml, 'genre').filter(Boolean);
        // Merge <studio> and <network> — NFO files use both depending on scraper
        const nfoStudios  = NFO_TAGS(xml, 'studio').filter(Boolean);
        const nfoNetworks = NFO_TAGS(xml, 'network').filter(Boolean);
        const nfoTags     = NFO_TAGS(xml, 'tag').filter(Boolean); // Kodi collection tags
        const combined = [...new Set([...(item.studios||[]), ...nfoStudios, ...nfoNetworks])];
        if (combined.length) item.studios = combined;
        if (nfoTags.length && !item.tags?.length) item.tags = nfoTags;
        item.tmdbId   = item.tmdbId || NFO_TAG(xml, 'tmdbid');
        item.metadataFetched = true;
        nfoUpdated++;
      }
    }
    if (nfoUpdated > 0) {
      saveDB(true);
      invalidateGroupedCache();
      console.log(`[Startup] Loaded metadata from NFO files for ${nfoUpdated} items`);
    }

    // Queue metadata for items STILL missing it (no NFO found)
    _isProcessingQueue = false;
    for (const type of ['movies','tvShows','music','musicVideos']) {
      const items = (db[type]||[]).filter(i => !i.metadataFetched && i.title);
      if (items.length) {
        console.log(`[Startup] ${items.length} ${type} items without NFO — queuing API fetch`);
        queueMetadata(items, type);
      }
    }
  }, 90000);

  // TV show name merge by tmdbId
  setTimeout(() => {
    try {
      const byTmdb = new Map();
      for (const ep of db.tvShows) {
        if (!ep.tmdbId) continue;
        const key = String(ep.tmdbId);
        if (!byTmdb.has(key)) byTmdb.set(key, new Map());
        const name = ep.seriesTitle||ep.showName||'';
        if (name) byTmdb.get(key).set(name, (byTmdb.get(key).get(name)||0)+1);
      }
      let merged = 0;
      for (const [, names] of byTmdb) {
        if (names.size < 2) continue;
        const primary = [...names.entries()].sort((a,b)=>b[1]-a[1])[0][0];
        const others = [...names.keys()].filter(n=>n!==primary);
        for (const ep of db.tvShows) {
          const n = ep.seriesTitle||ep.showName||'';
          if (others.includes(n)) { if (ep.seriesTitle) ep.seriesTitle=primary; else ep.showName=primary; merged++; }
        }
      }
      if (merged) { saveDB(true,'tvShows'); console.log(`[Merge] ${merged} episodes re-assigned`); }
      else console.log('[Merge] No duplicate tmdbId shows found');
    } catch(e) { console.error('[Merge] Error:', e.message); }
  }, 5000);

  server.listen(SERVER_PORT, () => {
    console.log(`[Orion] Running on http://localhost:${SERVER_PORT}`);
    playerSite.follow();
    console.log(`[Orion] Movies: ${db.movies.length} | TV: ${db.tvShows.length} | Users: ${db.users.length}`);
  });

  // [RESTART-SURVIVE] orion.service uses KillMode=process: only this process is signalled, so channel
  // ffmpegs keep running and the next process adopts them. Other children (preseg builds, probes)
  // are ended here. Exit is forced after 3 s so idle keep-alive connections cannot hold up a restart.
  const _shutdown = () => {
    try { require('./loop-watchdog').stop(); } catch (_) {}
    try { require('./restart-survival').killNonChannelChildren(); } catch (_) {}
    saveDB(true);
    playerSite.close({ now: true });
    server.close(() => process.exit(0));
    try { server.closeAllConnections(); } catch (_) {}      // a stream that is still open would hold up the stop
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT',  _shutdown);
  process.on('SIGTERM', _shutdown);
}

process.on('uncaughtException',  err    => console.error('[FATAL]', err.message, err.stack));
process.on('unhandledRejection', reason => console.error('[FATAL] Unhandled rejection:', reason));

start().catch(err => { console.error('[FATAL] Startup failed:', err.message); process.exit(1); });

module.exports = { app, server, io, db };
