'use strict';
/**
 * The pictures a channel shows between its shows: off the air, sign-off, test pattern, "you are watching", what is next
 * and the TV guide. Each is made once as a short clip in the format the channels use, so it can be sent on as it is.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { AssText, WIDTH, HEIGHT, clock, fitting } = require('./ass-text');

const NAVY = 0x050a18, PALE = 0xb8c6e0, MOST_KEPT = 300;
const HALF_HOUR = 30 * 60 * 1000;
const ROW = 48, TOP = 84, NUMBER = 104, COLUMN = 250, SPEED = 16, COLUMNS = 3;       // the guide, in pixels and pixels a second

const plainScreen = color => ({ W, H }) => `color=c=0x${color.toString(16).padStart(6, '0')}:s=${W}x${H}:r=30000/1001`;

/** Every picture: its background, whether the logo is on it, how long the clip is, and its words. */
const PICTURES = {
  'off-air': { screen: plainScreen(NAVY), logo: true, words: ({ next, back }) => {
    const text = new AssText().add('Off the air', { x: WIDTH / 2, y: 318, size: 30, color: PALE });
    return back ? text.add(`Back at ${back}${next ? ` with ${fitting(next, 460, 18)}` : ''}`, { x: WIDTH / 2, y: 362, size: 18, color: PALE }) : text;
  } },
  'sign-off': { screen: plainScreen(NAVY), logo: true, words: ({ name, back }) => new AssText()
    .add('That is all for today.', { x: WIDTH / 2, y: 312, size: 30, bold: true })
    .add(`${fitting(name, 500, 20)} is back${back ? ` at ${back}` : ' soon'}. Good night.`, { x: WIDTH / 2, y: 358, size: 20, color: PALE }) },
  'test-pattern': { screen: ({ W, H }) => `smptebars=s=${W}x${H}:r=30000/1001`, words: ({ name }) => {
    const label = fitting(name, 400, 24), width = label.length * 17 + 40;
    return new AssText().box({ x: (WIDTH - width) / 2, y: 206, width, height: 48 }).add(label, { x: WIDTH / 2, y: 230, size: 24, bold: true });
  } },
  station: { screen: plainScreen(NAVY), logo: true, words: ({ name }) => new AssText()
    .add('You are watching', { x: WIDTH / 2, y: 312, size: 20, color: PALE, tags: '\\fad(500,0)' })
    .add(fitting(name, 780, 36), { x: WIDTH / 2, y: 354, size: 36, bold: true, tags: '\\fad(900,0)' }) },
  next: { screen: plainScreen(NAVY), logo: true, words: ({ next, back }) => new AssText()
    .add(`Next${back ? ` at ${back}` : ''}`, { x: WIDTH / 2, y: 312, size: 20, color: PALE })
    .add(fitting(next || 'More to come', 780, 34), { x: WIDTH / 2, y: 354, size: 34, bold: true }) },
  guide: { screen: plainScreen(NAVY), seconds: ({ channels }) => Math.max(20, channels.length * ROW / SPEED), words: guide },
};

/** The guide: channels scroll by, the hours stay on top. from: the half hour it begins with. */
function guide({ channels, from, name }) {
  const text = new AssText(), to = from + COLUMNS * HALF_HOUR;
  text.box({ x: 0, y: 0, width: WIDTH, height: TOP, color: 0x0a1836, layer: 5 }).add(fitting(name, 420, 22), { x: 14, y: 12, size: 22, bold: true, align: 7, layer: 6 });
  text.add(new Date(from).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), { x: WIDTH - 14, y: 15, size: 17, color: PALE, align: 9, layer: 6 });
  for (let column = 0; column < COLUMNS; column += 1) text.add(clock(from + column * HALF_HOUR), { x: NUMBER + column * COLUMN + 10, y: 56, size: 17, color: 0xffd34d, bold: true, align: 7, layer: 6 });

  const distance = channels.length * ROW, whole = Math.max(20, distance / SPEED), scrolls = distance > HEIGHT - TOP;
  const rows = scrolls ? [...channels, ...channels.slice(0, Math.ceil((HEIGHT - TOP) / ROW) + 1)] : channels;
  rows.forEach((channel, index) => {
    const y = TOP + index * ROW;
    const leaves = scrolls ? Math.min(whole, (y + ROW - TOP) / SPEED) : whole, comes = scrolls ? Math.max(0, (y - HEIGHT) / SPEED) : 0;
    if (comes >= whole) return;
    const place = (x, down) => (scrolls ? `\\move(${x},${y + down - comes * SPEED},${x},${y + down - leaves * SPEED})` : `\\pos(${x},${y + down})`);
    const when = { from: comes, to: leaves };
    text.box({ ...when, width: NUMBER - 3, height: ROW - 3, color: 0x13264f, place: place(0, 0) });
    text.add(channel.num ?? '', { ...when, size: 17, bold: true, align: 7, color: 0xffd34d, place: place(8, 5) });
    text.add(fitting(channel.name, NUMBER - 14, 12), { ...when, size: 12, align: 7, place: place(8, 27) });
    for (const { title, start, end } of channel.programs.filter(program => program.end > from && program.start < to)) {
      const left = NUMBER + Math.max(0, start - from) / HALF_HOUR * COLUMN, right = NUMBER + Math.min(COLUMNS * HALF_HOUR, end - from) / HALF_HOUR * COLUMN;
      if (right - left < 24) continue;
      text.box({ ...when, width: Math.round(right - left) - 3, height: ROW - 3, color: 0x1b3a7a, place: place(Math.round(left), 0) });
      text.add(fitting(`${start < from ? '‹ ' : ''}${title}`, right - left - 14, 16), { ...when, size: 16, align: 7, place: place(Math.round(left) + 8, 13) });
    }
  });
  return text;
}

class ChannelPictures {
  /** look(extras): the filters that make a picture old, so that these go with the shows. */
  constructor({ dir, ffmpeg, logo = '', look = () => [] }) { Object.assign(this, { dir, ffmpeg, logo, look }); this.making = new Map(); }

  /** The clip's path once it is there. facts: what is written on it. extras: the channel's options. */
  clip(kind, facts, { W, H, extras = {} }) {
    const own = extras.logo?.file && fs.existsSync(extras.logo.file) ? extras.logo.file : this.logo, filters = this.look(extras);
    const key = crypto.createHash('sha1').update(JSON.stringify([2, kind, facts, W, H, own, filters])).digest('hex').slice(0, 20);
    const file = path.join(this.dir, `${kind}-${key}.mp4`);
    if (fs.existsSync(file)) { fs.utimes(file, new Date(), new Date(), () => {}); return Promise.resolve(file); }
    if (!this.making.has(file)) this.making.set(file, this.make(file, PICTURES[kind], facts, { W, H, logo: own, filters }).finally(() => this.making.delete(file)));
    return this.making.get(file);
  }

  async make(file, picture, facts, { W, H, logo, filters }) {
    const withLogo = picture.logo && logo && fs.existsSync(logo), moving = /\.mov$/.test(logo), seconds = picture.seconds?.(facts) || 10, words = `${file}.ass`;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(words, String(picture.words(facts)));
    const last = [`ass=${words}`, ...filters, 'format=yuv420p'].join(',');
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '4', '-f', 'lavfi', '-i', picture.screen({ W, H }), '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
      ...(withLogo ? [...(moving ? ['-stream_loop', '-1'] : ['-loop', '1']), '-i', logo] : []),
      '-filter_complex', withLogo ? `[2:v]scale=${Math.round(W * 0.34)}:${Math.round(H * 0.4)}:force_original_aspect_ratio=decrease[logo];[0:v][logo]overlay=(W-w)/2:H*0.55-h:shortest=1[v0];[v0]${last}[v]` : `[0:v]${last}[v]`,
      '-map', '[v]', '-map', '1:a', '-t', String(seconds), '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-crf', '24',
      '-g', '30', '-keyint_min', '30', '-sc_threshold', '0', '-bf', '0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-f', 'mp4', `${file}.part`];
    try {
      await new Promise((resolve, reject) => execFile('nice', ['-n', '5', this.ffmpeg, ...args], { timeout: 180000 }, error => (error ? reject(error) : resolve())));
      fs.renameSync(`${file}.part`, file);
    } finally { fs.rmSync(words, { force: true }); fs.rmSync(`${file}.part`, { force: true }); }
    this.tidy();
    return file;
  }

  /** Names and times change all the time: only the clips used last are kept. */
  tidy() {
    const clips = fs.readdirSync(this.dir).filter(name => name.endsWith('.mp4')).map(name => path.join(this.dir, name)).map(file => ({ file, used: fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs || 0 }));
    for (const { file } of clips.sort((a, b) => b.used - a.used).slice(MOST_KEPT)) fs.rmSync(file, { force: true });
  }
}

module.exports = { ChannelPictures, HALF_HOUR };
