'use strict';
/**
 * Orion Trailer Routes
 * /api/trailers/*, /api/tv-trailers/*, /api/ytdlp/*, /api/tmdb/tv-videos/*, /api/theme/*
 */

const express        = require('express');
const path           = require('path');
const fs             = require('fs');
const crypto         = require('crypto');
const { exec, spawn } = require('child_process');
const { execFile: _execFile } = require('child_process'); // Claude sec-fix: no shell
const { axiosPool }  = require('../services/metadata');

module.exports = function trailerRoutes(deps) {
  const {
    db, io, saveDB, PATHS, findById,
    ytdlpReady, ensureYtDlp, ffmpegStatic,
    _trailerOverrides, saveTrailerOverrides,
    _blockedVideoIds, saveBlockedVideoIds,
    invalidateGroupedCache, getConfig,
  } = deps;

  const router = express.Router();
  const TRAILER_CACHE_DIR = PATHS.TRAILER_CACHE_DIR;
  const _trailerInProgress = new Set();
  const _rokuTrailerJobs = new Map();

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
    const key = crypto.createHash('sha1').update(filePath).digest('hex');
    const output = path.join(TRAILER_CACHE_DIR, `roku-${key}.mp4`);
    const validOutput = () => {
      try { return fs.statSync(output).size > 100000; } catch { return false; }
    };
    if (validOutput()) return serveFile(res, req, output, 'public, max-age=86400');

    let job = _rokuTrailerJobs.get(key);
    if (!job) {
      job = new Promise(resolve => {
        const args = [
          '-hide_banner', '-loglevel', 'error', '-i', filePath,
          '-map', '0:v:0', '-map', '0:a:0?',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-profile:a', 'aac_low', '-b:a', '160k', '-ac', '2', '-ar', '48000',
          '-movflags', '+faststart', '-y', output,
        ];
        const ff = spawn(ffmpegStatic || 'ffmpeg', args, { windowsHide: true });
        ff.on('error', () => resolve(false));
        ff.on('close', code => resolve(code === 0 && validOutput()));
      }).finally(() => _rokuTrailerJobs.delete(key));
      _rokuTrailerJobs.set(key, job);
    }
    const ready = await job;
    if (!ready) return res.status(500).json({ error: 'Could not prepare Roku trailer audio' });
    return serveFile(res, req, output, 'public, max-age=86400');
  }

  /** Get the root show folder from any episode filePath. */
  function getShowDir(showName) {
    const ep = db.tvShows.find(e => (e.seriesTitle || e.showName) === showName && e.filePath);
    if (!ep?.filePath) return null;
    const d = path.dirname(ep.filePath);
    return /season|series|disc|^s\d+/i.test(path.basename(d)) ? path.dirname(d) : d;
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
  function readFolderNfo(showDir) {
    if (!showDir) return {};
    try {
      const files = fs.readdirSync(showDir);
      const nfoName = files.find(name => name.toLowerCase() === 'tvshow.nfo')
        || files.find(name => name.toLowerCase().endsWith('.nfo') && !/s\d+e\d+/i.test(name));
      if (!nfoName) return {};
      const xml = fs.readFileSync(path.join(showDir, nfoName), 'utf8');
      const premiered = nfoTag(xml, 'premiered') || nfoTag(xml, 'aired');
      let artwork = nfoTag(xml, 'thumb') || nfoTag(xml, 'poster');
      if (artwork && !/^https?:\/\//i.test(artwork)) {
        const artworkPath = path.isAbsolute(artwork) ? artwork : path.join(showDir, artwork);
        artwork = fs.existsSync(artworkPath)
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

  /**
   * Use yt-dlp to search YouTube and return the first matching video ID.
   * Fast — only fetches the ID, does not download.
   */
  function searchYouTubeForTrailer(showName) {
    const ytdlp = ytdlpReady;
    if (!ytdlp) return Promise.resolve(null);
    return new Promise((resolve) => {
      const query = `${showName} official trailer`;
      _execFile(ytdlp, ['--no-playlist', '--quiet', '--get-id', '--', `ytsearch1:${query}`],
        { timeout: 30000, encoding: 'utf8', windowsHide: true },
        (err, stdout) => {
          if (err) { console.warn(`[TV Trailers] YouTube search failed for "${showName}":`, err.message); return resolve(null); }
          resolve(stdout.trim().split('\n')[0] || null);
        }
      );
    });
  }

  /**
   * Claude 2026-11-05: let yt-dlp download and merge the file itself. YouTube now
   * answers 403 when ffmpeg fetches the --get-url links directly.
   * Resolves true when destPath exists and is > 100 KB.
   */
  function _ytdlpDownload(ytdlp, url, destPath, fmt, timeoutMs) {
    const node = process.execPath.replace(/\\/g, '/');
    const tmp  = destPath + '.dl.mp4';
    const args = ['--js-runtimes', `node:${node}`, '--no-playlist', '--quiet', '--no-warnings', '--no-part',
      '-f', fmt, '--merge-output-format', 'mp4', '--force-overwrites', '-o', tmp];
    if (ffmpegStatic) args.push('--ffmpeg-location', ffmpegStatic);
    args.push('--', url);
    return new Promise(resolve => {
      _execFile(ytdlp, args, { timeout: timeoutMs || 180000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err) => {
        let ok = false;
        try { ok = !err && fs.statSync(tmp).size > 100000; } catch {}
        if (ok) { try { fs.renameSync(tmp, destPath); } catch { ok = false; } }
        if (!ok) { try { fs.unlinkSync(tmp); } catch {} if (err) console.warn('[trailer] yt-dlp download failed:', String(err.message).slice(0, 300)); }
        resolve(ok);
      });
    });
  }

  /**
   * Download a YouTube video to destPath using yt-dlp + ffmpeg.
   * Returns true on success.
   */
  async function downloadToFile(videoId, destPath) {
    const ytdlp = ytdlpReady || await ensureYtDlp();
    if (!ytdlp) return false;
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(String(videoId))) return false;
    const ytUrl = `https://www.youtube.com/watch?v=${videoId}`;
    return _ytdlpDownload(ytdlp, ytUrl, destPath, 'bestvideo[height<=720][ext=mp4][vcodec^=avc1][protocol=https]+bestaudio[ext=m4a][protocol=https]/bestvideo[height<=720][ext=mp4][protocol=https]+bestaudio[ext=m4a][protocol=https]/best[height<=720][ext=mp4][protocol=https]');
  }

  /**
   * Full pipeline: search → download → update override → return videoId.
   * Returns videoId string or null.
   */
  async function findAndDownloadTrailer(showName) {
    const videoId = searchYouTubeForTrailer(showName);
    if (!videoId) return null;

    const showDir = getShowDir(showName);
    if (showDir) {
      const destPath = path.join(showDir, `trailer-${videoId}.mp4`);
      if (!fs.existsSync(destPath)) {
        console.log(`[TV Trailers] Downloading trailer for "${showName}" → ${videoId}`);
        await downloadToFile(videoId, destPath);
      }
    }

    // Persist override so we don't re-search next time
    if (_trailerOverrides) _trailerOverrides[showName] = videoId;
    saveTrailerOverrides?.();
    for (const ep of db.tvShows) {
      if ((ep.seriesTitle || ep.showName) === showName) ep.trailerOverride = videoId;
    }
    saveDB(false, 'tvShows');

    return videoId;
  }

  // ── yt-dlp status / install ────────────────────────────────────────────────

  router.get('/ytdlp/status', (req, res) => {
    res.json({ ready: !!ytdlpReady, path: ytdlpReady || null });
  });

  router.post('/ytdlp/install', async (req, res) => {
    try {
      const ytdlp = await ensureYtDlp();
      res.json({ ok: !!ytdlp, path: ytdlp });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // ── Stream trailer via yt-dlp (movies + TV) ────────────────────────────────

  // Orion TV trailer save and download
  const runSavedTrailerFile = require('node:util').promisify(require('node:child_process').execFile);
  const savedTrailerDownloads = new Map();

  function orionSavedTrailerVideoId(address) {
    if (typeof address !== 'string') return null;
    let url;
    try { url = new URL(address.trim()); } catch { return null; }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    let id;
    if (url.hostname === 'youtu.be') {
      id = url.pathname.split('/')[1];
    } else if (['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v');
      else id = url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)\/?$/)?.[1];
    }
    return /^[\w-]{11}$/.test(id) ? id : null;
  }

  function orionSavedTrailerUrl(showName, videoId) {
    const query = new URLSearchParams({ url: 'https://www.youtube.com/watch?v=' + videoId, showName });
    return '/api/ytdlp/stream?' + query;
  }

  function isSavedTrailerCached(filename) {
    try { return fs.statSync(filename).size > 100000; } catch { return false; }
  }

  async function downloadSavedTrailer(videoId, cachePath) {
    const ytdlp = ytdlpReady || await ensureYtDlp();
    if (!ytdlp) throw new Error('Orion could not load yt-dlp.');

    // Keep incomplete downloads out of the shared cache.
    const tempDir = await fs.promises.mkdtemp(path.join(TRAILER_CACHE_DIR, '.download-'));
    try {
      const args = [
        '--js-runtimes', 'node:' + process.execPath,
        '--no-playlist', '--no-progress', '--socket-timeout', '12',
        '--retries', '2', '--fragment-retries', '2',
        '-f', 'bv[height<=720][vcodec^=avc1]+ba[ext=m4a]/b[height<=720][vcodec^=avc1]/b[ext=mp4]',
        '--merge-output-format', 'mp4', '--remux-video', 'mp4',
        '-o', path.join(tempDir, 'trailer.%(ext)s'),
      ];
      if (ffmpegStatic) args.push('--ffmpeg-location', ffmpegStatic);
      args.push('--', 'https://www.youtube.com/watch?v=' + videoId);
      await runSavedTrailerFile(ytdlp, args, { timeout: 90000, windowsHide: true });

      const file = path.join(tempDir, 'trailer.mp4');
      if (!isSavedTrailerCached(file)) throw new Error('yt-dlp did not produce a complete MP4 trailer.');
      await fs.promises.rename(file, cachePath);
    } finally {
      await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  router.get('/ytdlp/stream', async (req, res) => {
    const { url, movieId, showName, prepare } = req.query;
    const videoId = orionSavedTrailerVideoId(url);
    if (!videoId) return res.status(400).json({ error: 'Paste a valid YouTube video link.' });
    if (_blockedVideoIds?.has(videoId)) return res.status(403).json({ error: 'This video is blocked in Orion.' });

    const cachePath = path.join(TRAILER_CACHE_DIR, `${videoId}.mp4`);
    const respond = filename => {
      if (res.destroyed) return;
      if (prepare === '1') return res.json({ ok: true });
      return serveFile(res, req, filename, 'no-cache');
    };
    if (isSavedTrailerCached(cachePath)) return respond(cachePath);

    let nasDir;
    if (movieId) {
      const movie = findById('movies', movieId);
      if (movie?.filePath) nasDir = path.dirname(movie.filePath);
    } else if (typeof showName === 'string') {
      nasDir = getShowDir(showName);
    }
    if (nasDir) {
      const nasCachePath = path.join(nasDir, `trailer-${videoId}.mp4`);
      if (isSavedTrailerCached(nasCachePath)) return respond(nasCachePath);
    }

    try {
      let download = savedTrailerDownloads.get(videoId);
      if (!download) {
        download = downloadSavedTrailer(videoId, cachePath).finally(() => savedTrailerDownloads.delete(videoId));
        savedTrailerDownloads.set(videoId, download);
      }
      await download;
      return respond(cachePath);
    } catch (error) {
      const upstream = String(error.stderr || '').split(/\r?\n/).find(line => line.startsWith('ERROR:'));
      const reason = error.killed ? 'The YouTube trailer download timed out.'
        : upstream ? upstream.replace(/^ERROR:\s*/, '').slice(0, 400)
        : error.code ? 'Orion could not run yt-dlp or write the trailer cache.'
        : error.message;
      console.warn(`[TV Trailers] ${videoId}: ${reason}`);
      if (!res.destroyed) return res.status(error.killed ? 504 : 502).json({ error: reason });
    }
  });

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

  // Orion Home trailer lookup
  router.get('/home-trailer/:movieId', async (req, res) => {
    const movie = findById('movies', req.params.movieId);
    const key = getConfig().tmdbApiKey;
    if (!movie?.title || !key) return res.json({ url: null });
    const metadata = (endpoint, params) => axiosPool.get(`https://api.themoviedb.org/3/${endpoint}`, {
      params: { api_key: key, ...params }, timeout: 4500,
    });
    try {
      let tmdbId = movie.tmdbId;
      if (!/^\d+$/.test(String(tmdbId ?? ''))) {
        const matches = await metadata('search/movie', { query: movie.title, ...(movie.year ? { year: movie.year } : {}) });
        const normalize = value => String(value || '').normalize('NFKC').trim().toLowerCase();
        const title = normalize(movie.title);
        tmdbId = (matches.data.results || []).find(item =>
          (normalize(item.title) === title || normalize(item.original_title) === title) &&
          (!movie.year || String(item.release_date || '').slice(0, 4) === String(movie.year))
        )?.id;
      }
      if (!/^\d+$/.test(String(tmdbId ?? ''))) return res.json({ url: null });
      const result = await metadata(`movie/${tmdbId}/videos`);
      const trailers = (result.data.results || []).filter(video => video.site === 'YouTube' &&
        ['Trailer', 'Teaser'].includes(video.type) && /^[A-Za-z0-9_-]{11}$/.test(video.key) && !_blockedVideoIds?.has(video.key));
      const video = trailers.find(item => item.type === 'Trailer' && item.official)
        || trailers.find(item => item.type === 'Trailer') || trailers[0];
      if (!video) return res.json({ url: null });
      const params = new URLSearchParams({ url: `https://www.youtube.com/watch?v=${video.key}`, movieId: String(movie.id) });
      return res.json({ url: `/api/ytdlp/stream?${params}` });
    } catch {
      return res.json({ url: null });
    }
  });
  // End Orion Home trailer lookup

  router.get('/trailers/:movieId', async (req, res) => {
    const movie = findById('movies', req.params.movieId);
    if (!movie?.filePath) return res.json({ trailers: [] });
    const movieDir = path.dirname(movie.filePath);
    try {
      // H2: media lives on NFS here; a sync readdir blocks every other
      // request while the mount responds.
      const files = (await fs.promises.readdir(movieDir))
        .filter(f => f.match(/^trailer-[A-Za-z0-9_-]+\.mp4$/))
        .map(f => ({ file: f, url: `/api/ytdlp/cached?movieId=${req.params.movieId}&file=${encodeURIComponent(f)}` }));
      res.json({ trailers: files });
    } catch { res.json({ trailers: [] }); }
  });

  // Random cached movie trailer for the Roku Movies hub.
  router.get('/movie-trailers-random', (req, res) => {
    const candidates = [];
    for (const movie of db.movies || []) {
      if (!movie?.filePath || movie.id === undefined || movie.id === null) continue;
      const movieDir = path.dirname(movie.filePath);
      let files = [];
      try { files = fs.readdirSync(movieDir).filter(file => /^trailer-[A-Za-z0-9_-]+\.mp4$/.test(file)); } catch {}
      if (files.length === 0) continue;
      const file = files[Math.floor(Math.random() * files.length)];
      const nfo = readFolderNfo(movieDir);
      const folderName = path.basename(movieDir);
      const title = nfo.title || movie.title || movie.name || folderName || 'Movie';
      candidates.push({
        movieId: String(movie.id),
        title,
        folderName,
        description: nfo.description || movie.overview || movie.description || movie.summary || movie.plot || '',
        thumbnail: nfo.thumbnail || movie.poster || movie.thumbnail || movie.backdrop || '',
        year: nfo.year || movie.year || null,
        rating: nfo.rating || movie.contentRating || '',
        url: `/api/movie-trailer-roku?movieId=${encodeURIComponent(String(movie.id))}&file=${encodeURIComponent(file)}`,
      });
    }
    const trailer = candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : null;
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

  router.get('/ytdlp/cached', (req, res) => {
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

  router.get('/ytdlp/cache', (req, res) => {
    try { const files = fs.readdirSync(TRAILER_CACHE_DIR).filter(f => f.endsWith('.mp4')); res.json({ files, dir: TRAILER_CACHE_DIR, total: files.length }); }
    catch { res.json({ files: [], dir: TRAILER_CACHE_DIR, total: 0 }); }
  });

  router.post('/ytdlp/block/:videoId', (req, res) => {
    const { videoId } = req.params;
    if (!videoId || !/^[A-Za-z0-9_-]+$/.test(videoId)) return res.status(400).json({ error: 'Invalid videoId' });
    _blockedVideoIds?.add(videoId);
    saveBlockedVideoIds?.();
    try { fs.unlinkSync(path.join(TRAILER_CACHE_DIR, `${videoId}.mp4`)); } catch {}

    // Clear any trailerOverride pointing to this video so it won't be served again
    if (_trailerOverrides) {
      for (const [show, vid] of Object.entries(_trailerOverrides)) {
        if (vid === videoId) delete _trailerOverrides[show];
      }
      saveTrailerOverrides?.();
    }
    for (const ep of db.tvShows) {
      if (ep.trailerOverride === videoId) ep.trailerOverride = null;
    }
    saveDB(false, 'tvShows');

    res.json({ ok: true, blocked: videoId });
  });

  router.delete('/ytdlp/cache/:videoId', (req, res) => {
    const { videoId } = req.params;
    if (!videoId || !/^[A-Za-z0-9_-]+$/.test(videoId)) return res.status(400).json({ error: 'Invalid videoId' });
    const deleted = [];
    try { fs.unlinkSync(path.join(TRAILER_CACHE_DIR, `${videoId}.mp4`)); deleted.push(path.join(TRAILER_CACHE_DIR, `${videoId}.mp4`)); } catch {}
    for (const movie of db.movies || []) {
      if (!movie.filePath) continue;
      const nasPath = path.join(path.dirname(movie.filePath), `trailer-${videoId}.mp4`);
      try { fs.unlinkSync(nasPath); deleted.push(nasPath); } catch {}
    }
    res.json({ ok: true, deleted, total: deleted.length });
  });

  // ── TV Trailer overrides ───────────────────────────────────────────────────

  router.get('/tv-trailers/override/:showName', (req, res) => {
    const showName = decodeURIComponent(req.params.showName);
    const override = _trailerOverrides?.[showName] || db.tvShows.find(e => (e.seriesTitle || e.showName) === showName)?.trailerOverride || null;
    res.json({ trailerOverride: override });
  });

  router.post('/tv-trailers/set', async (req, res) => {
    const { showName, youtubeUrl } = req.body || {};
    if (typeof showName !== 'string' || !showName.trim()) return res.status(400).json({ error: 'Show name is required.' });
    const videoId = orionSavedTrailerVideoId(youtubeUrl);
    if (!videoId) return res.status(400).json({ error: 'Paste a valid YouTube video link.' });
    if (_blockedVideoIds?.has(videoId)) return res.status(403).json({ error: 'This video is blocked in Orion.' });

    if (_trailerOverrides) _trailerOverrides[showName] = videoId;
    saveTrailerOverrides?.();

    let updated = 0;
    for (const ep of db.tvShows) {
      if ((ep.seriesTitle || ep.showName) === showName) { ep.trailerOverride = videoId; updated++; }
    }
    if (updated > 0) saveDB(false, 'tvShows');
    invalidateGroupedCache?.();
    res.json({ ok: true, showName, videoId, updated, url: orionSavedTrailerUrl(showName, videoId) });
  });

  // ── GET /api/tv-trailers/:showName ────────────────────────────────────────
  // Priority:
  //   1. trailer-*.mp4 files already in the NAS show folder
  //   2. Manual trailerOverride set via /tv-trailers/set
  //   3. Auto-search YouTube via yt-dlp, download to show folder, set override

  router.get('/tv-trailers/:showName', async (req, res) => {
    const showName = decodeURIComponent(req.params.showName);

    const preferred = _trailerOverrides?.[showName] || db.tvShows.find(ep => (ep.seriesTitle || ep.showName) === showName)?.trailerOverride;
    if (/^[\w-]{11}$/.test(preferred) && !_blockedVideoIds?.has(preferred)) {
      if (req.query.cachedOnly === '1') {
        const folder = getShowDir(showName);
        const local = isSavedTrailerCached(path.join(TRAILER_CACHE_DIR, `${preferred}.mp4`));
        const nas = folder && isSavedTrailerCached(path.join(folder, `trailer-${preferred}.mp4`));
        if (!local && !nas) return res.json({ trailers: [] });
      }
      return res.json({ trailers: [{ videoId: preferred, url: orionSavedTrailerUrl(showName, preferred) }] });
    }

    // 1. NAS show folder — look for existing trailer-*.mp4
    const showDir    = getShowDir(showName);
    const localIds   = findLocalTrailers(showDir);
    if (localIds.length > 0) {
      const videoId = localIds[0];
      console.log(`[TV Trailers] Serving local file for "${showName}": ${videoId}`);
      return res.json({ trailers: [{ videoId, url: `/api/tv-trailer-roku?showName=${encodeURIComponent(showName)}&videoId=${videoId}` }] });
    }

    // Browsing previews only look up existing clips. Explicit trailer requests can download one.
    if (req.query.cachedOnly === '1') return res.json({ trailers: [] });

    // 2. Manual override — skip if the video is blocked
    const override = _trailerOverrides?.[showName] || db.tvShows.find(e => (e.seriesTitle || e.showName) === showName)?.trailerOverride;
    if (override && !_blockedVideoIds?.has(override)) {
      return res.json({ trailers: [{ videoId: override, url: `/api/ytdlp/stream?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + override)}&showName=${encodeURIComponent(showName)}` }] });
    }

    // 3. Auto-search + download (yt-dlp required)
    if (!ytdlpReady) return res.json({ trailers: [] });

    try {
      const videoId = await findAndDownloadTrailer(showName);
      if (!videoId) return res.json({ trailers: [] });

      // Check if we got the file on NAS or just the override
      const updatedIds = findLocalTrailers(showDir);
      const url = updatedIds.length > 0
        ? `/api/tv-trailer-roku?showName=${encodeURIComponent(showName)}&videoId=${videoId}`
        : `/api/ytdlp/stream?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + videoId)}&showName=${encodeURIComponent(showName)}`;

      return res.json({ trailers: [{ videoId, url }] });
    } catch (e) {
      console.error('[TV Trailers] Auto-search error:', e.message);
      return res.json({ trailers: [] });
    }
  });

  // Used by TV clients for the home-screen trailer preview. Each local trailer
  // is resolved through the show folder that contains it, then enriched from
  // that show's Orion database record before it is returned to the Roku.
  router.get('/tv-trailers-random', (req, res) => {
    const candidates = [];
    const seenFolders = new Set();

    for (const ep of db.tvShows) {
      const lookupShowName = ep.seriesTitle || ep.showName;
      if (!lookupShowName) continue;
      const showDir = getShowDir(lookupShowName);
      if (!showDir || seenFolders.has(showDir)) continue;
      seenFolders.add(showDir);

      const nfo = readFolderNfo(showDir);
      const folderName = path.basename(showDir);
      const showName = nfo.title || folderName || lookupShowName;
      const description = nfo.description || ep.overview || ep.description || ep.summary || ep.plot || '';
      const thumbnail = nfo.thumbnail || ep.poster || ep.thumbnail || ep.backdrop || '';
      const year = nfo.year || ep.year || null;
      const rating = nfo.rating || ep.contentRating || '';

      const localIds = findLocalTrailers(showDir);
      if (localIds.length > 0) {
        const videoId = localIds[Math.floor(Math.random() * localIds.length)];
        candidates.push({
          videoId,
          showName,
          title: showName,
          seriesTitle: showName,
          folderName,
          description,
          thumbnail,
          year,
          rating,
          url: `/api/tv-trailer-roku?showName=${encodeURIComponent(lookupShowName)}&videoId=${encodeURIComponent(videoId)}`,
        });
        continue;
      }

      const videoId = _trailerOverrides?.[lookupShowName] || ep.trailerOverride;
      if (videoId) {
        candidates.push({
          videoId,
          showName,
          title: showName,
          seriesTitle: showName,
          folderName,
          description,
          thumbnail,
          year,
          rating,
          url: `/api/ytdlp/stream?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + videoId)}&showName=${encodeURIComponent(lookupShowName)}`,
        });
      }
    }

    const trailer = candidates.length
      ? candidates[Math.floor(Math.random() * candidates.length)]
      : null;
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

  // ── POST /api/tv-trailers/download-all ────────────────────────────────────
  // Called by the scheduler "Download TV Trailers" task.
  // Goes through every unique show, downloads any missing trailer in background.

  let _downloadAllRunning = false;

  router.post('/tv-trailers/download-all', async (req, res) => {
    if (_downloadAllRunning) return res.json({ ok: true, status: 'already running' });
    res.json({ ok: true, status: 'started' });
    _downloadAllRunning = true;

    const uniqueShows = [...new Set(db.tvShows.map(ep => ep.seriesTitle || ep.showName))].filter(Boolean);
    let downloaded = 0, skipped = 0, failed = 0;

    console.log(`[TV Trailers] Batch download starting — ${uniqueShows.length} shows`);
    io.emit('scan:progress', { status: `Downloading TV trailers — 0/${uniqueShows.length}` });

    for (let i = 0; i < uniqueShows.length; i++) {
      const showName = uniqueShows[i];

      // Skip if already have a local file or override
      const showDir  = getShowDir(showName);
      const localIds = findLocalTrailers(showDir);
      const override = _trailerOverrides?.[showName] || db.tvShows.find(e => (e.seriesTitle || e.showName) === showName)?.trailerOverride;

      if (localIds.length > 0 || override) { skipped++; continue; }
      if (!ytdlpReady) { failed++; continue; }

      try {
        const videoId = await findAndDownloadTrailer(showName);
        if (videoId) downloaded++;
        else failed++;
      } catch { failed++; }

      io.emit('scan:progress', { status: `TV trailers: ${i + 1}/${uniqueShows.length} — ${downloaded} downloaded` });
      await new Promise(r => setTimeout(r, 200)); // breathe between shows
    }

    saveDB(true);
    _downloadAllRunning = false;
    const summary = `TV trailer batch done — ${downloaded} downloaded, ${skipped} skipped, ${failed} failed`;
    console.log(`[TV Trailers] ${summary}`);
    io.emit('scan:complete', { type: 'tvTrailers', added: downloaded, total: uniqueShows.length });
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

  // ── GET /api/theme/test ────────────────────────────────────────────────────

  router.get('/theme/test', (req, res) => {
    res.json({ ready: !!ytdlpReady, path: ytdlpReady || null });
  });

  // ── GET /api/theme/:showName ───────────────────────────────────────────────

  router.get('/theme/:showName', async (req, res) => {
    if (!ytdlpReady) return res.status(503).json({ error: 'yt-dlp not installed' });

    const showName  = decodeURIComponent(req.params.showName);
    const safeKey   = showName.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    const themeDir  = path.join(PATHS.DATA_DIR, 'themes');
    const cachePath = path.join(themeDir, `${safeKey}.mp4`);

    function serveTheme() {
      const stat  = fs.statSync(cachePath);
      const range = req.headers.range;
      res.setHeader('Content-Type', 'audio/mp4');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      if (range) {
        const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
        const start = parseInt(startStr, 10);
        const end   = endStr ? parseInt(endStr, 10) : stat.size - 1;
        res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
        fs.createReadStream(cachePath, { start, end }).pipe(res);
      } else {
        res.setHeader('Content-Length', stat.size);
        fs.createReadStream(cachePath).pipe(res);
      }
    }

    if (fs.existsSync(cachePath)) return serveTheme();

    fs.mkdirSync(themeDir, { recursive: true });
    const tmpPath = cachePath + '.tmp';

    try {
      await new Promise((resolve, reject) => {
        const child = spawn(ytdlpReady, [
          '--no-playlist', '--quiet',
          '-f', 'bestaudio[ext=m4a]/bestaudio',
          '--merge-output-format', 'mp4',
          '--ffmpeg-location', ffmpegStatic,
          '-o', tmpPath,
          `ytsearch1:${showName} theme song official`,
        ]);
        const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('timeout')); }, 60000);
        child.stderr.on('data', () => {});
        child.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`yt-dlp exit ${code}`)); });
      });
    } catch (e) {
      try { fs.unlinkSync(tmpPath); } catch (_) {}
      console.warn(`[Theme] ${showName}: ${e.message}`);
      return res.status(404).json({ error: 'Could not download theme song' });
    }

    if (!fs.existsSync(tmpPath)) return res.status(404).json({ error: 'Theme download produced no file' });
    fs.renameSync(tmpPath, cachePath);
    return serveTheme();
  });

  return router;
};
