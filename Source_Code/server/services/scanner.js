'use strict';
/**
 * Orion Scanner Service
 * File system scanning, deduplication, media detection
 */

const { dataPath } = require('../platform');
const path   = require('path');
const fs     = require('fs');
const crypto = require('crypto');
const ffmpeg = require('fluent-ffmpeg');
const { v4: uuidv4 } = require('uuid');

const VIDEO_EXTS = ['.mp4','.mkv','.avi','.mov','.wmv','.flv','.m4v','.ts','.m2ts','.webm','.3gp','.mpg','.mpeg'];
const MOVIE_EXTS = [...VIDEO_EXTS, '.iso'];
const AUDIO_EXTS = ['.mp3','.flac','.aac','.wav','.ogg','.m4a','.wma','.opus','.aiff','.alac'];

const EXTRAS_FOLDERS = /^(featurettes?|extras?|trailers?|interviews?|scenes?|shorts?|behind.the.scenes?|deleted.scenes?|specials?|samples?([,&+ ].*)?|subtitles?|subs?|bonus|behindthescenes|featurette)$/i;

const QUALITY_RANK = {
  '4k': 10, '2160p': 10, 'uhd': 10,
  '1080p': 8, 'bluray': 8, 'remux': 9,
  '720p': 6, 'webrip': 5, 'web-dl': 5, 'webdl': 5,
  '480p': 3, 'dvdrip': 3,
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function getQualityScore(fileName) {
  const lower = (fileName || '').toLowerCase();
  let score = 0;
  for (const [tag, val] of Object.entries(QUALITY_RANK)) {
    if (lower.includes(tag)) score = Math.max(score, val);
  }
  return score;
}

function cleanTitle(filename) {
  filename = filename.replace(/\.iso$/i, '');
  const cleaned = filename
    .replace(/\.(mkv|mp4|avi|mov|wmv|flv|m4v|ts|m2ts|webm|mpeg|mpg|3gp)$/i, '')
    .replace(/\b(1080p|720p|480p|4k|2160p|uhd|bluray|blu-ray|bdrip|brrip|webrip|web-dl|webdl|hdtv|x264|x265|h264|h265|hevc|avc|dvdrip|hdrip|remux|hdr|hdr10|dts|aac|ac3|eac3|truehd|atmos|repack|proper|extended|theatrical|directors\.cut|unrated)\b.*/gi, '')
    .replace(/^(.+?)\s*\(\s*(19|20)\d{2}\s*\)\s*$/, '$1')
    .replace(/^(.+?)\s+(19|20)\d{2}\s*$/, '$1')
    .replace(/[\(\)]+\s*$/, '')
    .replace(/^\s*[\(\)]+/, '')
    .replace(/[_]/g, ' ')
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return filename
      .replace(/\.(mkv|mp4|avi|mov|wmv|flv|m4v|ts|m2ts|webm|mpeg|mpg|3gp)$/i, '')
      .replace(/[_]/g, ' ').replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  }
  return cleaned;
}

// Music-video files are commonly named "Artist - Song Title (Official Video)".
// Keep this parser here so scanning, metadata lookup, and the UI all agree on
// which part is the artist and which is the title.
function cleanMusicVideoTitle(value) {
  return (value || '')
    .replace(/\.(mkv|mp4|avi|mov|wmv|flv|m4v|ts|m2ts|webm|mpeg|mpg|3gp)$/i, '')
    .replace(/\s*[\[(](?:official\s+(?:music\s+)?video|official\s+visualizer|official\s+audio|performance\s+video|lyric\s+video|visualizer|studio\s+video)[\])]\s*/gi, ' ')
    .replace(/[_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseMusicVideoFilename(filename) {
  const base = cleanMusicVideoTitle(filename);
  // Split once. A title can legitimately contain additional dashes.
  const match = base.match(/^\s*(.+?)\s+[-–—]\s+(.+?)\s*$/);
  if (!match) return { artist: null, title: base };
  return {
    artist: match[1].trim() || null,
    title: cleanMusicVideoTitle(match[2]),
  };
}

function inferMusicVideoGenres(libraryRoot, filePath) {
  try {
    const relative = path.relative(libraryRoot, filePath);
    const parts = relative.split(path.sep).slice(0, -1).filter(Boolean);
    // The first directory below the selected Music Videos library is the
    // user's category (Country, Rock, 1980s, etc.).
    const genre = parts.find(part => !part.startsWith('.'));
    return genre ? [genre.replace(/[_]/g, ' ').replace(/\s+/g, ' ').trim()] : [];
  } catch {
    return [];
  }
}

function extractShowName(filePath) {
  const parts = filePath.split(/[/\\]/);
  for (let i = parts.length - 2; i >= 0; i--) {
    const part = parts[i];
    if (!part.match(/^(season|s\d|episode|e\d)/i) && part.length > 2) {
      return part.replace(/[\.\-\_]/g, ' ').replace(/\s+/g, ' ').trim();
    }
  }
  return cleanTitle(parts[parts.length - 1]);
}

function extractYear(str) {
  if (!str) return null;
  const s = str.replace(/\.[^.]+$/, '');
  const parenMatch = s.match(/\(\s*((19|20)\d{2})\s*\)/);
  if (parenMatch) return parseInt(parenMatch[1]);
  const match = s.match(/\b(19|20)\d{2}\b/);
  if (!match) return null;
  const withoutYear = s.replace(match[0], '').replace(/[\s\(\)\._-]/g, '');
  if (!withoutYear) return null;
  return parseInt(match[0]);
}

function isTrailerOrExtra(fileName) {
  if (!fileName) return false;
  const lower = fileName.toLowerCase();
  return lower.startsWith('trailer') ||
    lower.startsWith('featurette') ||
    lower.startsWith('interview') ||
    lower.startsWith('scene') ||
    lower.startsWith('short') ||
    lower.startsWith('behind') ||
    lower.startsWith('deleted') ||
    lower.startsWith('sample') ||
    lower.startsWith('extra') ||
    lower.includes('-trailer') ||
    lower.includes('.trailer.') ||
    /([-.]sample|[(\[]sample[)\]])\.[^.]+$/.test(lower);
}

function getItemMediaDir(filePath, type) {
  if (!filePath) return null;
  try {
    let dir = path.dirname(filePath);
    if (type === 'tvShows') {
      let depth = 0;
      while (depth++ < 5 && /^(season|series|disc|specials|extras|featurettes|s\d+|e\d+|\d{4})$/i.test(path.basename(dir))) {
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    }
    return dir;
  } catch { return null; }
}

// ── Deduplication ─────────────────────────────────────────────────────────────

function deduplicateMedia(items) {
  const groups = new Map();
  const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const item of items) {
    if (isTrailerOrExtra(item.fileName)) continue;
    // Different artists can have videos with the same title.  Including the
    // artist prevents a music-video scan from treating them as duplicates.
    const key = `${norm(item.artist)}__${norm(item.title)}__${item.year || 'unknown'}`;
    if (!groups.has(key)) {
      groups.set(key, { primary: item, versions: [{ filePath: item.filePath, fileName: item.fileName, size: item.size, id: item.id, quality: getQualityScore(item.fileName) }] });
    } else {
      const entry = groups.get(key);
      entry.versions.push({ filePath: item.filePath, fileName: item.fileName, size: item.size, id: item.id, quality: getQualityScore(item.fileName) });
      const best = entry.versions.reduce((a, b) => (b.quality > a.quality || (b.quality === a.quality && b.size > a.size)) ? b : a);
      if (best.id !== entry.primary.id) {
        const bestItem = items.find(i => i.id === best.id);
        if (bestItem) entry.primary = bestItem;
      }
    }
  }
  return Array.from(groups.values()).map(({ primary, versions }) => ({
    ...primary,
    versions: versions.sort((a, b) => (b.size || 0) - (a.size || 0)),
  }));
}

// ── Directory Scanner ─────────────────────────────────────────────────────────

// ORION_MUSIC_TAGS_AND_ART_FIX
const MUSIC_ART_DIR = dataPath('music-art');

function audioTag(tags, ...names) {
  if (!tags) return null;
  const entries = Object.entries(tags);
  for (const wanted of names) {
    const found = entries.find(([key]) => key.toLowerCase() === wanted.toLowerCase());
    if (found && String(found[1] || '').trim()) return String(found[1]).trim();
  }
  return null;
}

function audioNumber(value) {
  const number = parseInt(String(value || '').split('/')[0], 10);
  return Number.isFinite(number) ? number : null;
}

function extractEmbeddedMusicArt(filePath, probe) {
    // ORION_MUSIC_ALBUM_ART_BACKFILL
    // Reuse a cover already extracted for this album before inspecting the
    // current track. Many albums embed artwork in only one audio file.
    fs.mkdirSync(MUSIC_ART_DIR, { recursive: true });
    const key = crypto.createHash('sha1').update(path.dirname(filePath)).digest('hex');
    const output = path.join(MUSIC_ART_DIR, `${key}.jpg`);
    if (fs.existsSync(output)) return Promise.resolve(output);

    const picture = (probe.streams || []).find(stream =>
      stream?.disposition?.attached_pic === 1 ||
      /cover|album/i.test(String(stream?.tags?.title || stream?.tags?.comment || ''))
    );
    if (!picture) return Promise.resolve(null);
  const temporary = path.join(MUSIC_ART_DIR, `${key}.${process.pid}.tmp.jpg`);

  return new Promise(resolve => {
    ffmpeg(filePath)
      .outputOptions(['-map 0:v:0', '-frames:v 1', '-q:v 2'])
      .on('end', () => {
        try { fs.renameSync(temporary, output); resolve(output); }
        catch { try { fs.unlinkSync(temporary); } catch {} resolve(fs.existsSync(output) ? output : null); }
      })
      .on('error', () => { try { fs.unlinkSync(temporary); } catch {} resolve(null); })
      .save(temporary);
  });
}

function readMusicMetadata(filePath, needArtwork) {
  return new Promise(resolve => {
    ffmpeg.ffprobe(filePath, async (error, probe) => {
      if (error || !probe) return resolve(null);
      const streamTags = (probe.streams || []).find(stream => stream.codec_type === 'audio')?.tags || {};
      const tags = { ...streamTags, ...(probe.format?.tags || {}) };
      const date = audioTag(tags, 'date', 'year', 'originaldate');
      const yearMatch = String(date || '').match(/(?:19|20)\d{2}/);
      let artworkPath = null;
      if (needArtwork) artworkPath = await extractEmbeddedMusicArt(filePath, probe);
      resolve({
        title: audioTag(tags, 'title'),
        artist: audioTag(tags, 'artist', 'performer'),
        album: audioTag(tags, 'album'),
        albumArtist: audioTag(tags, 'album_artist', 'albumartist'),
        musicTagGenres: [...new Set(
          (audioTag(tags, 'genre', 'genres') || '')
            .split(/[;\x00]+/).map(value => value.trim()).filter(Boolean)
        )],
        year: yearMatch ? parseInt(yearMatch[0], 10) : null,
        trackNumber: audioNumber(audioTag(tags, 'track', 'tracknumber')),
        discNumber: audioNumber(audioTag(tags, 'disc', 'discnumber')),
        duration: Number.isFinite(Number(probe.format?.duration)) ? Math.round(Number(probe.format.duration)) : null,
        artworkPath,
      });
    });
  });
}

async function scanDirectory(dirPath, type = 'movies', { onProgress, findLocalImages, findLocalMetadata, decodeHtmlEntities, maxDepth = 8 } = {}) {
  const results = [];
  let fileCount = 0;

  const walk = async (currentPath, depth = 0) => {
    if (depth > maxDepth) return;
    let entries;
    try { entries = fs.readdirSync(currentPath, { withFileTypes: true }); }
    catch (err) { console.error(`[Scan] Cannot read: ${currentPath} — ${err.message}`); return; }

    const currentFolderName = path.basename(currentPath);
    const isExtrasFolder = type === 'movies' && EXTRAS_FOLDERS.test(currentFolderName);

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      let fullPath;
      try { fullPath = path.join(currentPath, entry.name); } catch { continue; }

      if (entry.isDirectory()) {
        if (type === 'movies' && EXTRAS_FOLDERS.test(entry.name)) continue;
        await walk(fullPath, depth + 1);
      } else {
        if (isExtrasFolder) continue;
        if (type === 'movies' && isTrailerOrExtra(entry.name)) continue;
        const ext = path.extname(entry.name).toLowerCase();
        // [BAK-FILTER] Skip backup files left over from convert-service
        if (/\.bak\./.test(entry.name) || /\.bak$/.test(entry.name)) continue;
        // [BACKUP-NAME-FILTER] Skip Orion/Tdarr temp and backup copies so they never become library items
        if (/\.orion-(backup|normalizing)\./i.test(entry.name) || /-TdarrCacheFile-/i.test(entry.name)) continue;
        const isVideo = (type === 'movies' ? MOVIE_EXTS : VIDEO_EXTS).includes(ext);
        const isAudio = AUDIO_EXTS.includes(ext);
        if ((type === 'music' && isAudio) || (type !== 'music' && isVideo)) {
          let size = 0;
          try { size = fs.statSync(fullPath).size; } catch {}

          const localImgs = findLocalImages ? findLocalImages(fullPath, type) : null;
          // Audio tags, not movie/TV NFO files, are authoritative for Music.
          const localMeta = type === 'music' ? null : (findLocalMetadata ? findLocalMetadata(fullPath) : null);
          const audioMeta = type === 'music' ? await readMusicMetadata(fullPath, !localImgs?.poster) : null;
          const posterPath = localImgs?.poster || audioMeta?.artworkPath || null;
          const quickPoster = posterPath ? `/api/localimage?path=${encodeURIComponent(posterPath)}` : null;
          const quickBackdrop = localImgs?.fanart ? `/api/localimage?path=${encodeURIComponent(localImgs.fanart)}` : null;

          const dec = decodeHtmlEntities || (s => s);
          const musicVideo = type === 'musicVideos' ? parseMusicVideoFilename(entry.name) : null;
          const inferredGenres = type === 'musicVideos' ? inferMusicVideoGenres(dirPath, fullPath) : [];

          results.push({
            id:         uuidv4(),
            title:      dec(localMeta?.title || audioMeta?.title || musicVideo?.title || cleanTitle(entry.name)),
            artist:     type === 'music' ? (audioMeta?.artist || null) : (type === 'musicVideos' ? (localMeta?.artist || musicVideo?.artist || null) : undefined),
            album:      type === 'music' ? (audioMeta?.album || null) : (type === 'musicVideos' ? (localMeta?.album || null) : undefined),
              albumArtist: type === 'music' ? (audioMeta?.albumArtist || null) : undefined,
              trackNumber: type === 'music' ? (audioMeta?.trackNumber || null) : undefined,
              discNumber: type === 'music' ? (audioMeta?.discNumber || null) : undefined,
            seriesTitle: type === 'tvShows' ? extractShowName(fullPath) : undefined,
            seasonNum: (() => {
              if (type !== 'tvShows') return undefined;
              const parent = path.basename(path.dirname(fullPath));
              const m = parent.match(/^[Ss]eason\s*(\d{1,3})$/) || parent.match(/^[Ss](\d{1,3})$/);
              if (m) return parseInt(m[1]);
              const fm = fullPath.replace(/\\/g,'/').match(/[Ss](\d{1,3})[Ee]\d/);
              return fm ? parseInt(fm[1]) : 1;
            })(),
            fileName:   entry.name,
            filePath:   fullPath,
            ext, size,
            addedAt:    new Date().toISOString(),
            type,
            thumbnail:  quickPoster,
            backdrop:   quickBackdrop,
            overview:   localMeta?.overview || null,
            year:       localMeta?.year || audioMeta?.year || extractYear(entry.name),
            rating:     localMeta?.rating || null,
            runtime:    type === 'music' ? (audioMeta?.duration || null) : (localMeta?.runtime || null),
            genres:     type === 'music' ? (audioMeta?.musicTagGenres?.length ? audioMeta.musicTagGenres : (localMeta?.genres || [])) : (localMeta?.genres?.length ? localMeta.genres : inferredGenres),
            cast:       localMeta?.cast   || [],
            studios:    localMeta?.studios || [],
            tmdbId:     localMeta?.tmdbId  || null,
            imdbId:     localMeta?.imdbId  || null,
            contentRating: localMeta?.mpaa || null,
            metadataFetched: type === 'music'
                ? !!(audioMeta?.title || audioMeta?.artist || audioMeta?.album)
                : (type === 'musicVideos'
                  ? !!(localMeta?.title && localMeta?.artist && localMeta?.year)
                  : !!(localMeta?.title)),
          });

          fileCount++;
          if (fileCount % 50 === 0) {
            await new Promise(r => setImmediate(r));
            if (onProgress) onProgress({ status: `Scanning... ${fileCount} files found`, count: fileCount });
          }
        }
      }
    }
  };

  await walk(dirPath);
  if (type === 'music') {
    // Apply any cover found in an album folder to every track in it.
    // This also fills tracks scanned before the artwork-bearing file.
    for (const item of results) {
      if (item.thumbnail || !item.filePath) continue;
      const key = crypto.createHash('sha1').update(path.dirname(item.filePath)).digest('hex');
      const albumArt = path.join(MUSIC_ART_DIR, `${key}.jpg`);
      if (fs.existsSync(albumArt)) {
        item.thumbnail = `/api/localimage?path=${encodeURIComponent(albumArt)}`;
      }
    }
  }
  return results;
}

// ── Auto-scan (folder mtime watcher) ─────────────────────────────────────────

function getFolderMtime(folderPath) {
  try {
    let latest = fs.statSync(folderPath).mtimeMs;
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    for (const e of entries) {
      if (e.isDirectory()) {
        try {
          const m = fs.statSync(path.join(folderPath, e.name)).mtimeMs;
          if (m > latest) latest = m;
        } catch {}
      }
    }
    return latest;
  } catch { return -1; }
}

module.exports = {
  MOVIE_EXTS,
  VIDEO_EXTS,
  AUDIO_EXTS,
  QUALITY_RANK,
  getQualityScore,
  cleanTitle,
  cleanMusicVideoTitle,
  parseMusicVideoFilename,
  inferMusicVideoGenres,
  extractShowName,
  extractYear,
  isTrailerOrExtra,
  getItemMediaDir,
  deduplicateMedia,
  scanDirectory,
  getFolderMtime,
};
