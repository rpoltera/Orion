'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ffmpeg = require('fluent-ffmpeg');
const { PATHS } = require('../config');
const directory = path.join(PATHS.DATA_DIR, 'roku-audio-cache');
const pending = new Map();
const allowed = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.wma', '.aiff', '.alac']);

function prune(keep) {
  try {
    const files = fs.readdirSync(directory).filter(name => name.endsWith('.mp3')).map(name => {
      const file = path.join(directory, name);
      return { file, ...fs.statSync(file) };
    }).sort((a, b) => a.mtimeMs - b.mtimeMs);
    let total = files.reduce((sum, entry) => sum + entry.size, 0);
    for (const entry of files) {
      if (total <= 1024 * 1024 * 1024) break;
      if (entry.file === keep) continue;
      fs.unlinkSync(entry.file);
      total -= entry.size;
    }
  } catch (error) { console.warn('[Roku audio] Cache cleanup:', error.message); }
}

async function prepare(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (!allowed.has(ext)) throw Object.assign(new Error('Unsupported music format'), { status: 415 });
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw Object.assign(new Error('Music file is unavailable'), { status: 404 });
  if (ext === '.mp3') return path.resolve(filePath);
  fs.mkdirSync(directory, { recursive: true });
  const key = crypto.createHash('sha256').update(JSON.stringify([path.resolve(filePath), stat.size, stat.mtimeMs, 'mp3-stereo-v1'])).digest('hex');
  const output = path.join(directory, key + '.mp3');
  if (fs.existsSync(output) && fs.statSync(output).size > 0) {
    try { fs.utimesSync(output, new Date(), new Date()); } catch {}
    return output;
  }
  if (pending.has(key)) return pending.get(key);
  if (pending.size >= 2) throw Object.assign(new Error('Audio converter busy; try again shortly'), { status: 503 });
  const temporary = output + '.' + process.pid + '.tmp';
  const job = new Promise((resolve, reject) => {
    const command = ffmpeg(filePath).outputOptions(['-map 0:a:0', '-vn', '-sn', '-dn', '-map_metadata -1'])
      .audioCodec('libmp3lame').audioBitrate('192k').audioChannels(2).audioFrequency(44100).format('mp3');
    const timer = setTimeout(() => { try { command.kill('SIGKILL'); } catch {} }, 120000);
    command.on('end', () => {
      clearTimeout(timer);
      try {
        if (!fs.statSync(temporary).size) throw new Error('Audio conversion produced no data');
        fs.renameSync(temporary, output);
        prune(output);
        resolve(output);
      } catch (error) { try { fs.unlinkSync(temporary); } catch {} reject(error); }
    }).on('error', error => {
      clearTimeout(timer);
      try { fs.unlinkSync(temporary); } catch {}
      reject(error);
    }).save(temporary);
  });
  pending.set(key, job);
  try { return await job; } finally { pending.delete(key); }
}

async function serve(req, res, item) {
  try {
    const file = await prepare(item.filePath);
    if (res.destroyed || res.writableEnded) return;
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'private, max-age=0');
    res.sendFile(file, error => {
      if (!error || res.destroyed) return;
      if (res.headersSent) return res.destroy();
      if (error.status === 416) {
        res.set('Content-Range', 'bytes */' + fs.statSync(file).size);
        return res.status(416).end();
      }
      res.status(error.status || 500).json({ error: 'Could not stream music' });
    });
  } catch (error) {
    console.error('[Roku audio]', error.message);
    if (!res.destroyed && !res.headersSent) res.status(error.status || 500).json({ error: 'Could not prepare music playback: ' + error.message });
  }
}
module.exports = { prepare, serve };
