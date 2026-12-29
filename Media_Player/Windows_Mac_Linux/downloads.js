'use strict';
/**
 * Titles kept on this computer, in the app's own folder, for watching without Orion.
 * Orion's pages decide what is kept and for how long: { person, titles: [{ id, person, title, sub, until, state, percent }] }.
 */
const fs = require('node:fs');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { pathToFileURL } = require('node:url');

const nameOf = id => String(id).replace(/[^\w-]/g, '');

class Downloads {
  constructor(folder, { now = Date.now, get = fetch } = {}) {
    Object.assign(this, { folder, now, get, jobs: new Map() });      // id → { stop, percent } of what is being fetched
    this.memory = path.join(folder, 'list.json');
    fs.mkdirSync(folder, { recursive: true });
  }

  read() { try { return { person: '', titles: [], ...JSON.parse(fs.readFileSync(this.memory, 'utf8')) }; } catch { return { person: '', titles: [] }; } }
  save(all) { fs.writeFileSync(`${this.memory}.part`, JSON.stringify(all)); fs.renameSync(`${this.memory}.part`, this.memory); return all; }
  file(id) { return path.join(this.folder, `${nameOf(id)}.mp4`); }

  /** The list as it is now, without what is out of date. */
  list() {
    const all = this.read(), over = all.titles.filter(({ until }) => until < this.now());
    over.forEach(({ id }) => this.delete(id));
    if (over.length) this.save({ ...all, titles: all.titles.filter(title => !over.includes(title)) });
    return { ...all, titles: all.titles.filter(title => !over.includes(title)).map(title => {
      const job = this.jobs.get(title.id);
      return { ...title, state: job ? 'loading' : fs.existsSync(this.file(title.id)) ? 'done' : 'failed', percent: job?.percent || 0 };
    }) };
  }

  /** asked: { id, person, title, sub, size, until, url, token }. Goes on with what an earlier try left. */
  async start({ url, token, ...title }) {
    if (this.jobs.has(title.id)) return;
    const all = this.read(), stop = new AbortController(), job = { stop, percent: 0 }, part = `${this.file(title.id)}.part`;
    this.save({ ...all, titles: [...all.titles.filter(({ id }) => id !== title.id), title] });
    this.jobs.set(title.id, job);
    try {
      const here = fs.existsSync(part) ? fs.statSync(part).size : 0;
      const answer = await this.get(url, { signal: stop.signal, headers: { Authorization: `Bearer ${token}`, ...(here && { Range: `bytes=${here}-` }) } });
      if (!answer.ok) { fs.rmSync(part, { force: true }); throw new Error(`Orion answered ${answer.status}`); }
      const goesOn = answer.status === 206, whole = (goesOn ? here : 0) + Number(answer.headers.get('content-length'));
      let got = goesOn ? here : 0;
      const counter = new Transform({ transform(piece, _, next) { got += piece.length; job.percent = whole ? Math.floor(100 * got / whole) : 0; next(null, piece); } });
      await pipeline(Readable.fromWeb(answer.body), counter, fs.createWriteStream(part, { flags: goesOn ? 'a' : 'w' }));
      fs.renameSync(part, this.file(title.id));
    } catch (error) { if (!stop.signal.aborted) console.warn(`${title.title}: ${error.message}`); } finally { this.jobs.delete(title.id); }
  }

  /** wanted: { person, titles: [{ id, until }] }. This person's other titles go away. */
  keep({ person, titles }) {
    const all = this.read(), until = new Map(titles.map(title => [title.id, title.until])), stays = title => title.person !== person || until.has(title.id);
    all.titles.filter(title => !stays(title)).forEach(({ id }) => this.delete(id));
    this.save({ person, titles: all.titles.filter(stays).map(title => (title.person === person ? { ...title, until: until.get(title.id) } : title)) });
  }

  remove(id) {
    const all = this.read();
    this.delete(id);
    this.save({ ...all, titles: all.titles.filter(title => title.id !== id) });
  }

  delete(id) {
    this.jobs.get(id)?.stop.abort();
    for (const file of [this.file(id), `${this.file(id)}.part`]) fs.rmSync(file, { force: true, maxRetries: 3 });
  }

  /** Where the page plays it from, or ''. */
  address(id) { return fs.existsSync(this.file(id)) ? pathToFileURL(this.file(id)).href : ''; }
}

module.exports = { Downloads };
