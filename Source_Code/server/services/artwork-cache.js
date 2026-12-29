// Screen-sized copies of library artwork, kept on disk so each picture is resized once.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { DATA_DIR } = require('../config').PATHS || require('../config');

const CACHE_DIR = path.join(DATA_DIR, 'artwork-cache');
const WIDTHS = new Set([300, 480, 780, 1920]);
const SMALL_ENOUGH = 90 * 1024;
const MAX_FFMPEG = 6;

const jobs = new Map();
const waiting = [];
let active = 0;

function nextJob() {
  if (active >= MAX_FFMPEG || !waiting.length) return;
  active++;
  waiting.shift()(() => { active--; nextJob(); });
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    waiting.push(done => {
      execFile(process.env.FFMPEG_PATH || 'ffmpeg', args, { timeout: 30000 }, error => {
        done();
        if (error) reject(error); else resolve();
      });
    });
    nextJob();
  });
}

// Width filter: an explicit width, or by shape (posters 480, wide backdrops 1920).
// Never enlarges.
function scaleFilter(width) {
  const target = width ? `min(${width},iw)` : "if(gt(iw,ih),min(1920,iw),min(480,iw))";
  return `scale=w='${target}':h=-2`;
}

async function cachedCopy(imagePath, stat, width) {
  const key = crypto.createHash('sha1')
    .update(`art-v1:${imagePath}:${stat.size}:${stat.mtimeMs}:${width || 'auto'}`)
    .digest('hex');
  const folder = path.join(CACHE_DIR, key.slice(0, 2));
  const output = path.join(folder, `${key}.jpg`);
  try {
    await fs.promises.access(output);
    return output;
  } catch {}
  if (jobs.has(key)) return jobs.get(key);
  const job = (async () => {
    await fs.promises.mkdir(folder, { recursive: true });
    const temp = path.join(folder, `${key}.${process.pid}.tmp`);
    try {
      await runFfmpeg(['-v', 'error', '-y', '-i', imagePath, '-frames:v', '1',
        '-vf', scaleFilter(width), '-q:v', '4', '-pix_fmt', 'yuvj420p', '-f', 'mjpeg', temp]);
      await fs.promises.rename(temp, output);
      return output;
    } catch (error) {
      await fs.promises.unlink(temp).catch(() => {});
      throw error;
    }
  })().finally(() => jobs.delete(key));
  jobs.set(key, job);
  return job;
}

// Returns the file to send: a smaller cached copy, or the original when resizing
// is not useful (small file, not a JPEG, ?w=orig) or fails.
async function artworkFile(imagePath, requestedWidth) {
  if (requestedWidth === 'orig' || !/\.jpe?g$/i.test(imagePath)) return imagePath;
  const width = WIDTHS.has(Number(requestedWidth)) ? Number(requestedWidth) : 0;
  try {
    const stat = await fs.promises.stat(imagePath);
    if (stat.size <= SMALL_ENOUGH) return imagePath;
    const copy = await cachedCopy(imagePath, stat, width);
    const copyStat = await fs.promises.stat(copy);
    return copyStat.size < stat.size ? copy : imagePath;
  } catch (error) {
    console.error('[Artwork] Resize failed:', imagePath, error.message);
    return imagePath;
  }
}

module.exports = { artworkFile, CACHE_DIR };
