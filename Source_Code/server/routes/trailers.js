'use strict';
/**
 * Orion Trailer Routes
 * /api/trailers/*, /api/tv-trailers/*, /api/trailer-file, /api/tmdb/tv-videos/*
 * Trailers lie in the library's own folders. Getting more of them is the clip source's work.
 */

const express        = require('express');
const path           = require('path');
const tvClip = require('../services/tv-clip');
const fs             = require('fs');
const clipSource     = require('../services/clip-source');
const { axiosPool }  = require('../services/metadata');

module.exports = function trailerRoutes(deps) {
  const {
    db, PATHS, findById,
    ffmpegStatic, _trailerOverrides, _blockedVideoIds, getConfig, movieScenes,
  } = deps;

  const router = express.Router();
  const TRAILER_CACHE_DIR = PATHS.TRAILER_CACHE_DIR;

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** Serve a file with range support. */
  function serveFile(res, req, filePath, cacheControl = 'no-cache') {
    const size = fs.statSync(filePath).size;
    const range = req.headers.range;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', cacheControl);
    if (range) {
      const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
      const start = parseInt(startStr, 10);
      const end   = endStr ? parseInt(endStr, 10) : size - 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      res.setHeader('Content-Length', end - start + 1);
      const s = fs.createReadStream(filePath, { start, end });
      s.on('error', () => { if (!res.writableEnded) res.end(); });
      s.pipe(res);
      req.on('close', () => s.destroy());
    } else {
      res.setHeader('Content-Length', size);
      const s = fs.createReadStream(filePath);
      s.on('error', () => { if (!res.writableEnded) res.end(); });
      s.pipe(res);
    }
  }

  /**
   * Roku preview audio is more restrictive than Chromium.  Cached trailers
   * can contain HE-AAC, surround AAC, Opus, or an audio layout the Roku Video
   * node silently drops.  Create one reusable MP4 with baseline H.264 and
   * AAC-LC stereo at 48 kHz before handing it to a Roku client.
   */
  async function serveRokuTrailer(req, res, filePath) {
    const ready = await tvClip.prepare(TRAILER_CACHE_DIR, ffmpegStatic || 'ffmpeg', filePath);
    if (!ready) return res.status(500).json({ error: 'Could not prepare Roku trailer audio' });
    return serveFile(res, req, ready, 'public, max-age=86400');
  }

  /** Get the root show folder from any episode filePath. */
  function showDirOf(filePath) {
    const d = path.dirname(filePath);
    return /season|series|disc|^s\d+/i.test(path.basename(d)) ? path.dirname(d) : d;
  }

  const anyOf = list => list[Math.floor(Math.random() * list.length)];

  /** Trailer ids saved in a folder. */
  async function localTrailers(folder) {
    const names = await fs.promises.readdir(folder).catch(() => []);
    return names.map(name => /^trailer-([A-Za-z0-9_-]+)\.mp4$/.exec(name)?.[1]).filter(Boolean);
  }

  /**
   * One of the entries that has a trailer, each as likely as the next: tries them in random order until look() finds
   * one. Reading every folder first froze the whole server for ten seconds each time a TV opened Home (2026-12-27).
   */
  async function pickAtRandom(entries, look) {
    const left = [...entries];
    while (left.length) {
      const at = Math.floor(Math.random() * left.length);
      const entry = left[at];
      left[at] = left[left.length - 1];
      left.pop();
      const found = await look(entry);
      if (found) return found;
    }
    return null;
  }

  function getShowDir(showName) {
    const ep = db.tvShows.find(e => (e.seriesTitle || e.showName) === showName && e.filePath);
    if (!ep?.filePath) return null;
    return showDirOf(ep.filePath);
  }

  /** Find trailer-*.mp4 files in a show folder. Returns array of videoIds. */
  function findLocalTrailers(showDir) {
    if (!showDir) return [];
    try {
      return fs.readdirSync(showDir)
        .filter(f => /^trailer-[A-Za-z0-9_-]+\.mp4$/.test(f))
        .map(f => f.match(/^trailer-([A-Za-z0-9_-]+)\.mp4$/)[1]);
    } catch { return []; }
  }

  function decodeNfoText(value = '') {
    return String(value)
      .replace(/^<!\[CDATA\[|\]\]>$/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;|&#39;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .trim();
  }

  function nfoTag(xml, tag) {
    const match = String(xml || '').match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return match ? decodeNfoText(match[1]) : '';
  }

  /** Read show metadata from tvshow.nfo (or a folder-level .nfo fallback). */
  async function readFolderNfo(showDir) {
    if (!showDir) return {};
    try {
      const files = await fs.promises.readdir(showDir);
      const nfoName = files.find(name => name.toLowerCase() === 'tvshow.nfo')
        || files.find(name => name.toLowerCase().endsWith('.nfo') && !/s\d+e\d+/i.test(name));
      if (!nfoName) return {};
      const xml = await fs.promises.readFile(path.join(showDir, nfoName), 'utf8');
      const premiered = nfoTag(xml, 'premiered') || nfoTag(xml, 'aired');
      let artwork = nfoTag(xml, 'thumb') || nfoTag(xml, 'poster');
      if (artwork && !/^https?:\/\//i.test(artwork)) {
        const artworkPath = path.isAbsolute(artwork) ? artwork : path.join(showDir, artwork);
        artwork = await fs.promises.access(artworkPath).then(() => true, () => false)
          ? `/api/localimage?path=${encodeURIComponent(artworkPath)}`
          : '';
      }
      return {
        title: nfoTag(xml, 'title') || nfoTag(xml, 'showtitle'),
        year: nfoTag(xml, 'year') || (premiered.match(/^\d{4}/)?.[0] || ''),
        description: nfoTag(xml, 'plot') || nfoTag(xml, 'outline'),
        rating: nfoTag(xml, 'mpaa') || nfoTag(xml, 'certification'),
        thumbnail: artwork,
      };
    } catch (error) {
      console.warn(`[TV Trailers] Could not read NFO in ${showDir}: ${error.message}`);
      return {};
    }
  }

  /** A whole clip: an interrupted download leaves less. */
  function isClip(filename) {
    try { return fs.statSync(filename).size > 100000; } catch { return false; }
  }

  const clips = clipSource.open({ ...deps, router, serveFile, isClip, getShowDir, findLocalTrailers });

  // ── Movie trailer management ───────────────────────────────────────────────

  router.get('/tmdb/videos/:tmdbId', async (req, res) => {
    const { tmdbId } = req.params;
    try {
      const key = getConfig().tmdbApiKey;
      if (!key || !/^\d+$/.test(tmdbId)) return res.json({ videos: [], tmdbId });
      const url = `https://api.themoviedb.org/3/movie/${tmdbId}/videos`;
      const { data } = await axiosPool.get(url, { params: { api_key: key }, timeout: 8000 });
      const videos = (data.results || []).filter(video => ['Trailer', 'Teaser'].includes(video.type));
      return res.json({ videos, tmdbId });
    } catch {
      return res.json({ videos: [], tmdbId });
    }
  });

  router.get('/trailers/:movieId', async (req, res) => {
    const movie = findById('movies', req.params.movieId);
    if (!movie?.filePath) return res.json({ trailers: [] });
    const movieDir = path.dirname(movie.filePath);
    try {
      // H2: media lives on NFS here; a sync readdir blocks every other
      // request while the mount responds.
      const files = (await fs.promises.readdir(movieDir))
        .filter(f => f.match(/^trailer-[A-Za-z0-9_-]+\.mp4$/))
        .map(f => ({ file: f, url: `/api/trailer-file?movieId=${req.params.movieId}&file=${encodeURIComponent(f)}` }));
      res.json({ trailers: files });
    } catch { res.json({ trailers: [] }); }
  });

  // Random cached movie trailer for the Roku Movies hub.
  router.get('/movie-trailers-random', async (req, res) => {
    const movies = (db.movies || []).filter(movie => movie?.filePath && movie.id !== undefined && movie.id !== null);
    const trailer = await pickAtRandom(movies, async movie => {
      const movieDir = path.dirname(movie.filePath);
      const videoId = anyOf(await localTrailers(movieDir));
      if (!videoId) return null;
      const nfo = await readFolderNfo(movieDir);
      const folderName = path.basename(movieDir);
      return {
        movieId: String(movie.id),
        title: nfo.title || movie.title || movie.name || folderName || 'Movie',
        folderName,
        description: nfo.description || movie.overview || movie.description || movie.summary || movie.plot || '',
        thumbnail: nfo.thumbnail || movie.poster || movie.thumbnail || movie.backdrop || '',
        year: nfo.year || movie.year || null,
        rating: nfo.rating || movie.contentRating || '',
        url: `/api/movie-trailer-roku?movieId=${encodeURIComponent(String(movie.id))}&file=${encodeURIComponent(`trailer-${videoId}.mp4`)}`,
      };
    });
    res.set('Cache-Control', 'no-store').json({ trailer });
  });

  router.get('/movie-trailer-roku', async (req, res) => {
    const { movieId, file } = req.query;
    if (!movieId || !file || !/^trailer-[A-Za-z0-9_-]+\.mp4$/.test(file)) {
      return res.status(400).json({ error: 'movieId and valid trailer file required' });
    }
    const movie = findById('movies', movieId);
    if (!movie?.filePath) return res.status(404).json({ error: 'Movie not found' });
    const filePath = path.join(path.dirname(movie.filePath), file);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Trailer not cached' });
    await serveRokuTrailer(req, res, filePath);
  });

  router.get('/trailer-file', (req, res) => {
    const { movieId, showName, file } = req.query;
    if (!file || !/^trailer-[A-Za-z0-9_-]+\.mp4$/.test(file)) return res.status(400).json({ error: 'Invalid file' });
    let dir = null;
    if (movieId)  { const m = findById('movies', movieId); if (m?.filePath) dir = path.dirname(m.filePath); }
    if (!dir && showName) dir = getShowDir(decodeURIComponent(showName));
    if (!dir) return res.status(404).json({ error: 'Media not found' });
    const filePath = path.join(dir, file);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
    serveFile(res, req, filePath, 'public, max-age=86400');
  });

  // ── TV Trailer overrides ───────────────────────────────────────────────────

  router.get('/tv-trailers/override/:showName', (req, res) => {
    const showName = decodeURIComponent(req.params.showName);
    const override = _trailerOverrides?.[showName] || db.tvShows.find(e => (e.seriesTitle || e.showName) === showName)?.trailerOverride || null;
    res.json({ trailerOverride: override });
  });

  // ── GET /api/tv-trailers/:showName ────────────────────────────────────────
  // The one the owner picked, then a trailer-*.mp4 in the show's folder, then scenes from an episode (or, for a viewer who
  // asked for a trailer, whatever the clip source finds).

  /** In place of a trailer: scenes from a random episode of the show, as a playlist. filesOnly: for browsers, which play files. */
  async function sceneTrailers(showName, filesOnly) {
    if (filesOnly) return [];
    const episodes = db.tvShows.filter(episode => episode.filePath && (episode.seriesTitle || episode.showName) === showName);
    const episode = episodes[Math.floor(Math.random() * episodes.length)];
    const id = episode && movieScenes ? await movieScenes.open(episode.filePath).catch(() => null) : null;
    return id ? [{ videoId: id, url: `/api/roku/scenes/${id}/index.m3u8` }] : [];
  }

  router.get('/tv-trailers/:showName', async (req, res) => {
    const showName = decodeURIComponent(req.params.showName);

    const scenes = async () => res.json({ trailers: await sceneTrailers(showName, req.query.files === '1') });
    const cachedOnly = req.query.cachedOnly === '1';
    const showDir = getShowDir(showName);

    const picked = _trailerOverrides?.[showName] || db.tvShows.find(ep => (ep.seriesTitle || ep.showName) === showName)?.trailerOverride;
    const pickedUrl = _blockedVideoIds?.has(picked) ? null : clips.addressOf(showName, picked);
    if (pickedUrl) {
      const isHere = isClip(path.join(TRAILER_CACHE_DIR, `${picked}.mp4`)) || (showDir && isClip(path.join(showDir, `trailer-${picked}.mp4`)));
      return cachedOnly && !isHere ? scenes() : res.json({ trailers: [{ videoId: picked, url: pickedUrl }] });
    }

    const [videoId] = findLocalTrailers(showDir);
    if (videoId) return res.json({ trailers: [{ videoId, url: `/api/tv-trailer-roku?showName=${encodeURIComponent(showName)}&videoId=${videoId}` }] });

    // Browsing previews only look up existing clips. Explicit trailer requests can fetch one.
    if (cachedOnly) return scenes();
    const found = await clips.find(showName).catch(error => { console.error('[TV Trailers] Search:', error.message); return null; });
    return res.json({ trailers: found ? [found] : [] });
  });

  // Used by TV clients for the home-screen trailer preview. Each local trailer
  // is resolved through the show folder that contains it, then enriched from
  // that show's Orion database record before it is returned to the Roku.
  router.get('/tv-trailers-random', async (req, res) => {
    const shows = new Map();
    for (const ep of db.tvShows || []) {
      const lookupShowName = ep.seriesTitle || ep.showName;
      if (lookupShowName && ep.filePath && !shows.has(lookupShowName)) shows.set(lookupShowName, ep);
    }
    const trailer = await pickAtRandom([...shows], async ([lookupShowName, ep]) => {
      const showDir = showDirOf(ep.filePath);
      const cached = anyOf(await localTrailers(showDir));
      const videoId = cached || _trailerOverrides?.[lookupShowName] || ep.trailerOverride;
      const fetched = cached ? null : clips.addressOf(lookupShowName, videoId);
      if (!cached && !fetched) return null;
      const nfo = await readFolderNfo(showDir);
      const folderName = path.basename(showDir);
      const showName = nfo.title || folderName || lookupShowName;
      return {
        videoId,
        showName,
        title: showName,
        seriesTitle: showName,
        folderName,
        description: nfo.description || ep.overview || ep.description || ep.summary || ep.plot || '',
        thumbnail: nfo.thumbnail || ep.poster || ep.thumbnail || ep.backdrop || '',
        year: nfo.year || ep.year || null,
        rating: nfo.rating || ep.contentRating || '',
        url: cached
          ? `/api/tv-trailer-roku?showName=${encodeURIComponent(lookupShowName)}&videoId=${encodeURIComponent(videoId)}`
          : fetched,
      };
    });
    res.set('Cache-Control', 'no-store').json({ trailer });
  });

  router.get('/tv-trailer-file', (req, res) => {
    const { showName, videoId } = req.query;
    if (!showName || !videoId) return res.status(400).json({ error: 'showName and videoId required' });
    const showDir  = getShowDir(showName);
    if (!showDir) return res.status(404).json({ error: 'Show not found' });
    const filePath = path.join(showDir, `trailer-${videoId}.mp4`);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Not cached' });
    serveFile(res, req, filePath, 'public, max-age=86400');
  });

  // Roku-only normalized trailer endpoint.  The normal endpoint remains for
  // browsers and existing clients that can decode the original stream.
  router.get('/tv-trailer-roku', async (req, res) => {
    const { showName, videoId } = req.query;
    if (!showName || !videoId) return res.status(400).json({ error: 'showName and videoId required' });
    const showDir = getShowDir(showName);
    if (!showDir) return res.status(404).json({ error: 'Show not found' });
    const filePath = path.join(showDir, `trailer-${videoId}.mp4`);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Not cached' });
    await serveRokuTrailer(req, res, filePath);
  });

  // ── GET /api/tmdb/tv-videos/:tmdbId ───────────────────────────────────────

  router.get('/tmdb/tv-videos/:tmdbId', async (req, res) => {
    try {
      const key = getConfig().tmdbApiKey;
      if (!key) return res.json({ videos: [], tmdbId: req.params.tmdbId });
      const r = await axiosPool.get(`https://api.themoviedb.org/3/tv/${req.params.tmdbId}/videos?api_key=${key}`);
      const videos = (r.data.results || []).filter(v => ['Trailer', 'Teaser'].includes(v.type));
      res.json({ videos, tmdbId: req.params.tmdbId });
    } catch (_) {
      res.json({ videos: [], tmdbId: req.params.tmdbId });
    }
  });

  return router;
};
