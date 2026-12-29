'use strict';
/** Logos somebody uploads for a channel: a still picture is kept as PNG, a moving one as a short video that can be seen through. */
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { MOVES, moveFilters, RATE, ROUND } = require('./logo-moves');

const LONGEST = 15, HIGHEST = 240;      // seconds and pixels
const NAME = new RegExp(`^([0-9a-f]{20})(?:\\.png|(?:-(${MOVES.join('|')}))?\\.mov)$`);
const PAGE = `scale=-2:'min(80,ih)',format=rgba`;          // the small moving picture on the page
const run = (command, args) => new Promise((resolve, reject) => execFile(command, args, { timeout: 60000, maxBuffer: 4 << 20 }, (error, out) => (error ? reject(error) : resolve(out))));

class NotALogo extends Error { constructor() { super('Orion cannot read that file as a picture. PNG, JPG, still WebP, GIF, APNG and videos with a see-through background work.'); this.mistake = true; } }

/** What the first bytes say it is. Only these are given to ffmpeg, so a text file cannot send it elsewhere. */
function kindOf(bytes) {
  const text = bytes.subarray(0, 40).toString('latin1');
  if (text.startsWith('\x89PNG')) return bytes.subarray(0, 4096).includes('acTL') ? 'apng' : 'png';
  if (text.startsWith('\xff\xd8')) return 'jpg';
  if (text.startsWith('GIF8')) return 'gif';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'webp';
  if (text.startsWith('\x1aE\xdf\xa3')) return 'webm';
  return text.slice(4, 8) === 'ftyp' ? 'mov' : null;
}
const FORMAT = { png: 'png_pipe', apng: 'apng', jpg: 'jpeg_pipe', gif: 'gif', webp: 'webp_pipe', webm: 'matroska', mov: 'mov' };

class ChannelLogos {
  constructor({ dir, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe' }) { Object.assign(this, { dir, ffmpeg, ffprobe }); }

  /** Its path, only for a logo that was kept here. */
  path(name) {
    const file = NAME.test(String(name)) && path.join(this.dir, name);
    return file && fs.existsSync(file) ? file : null;
  }

  /** The picture the page shows for it: moving when the logo moves. */
  preview(name) {
    if (!this.path(name)) return null;
    const moving = path.join(this.dir, String(name).replace(/mov$/, 'apng'));
    return name.endsWith('.mov') && fs.existsSync(moving) ? moving : this.path(`${NAME.exec(name)[1]}.png`);
  }

  /** Seconds one round of a moving logo takes, 0 when it does not move or that is not known. */
  round(name) {
    if (!this.path(name) || !name.endsWith('.mov')) return 0;
    if (NAME.exec(name)[2]) return ROUND;
    try { return Number(fs.readFileSync(path.join(this.dir, name.replace(/mov$/, 'pictures')), 'utf8')) / RATE || 0; } catch { return 0; }
  }

  /** Gives a still logo a movement, or takes it away again. Answers the name of the logo that does. */
  async move(name, move) {
    const [, logo] = NAME.exec(this.path(name) ? name : '') || [], still = logo && this.path(`${logo}.png`);
    if (!still || this.path(`${logo}.mov`)) throw Object.assign(new Error('Only a still picture can be given a movement.'), { mistake: true });
    if (!move) return `${logo}.png`;
    if (!MOVES.includes(move)) throw Object.assign(new Error('Orion does not know that movement.'), { mistake: true });
    const made = `${logo}-${move}.mov`;
    if (!this.path(made)) {
      const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'orion-logo-'));
      try {
        await this.pack(['-i', still], `${moveFilters(move)},`, `${work}/moving`);
        for (const kind of ['apng', 'mov']) await fsp.copyFile(`${work}/moving.${kind}`, path.join(this.dir, `${logo}-${move}.${kind}`));
      } finally { await fsp.rm(work, { recursive: true, force: true }); }
    }
    return made;
  }

  /** Makes the moving logo for the channel and the small one for the page. */
  pack(input, filters, to) {
    return run(this.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...input, '-an', '-t', String(Math.max(LONGEST, ROUND)), '-filter_complex', `[0:v]${filters}split[a][b];[a]format=argb[mov];[b]${PAGE}[page]`,
      '-map', '[mov]', '-c:v', 'qtrle', `${to}.mov`, '-map', '[page]', '-t', String(ROUND), '-plays', '0', '-f', 'apng', `${to}.apng`]);
  }

  /** Answers the name it is kept under. */
  async keep(bytes) {
    const kind = Buffer.isBuffer(bytes) && kindOf(bytes);
    if (!kind) throw new NotALogo();
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'orion-logo-')), source = path.join(work, 'logo');
    try {
      await fsp.writeFile(source, bytes);
      // ffmpeg's own VP9 decoder leaves out what makes a WebM see-through.
      const codec = kind === 'webm' ? await run(this.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', source]) : '';
      const input = ['-hide_banner', '-loglevel', 'error', '-y', ...(/^vp[89]/.test(codec) ? ['-c:v', codec.startsWith('vp9') ? 'libvpx-vp9' : 'libvpx'] : []), '-f', FORMAT[kind], '-i', source];
      const small = `scale=-2:'min(${HIGHEST},ih)',format=`, name = crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 20);
      await run(this.ffmpeg, [...input, '-vf', `${small}rgba`, '-frames:v', '1', '-update', '1', `${work}/still.png`]);
      const moving = ['gif', 'apng', 'webm', 'mov'].includes(kind);
      if (moving) {
        await this.pack(input.slice(input.indexOf('-y') + 1), `fps=${RATE},trim=duration=${LONGEST},${small}rgba,`, `${work}/moving`);
        await fsp.writeFile(`${work}/moving.pictures`, (await run(this.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames', '-of', 'csv=p=0', `${work}/moving.mov`])).trim());
      }
      await fsp.mkdir(this.dir, { recursive: true });
      await fsp.copyFile(`${work}/still.png`, path.join(this.dir, `${name}.png`));
      if (moving) for (const part of ['apng', 'pictures', 'mov']) await fsp.copyFile(`${work}/moving.${part}`, path.join(this.dir, `${name}.${part}`));
      return `${name}.${moving ? 'mov' : 'png'}`;
    } catch (error) {
      console.warn(`[Lineups] Logo not usable: ${String(error.message).slice(0, 200)}`);
      throw new NotALogo();
    } finally { await fsp.rm(work, { recursive: true, force: true }); }
  }
}

module.exports = { ChannelLogos, kindOf, FORMAT };
