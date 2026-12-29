'use strict';
/**
 * The logos of the channels for the TV apps: every one as a PNG from Orion itself.
 *
 * Logos stand on other people's sites, as SVG, WebP or JPG, and a site that is asked for twenty of them at once stops
 * answering. So they are fetched ahead, one at a time from each site, turned into PNG and kept on the disk by their address.
 */
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');
const { kindOf, FORMAT } = require('./channel-logos');

const DAY = 24 * 60 * 60 * 1000;
const STILL = ['png', 'apng', 'jpg', 'gif', 'webp'];
const WIDEST = 480, BIGGEST = 10 * 1024 * 1024;      // pixels and bytes
const AGAIN = 30 * DAY, AFTER_FAILURE = 10 * 60 * 1000;
const PATIENCE = 5000;                               // how long a TV app waits for a logo that is not here yet
const EVERY = 60 * 60 * 1000;

const isSvg = bytes => /^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(bytes.subarray(0, 4096).toString('utf8'));
const formatOf = bytes => { const kind = kindOf(bytes); return STILL.includes(kind) ? FORMAT[kind] : isSvg(bytes) ? 'svg_pipe' : null; };
const isAddress = address => /^https?:\/\/\S+$/i.test(address);
const addressOf = channel => String(channel.logo || '').trim();
const keyOf = address => crypto.createHash('sha1').update(address).digest('hex').slice(0, 20);
const later = ms => new Promise(done => setTimeout(done, ms, null).unref?.());

class ChannelArt {
  /** ffmpeg() answers its path: it is only known once Orion runs. */
  constructor({ dir, ffmpeg, get = fetch, now = Date.now }) {
    Object.assign(this, { dir, ffmpeg, get, now, failed: new Map(), waiting: new Map(), queues: new Map() });
  }

  /** Changes with the logo, so no app goes on showing the one before. */
  link(channel) {
    const address = addressOf(channel), page = `/api/sf/channel-logo/${encodeURIComponent(channel.id)}`;
    return isAddress(address) ? `${page}?v=${keyOf(address)}` : page;
  }

  /** The file of a channel's logo, or null when there is none or it does not come in time. */
  async file(channel, patience = PATIENCE) {
    const address = addressOf(channel);
    if (!isAddress(address)) return null;
    const file = path.join(this.dir, `${keyOf(address)}.png`);
    const age = await fsp.stat(file).then(({ mtimeMs }) => this.now() - mtimeMs, () => Infinity);
    if (age < AGAIN) return file;
    const fetched = this.fetch(address, file);
    return age < Infinity ? file : Promise.race([fetched, later(patience)]);
  }

  /** One at a time from each site; the same logo never twice. Answers its file, or null. */
  fetch(address, file) {
    if (this.now() - (this.failed.get(address) ?? -Infinity) < AFTER_FAILURE) return Promise.resolve(null);
    if (!this.waiting.has(address)) {
      const { host } = new URL(address), before = this.queues.get(host) || Promise.resolve();
      const mine = before.then(() => this.make(address, file)).catch(error => {
        this.failed.set(address, this.now());
        console.warn(`[Channel logos] ${host}: ${String(error.message).slice(0, 160)}`);
        return null;
      }).finally(() => this.waiting.delete(address));
      this.queues.set(host, mine);
      this.waiting.set(address, mine);
    }
    return this.waiting.get(address);
  }

  async make(address, file) {
    const answer = await this.get(address, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'OrionMediaServer/2.1 (channel logos)' } });
    if (!answer.ok) throw new Error(`answered ${answer.status}`);
    const bytes = Buffer.from(await answer.arrayBuffer()), format = bytes.length <= BIGGEST && formatOf(bytes);
    if (!format) throw new Error('that is not a picture');
    await fsp.mkdir(this.dir, { recursive: true });
    const raw = `${file}.raw`, part = `${file}.part`;
    try {
      await fsp.writeFile(raw, bytes);
      await new Promise((resolve, reject) => execFile(this.ffmpeg(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', format, '-i', raw,
        '-vf', `scale='min(${WIDEST},iw)':-2,format=rgba`, '-frames:v', '1', '-c:v', 'png', '-f', 'image2', '-update', '1', part], { timeout: 20000 }, error => (error ? reject(error) : resolve())));
      await fsp.rename(part, file);
    } finally { await Promise.all([raw, part].map(rest => fsp.rm(rest, { force: true }))); }
    this.failed.delete(address);
    return file;
  }

  /** Has the logos of these channels ready before anybody asks. */
  prepare(channels) { return Promise.all(channels.map(channel => this.file(channel, 10 * 60 * 1000))); }

  /** channels(): the channels of now. */
  start(channels) {
    const check = () => this.prepare(channels()).catch(error => console.warn('[Channel logos]', error.message));
    setTimeout(check, 20000).unref();
    setInterval(check, EVERY).unref();
    return this;
  }
}

module.exports = { ChannelArt };
