'use strict';
/** Makes the copy of a title that every phone plays: MP4 with H.264 and AAC, at most 720p. A file that has such a picture already keeps it. */
const { spawn } = require('child_process');
const { FFMPEG, quietly } = require('../platform');
const { shortCode } = require('./media-facts');

const HEIGHT = 720, MBPS_KEPT = 5;                   // a picture up to this many megabits is small enough as it is
const PATIENCE = 6 * 60 * 60 * 1000;
const TO_SDR = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,';
const SOFTWARE = ['-c:v', 'libx264', '-preset', 'veryfast', '-threads', '4'];
const PLAIN = new Set(['h264_nvenc', 'h264_amf', 'h264_qsv', 'h264_videotoolbox']);

/** The sound in the wanted language, never a commentary. */
function soundOf(sounds, language = 'en') {
  const usual = sounds.filter(({ extra }) => !extra);
  return usual.find(sound => shortCode(sound.language) === language) || usual[0] || sounds[0] || null;
}

/** facts: MediaFacts of the file. encoder: the H.264 encoder that works here. */
function copyArgs(input, output, facts, encoder) {
  const { picture, sounds, mbps } = facts, sound = soundOf(sounds);
  const keeps = picture.kind === 'h264' && !picture.hdr && picture.height <= 1080 && mbps > 0 && mbps <= MBPS_KEPT;
  const video = keeps ? ['-c:v', 'copy'] : [
    '-vf', `${picture.hdr ? TO_SDR : ''}scale=-2:'min(${HEIGHT},ih)',format=yuv420p`, ...(PLAIN.has(encoder) ? ['-c:v', encoder] : SOFTWARE), '-b:v', '2500k', '-maxrate', '4000k', '-bufsize', '8000k'];
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...(!keeps && PLAIN.has(encoder) ? ['-hwaccel', 'auto'] : []), '-i', input, '-map', '0:V:0', ...(sound ? ['-map', `0:a:${sound.index}`, '-c:a', 'aac', '-ac', '2', '-b:a', '160k'] : []),
    '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', ...video, '-movflags', '+faststart', '-progress', 'pipe:1', '-f', 'mp4', output];
}

/** Resolves when the copy is written; onPercent(0–100) meanwhile. */
function travelCopy({ facts, encoder }) {
  return async (item, output, onPercent) => {
    const known = await facts.of(item.filePath);
    if (!known.picture) throw new Error('no picture in this file');
    const [program, args] = quietly(15, FFMPEG, copyArgs(item.filePath, output, known, encoder()));
    await new Promise((resolve, reject) => {
      const work = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }), timer = setTimeout(() => work.kill('SIGKILL'), PATIENCE);
      let said = '';
      work.stdout.on('data', text => { const time = /out_time_us=(\d+)/.exec(text); if (time && known.seconds) onPercent(Number(time[1]) / 1e4 / known.seconds); });
      work.stderr.on('data', text => { said = (said + text).slice(-500); });
      work.on('error', reject);
      work.on('close', code => { clearTimeout(timer); if (code === 0) resolve(); else reject(new Error(said.trim().split('\n').pop() || `ffmpeg ended with ${code}`)); });
    });
  };
}

module.exports = { travelCopy, copyArgs, soundOf };
