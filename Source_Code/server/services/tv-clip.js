'use strict';
/**
 * One reusable copy of a short clip that every TV can play with sound: H.264 with ordinary stereo AAC.
 * Trailers come with sound layouts a Roku silently drops, so they are converted once and kept.
 */
const { quietly: withPatience } = require('../platform');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const jobs = new Map();         // clip key -> the conversion under way

const keyOf = filePath => crypto.createHash('sha1').update(filePath).digest('hex');
const pathOf = (cacheDir, filePath) => path.join(cacheDir, `roku-${keyOf(filePath)}.mp4`);

function isReady(cacheDir, filePath) {
  try { return fs.statSync(pathOf(cacheDir, filePath)).size > 100000; } catch { return false; }
}

/**
 * Resolves to the converted file, or null when it could not be made. quietly: stay out of the way of playback.
 * even: bring its sound to the usual loudness of TV, for clips that come from anywhere.
 */
function prepare(cacheDir, ffmpeg, filePath, { quietly = false, even = false } = {}) {
  const output = pathOf(cacheDir, filePath);
  if (isReady(cacheDir, filePath)) return Promise.resolve(output);
  const key = keyOf(filePath);
  if (!jobs.has(key)) {
    const args = [
      '-hide_banner', '-loglevel', 'error', '-i', filePath,
      '-map', '0:v:0', '-map', '0:a:0?',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
      ...(quietly ? ['-threads', '2'] : []),
      ...(even ? ['-af', 'loudnorm=I=-23:TP=-2:LRA=11'] : []),
      '-c:a', 'aac', '-profile:a', 'aac_low', '-b:a', '160k', '-ac', '2', '-ar', '48000',
      '-movflags', '+faststart', '-f', 'mp4', '-y', `${output}.part`,
    ];
    const command = quietly ? withPatience(15, ffmpeg, args) : [ffmpeg, args];
    jobs.set(key, new Promise(resolve => {
      const child = spawn(...command, { windowsHide: true });
      child.on('error', () => resolve(null));
      child.on('close', code => {
        try {
          if (code !== 0) throw new Error(`ffmpeg ended with ${code}`);
          fs.renameSync(`${output}.part`, output);        // never seen half-written
          resolve(isReady(cacheDir, filePath) ? output : null);
        } catch {
          fs.rm(`${output}.part`, { force: true }, () => resolve(null));
        }
      });
    }).finally(() => jobs.delete(key)));
  }
  return jobs.get(key);
}

const segmentsOf = (cacheDir, key) => path.join(cacheDir, `hls-${key}`);

/** The converted clip cut into HLS pieces, named clip-<clip>-00000.ts. Resolves to true once they are there. */
function cut(cacheDir, ffmpeg, filePath) {
  const key = keyOf(filePath);
  const folder = segmentsOf(cacheDir, key);
  if (fs.existsSync(path.join(folder, 'index.m3u8'))) return Promise.resolve(true);
  if (!jobs.has(folder)) {
    const making = fs.mkdtempSync(`${folder}-`);
    jobs.set(folder, new Promise(resolve => {
      const child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', pathOf(cacheDir, filePath), '-c', 'copy',
        '-f', 'hls', '-hls_time', '2', '-hls_list_size', '0', '-hls_segment_filename', path.join(making, `clip-${key}-%05d.ts`),
        path.join(making, 'index.m3u8')], { windowsHide: true });
      child.on('error', () => resolve(false));
      child.on('close', code => resolve(code === 0));
    }).then(done => {
      if (done) fs.renameSync(making, folder);        // never seen half-cut
      return done;
    }).catch(() => false).finally(() => { jobs.delete(folder); fs.rm(making, { recursive: true, force: true }, () => {}); }));
  }
  return jobs.get(folder);
}

/** Removes everything made of a clip. */
const discard = (cacheDir, filePath) => Promise.all([pathOf(cacheDir, filePath), segmentsOf(cacheDir, keyOf(filePath))]
  .map(made => fs.promises.rm(made, { recursive: true, force: true })));

module.exports = { keyOf, pathOf, isReady, prepare, segmentsOf, cut, discard };
