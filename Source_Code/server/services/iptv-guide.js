'use strict';
/**
 * The TV guide of the owner's own IPTV channels, from guide links (XMLTV) the owner adds or the playlist names itself.
 *
 * Only what the owner's channels show is kept, for three days, and it is fetched again every twelve hours.
 */
const { Readable } = require('stream');
const { createGunzip } = require('zlib');
const { KeptFile } = require('./kept-file');
const { readXmltv } = require('./xmltv');
const { byChannel, plain } = require('./on-now');

const HOUR = 60 * 60 * 1000;
const EVERY = 12 * HOUR, AGAIN = HOUR;          // after a good and a failed try
const AHEAD = 72 * HOUR, BEHIND = 3 * HOUR;
const WAIT = 3 * 60 * 1000;
const MOST = { links: 10, bytes: 1024 * 1024 * 1024, programs: 400000, description: 400 };
const isLink = link => { try { return /^https?:$/.test(new URL(link).protocol); } catch { return false; } };
/** The guide links a playlist names in its first line. */
const linksIn = playlist => (/^\uFEFF?\s*#EXTM3U([^\r\n]*)/.exec(playlist)?.[1].match(/(?:x-tvg-url|url-tvg)="([^"]*)"/i)?.[1] || '').split(',').map(link => link.trim()).filter(isLink);

async function* counted(pieces) {
  let bytes = 0;
  for await (const piece of pieces) { bytes += piece.length; if (bytes > MOST.bytes) throw new Error('This guide is too large.'); yield piece; }
}

/** What an address answers, unpacked when it is a .gz file, however it is named. */
async function* opened(answer) {
  const pieces = Readable.fromWeb(answer.body), first = await pieces[Symbol.asyncIterator]().next().then(({ value }) => value || Buffer.alloc(0));
  const whole = Readable.from((async function* () { yield first; yield* pieces; })());
  yield* counted(first[0] === 0x1f && first[1] === 0x8b ? whole.compose(createGunzip()) : whole);
}

class IptvGuide {
  /** file: where the links are kept; dataFile: where the shows are. channels() answers the owner's IPTV channels. */
  constructor({ file, dataFile, channels, get = fetch, now = Date.now, mistake = message => new Error(message) }) {
    Object.assign(this, { kept: new KeptFile(file, { links: [] }), data: new KeptFile(dataFile, { guides: {} }), channels, get, now, mistake, loading: null, index: null });
  }

  /** [{ url, at, channels, programs, problem }] for the settings. */
  links() { return this.kept.read().links; }

  add(urls) {
    const { links } = this.kept.read(), fresh = [...new Set(urls)].filter(url => !links.some(link => link.url === url));
    if (fresh.some(url => !isLink(url))) throw this.mistake('That is not a link to a guide.');
    if (links.length + fresh.length > MOST.links) throw this.mistake(`${MOST.links} guide links is the most.`);
    if (fresh.length) this.kept.write({ links: [...links, ...fresh.map(url => ({ url, at: 0, channels: 0, programs: 0, problem: '' }))] });
    return fresh.length;
  }

  remove(url) {
    this.kept.write({ links: this.links().filter(link => link.url !== url) });
    const { guides } = this.data.read();
    delete guides[url];
    this.keep(guides);
  }

  keep(guides) { this.data.write({ guides }); this.index = null; }

  /** Fetches the guides that are due, or all of them. One at a time, and never twice at once. */
  refresh({ all = false } = {}) { return this.loading ||= this.load(all).finally(() => { this.loading = null; }); }

  async load(all) {
    for (const { url, at, problem } of this.links()) {
      if (!all && this.now() - at < (problem ? AGAIN : EVERY)) continue;
      const result = await this.fetch(url).catch(error => ({ problem: error.name === 'TimeoutError' ? 'The guide took too long to answer.' : error.message }));
      const link = this.links().find(other => other.url === url);
      if (!link) continue;                                                             // taken away in the meantime
      if (result.guide) this.keep({ ...this.data.read().guides, [url]: result.guide });
      this.kept.write({ links: this.links().map(other => (other.url === url ? { ...link, ...(result.guide && { channels: Object.keys(result.guide.programs).length, programs: result.count }), at: this.now(), problem: result.problem || '' } : other)) });
    }
  }

  async fetch(url) {
    const answer = await this.get(url, { signal: AbortSignal.timeout(WAIT), headers: { 'User-Agent': 'Orion/1.0 (https://github.com/rpoltera/Orion)' } });
    if (!answer.ok) throw new Error(`The guide answered with error ${answer.status}.`);
    const wanted = new Set(this.channels().flatMap(({ name, tvgId }) => [String(tvgId || '').toLowerCase(), plain(name)]).filter(Boolean));
    const names = {}, programs = {}, time = this.now();
    let count = 0, seen = 0;
    await readXmltv(opened(answer), {
      onChannel: ({ id, names: called }) => { seen++; if (wanted.has(id.toLowerCase()) || called.some(name => wanted.has(plain(name)))) names[id] = called; },
      onProgram: ({ channel, start, stop, title, episode, desc, icon }) => {
        if (!names[channel] || stop < time - BEHIND || start > time + AHEAD || count >= MOST.programs) return;
        (programs[channel] ||= []).push({ start, stop, title, episode, desc: desc.slice(0, MOST.description), icon });
        count++;
      },
    });
    if (!seen) throw new Error('There is no TV guide at this link.');
    return { guide: { names, programs }, count };
  }

  /** A source for services/on-now.js. */
  source() {
    return byChannel(() => {
      if (this.index) return this.index;
      const guides = Object.values(this.data.read().guides);
      return (this.index = {
        made: this.now(),
        channels: guides.flatMap(({ names }, at) => Object.entries(names).flatMap(([id, called]) => [id, ...called].map(name => ({ id: `${at} ${id}`, tvgId: id, name })))),
        programs: new Map(guides.flatMap(({ programs }, at) => Object.entries(programs).map(([id, list]) => [`${at} ${id}`, list]))),
      });
    });
  }

  /** Keeps the guides fresh while Orion runs. */
  start() {
    const check = () => this.refresh().catch(error => console.warn('[IPTV guide]', error.message));
    setTimeout(check, 2 * 60 * 1000).unref();
    setInterval(check, HOUR).unref();
  }
}

module.exports = { IptvGuide, linksIn };
