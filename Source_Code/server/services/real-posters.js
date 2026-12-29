'use strict';
/**
 * The real poster for every title that has none, or only a snapshot of its video.
 * A snapshot is what "Generate Missing Thumbnails" makes; it fills the gap, but it is not a poster.
 */
const path = require('path');

const API = 'https://api.themoviedb.org/3', IMAGES = 'https://image.tmdb.org/t/p';
const AGAIN_AFTER_MS = 14 * 24 * 60 * 60 * 1000;
const PAUSE_MS = 120;
const YEAR = /(?:^|[\s._([-])((?:19|20)\d\d)(?=$|[\s._)\]-])/;
/** What a release name says after the title. */
const RELEASE = /[\s._([-]+(?:(?:19|20)\d\d(?=$|[\s._)\]-])|\d{3,4}p\b|4k\b|uhd\b|web-?(?:rip|dl)\b|blu-?ray\b|b[dr]rip\b|dvd(?:rip)?\b|hdtv\b|x26[45]\b|h\.?26[45]\b|remux\b|multi\b|short\b|yts\b|nf\b).*$/i;
const RELEASE_NAME = /\d{3,4}p\b|web-?rip|web-?dl|blu-?ray|x26[45]|remux|\((?:19|20)\d\d$/i;

const SNAPSHOT = /^(?:https?:\/\/localhost(?::\d+)?)?\/api\/thumb\?path=/;
const isSnapshot = address => SNAPSHOT.test(address || '');
/** Every picture says where it came from: thumbnailSource 'snapshot' or 'poster'. The address tells it for those from before. */
const needsPoster = item => !item.thumbnail || item.thumbnailSource === 'snapshot' || isSnapshot(item.thumbnail);
/** An address with "localhost" in it only works on the server itself. */
const fromAnywhere = address => (typeof address === 'string' ? address.replace(/^https?:\/\/localhost(?::\d+)?(?=\/api\/)/, '') : address);

const plain = name => String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&(amp;)?/g, ' and ').replace(/['’`]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/^(the|a|an) /, '').trim();
const titleOf = name => String(name || '').replace(/&amp;/g, '&').replace(RELEASE, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
const yearIn = name => Number(YEAR.exec(name || '')?.[1]) || null;
const yearOf = found => Number(String(found.release_date || found.first_air_date || '').slice(0, 4)) || null;

/** The names a file goes by, best first: { name, year }. */
function namesOf(item) {
  const file = item.filePath || '', folder = path.basename(path.dirname(file)), base = path.basename(file, path.extname(file));
  const names = [item.title, folder, base].map(name => ({ name: titleOf(name), year: yearIn(name) || yearIn(folder) || yearIn(base) || item.year || null }));
  return names.filter(({ name }, i) => plain(name) && names.findIndex(other => plain(other.name) === plain(name)) === i);
}

/** Only the same name counts, and the year within one: a wrong poster is worse than a snapshot. */
function sameTitle(results, { name, year }) {
  const wanted = plain(name);
  const same = results.filter(found => found.poster_path && [found.title, found.original_title, found.name, found.original_name].some(title => plain(title) === wanted));
  if (!year) return same.length === 1 ? same[0] : null;
  return same.filter(found => Math.abs((yearOf(found) || 0) - year) <= 1).sort((a, b) => Math.abs(yearOf(a) - year) - Math.abs(yearOf(b) - year))[0] || null;
}

class RealPosters {
  /** key() is the TMDB key; saved(type) stores the library; changed(type, item) tells the open pages; files keeps posters beside the media. */
  constructor({ db, key, files = null, saved = () => {}, changed = () => {}, log = console.log, now = Date.now, get = url => fetch(url, { signal: AbortSignal.timeout(10000) }), pause = PAUSE_MS }) {
    Object.assign(this, { db, key, files, saved, changed, log, now, get, pause });
    this.running = null;
  }

  /** Snapshots known by an address that only works on the server get one that works everywhere. */
  settleAddresses() {                                    // and names that were kept as they stand in a web page
    let settled = 0;
    for (const type of ['movies', 'tvShows', 'musicVideos']) {
      const before = settled;
      for (const item of this.db[type] || []) {
        const address = fromAnywhere(item.thumbnail);
        if (address !== item.thumbnail) { item.thumbnail = address; settled++; }
        if (/&amp;/.test(item.title)) { item.title = item.title.replace(/&amp;/g, '&'); settled++; }
      }
      if (settled > before) this.saved(type);
    }
    return settled;
  }

  async ask(address, query = {}) {
    const response = await this.get(`${API}${address}?${new URLSearchParams({ ...query, api_key: this.key(), language: 'en-US' })}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`TMDB answered ${response.status}`);
    return response.json();
  }

  async find(kind, tmdbId, names) {
    const known = tmdbId ? await this.ask(`/${kind}/${tmdbId}`) : null;
    if (known?.poster_path) return known;
    for (const wanted of names) {
      const { results = [] } = await this.ask(`/search/${kind}`, { query: wanted.name }) || {};
      let found = sameTitle(results, wanted);
      if (!found && wanted.year) {
        const that = await this.ask(`/search/${kind}`, { query: wanted.name, [kind === 'tv' ? 'first_air_date_year' : 'year']: wanted.year });
        found = sameTitle(that?.results || [], wanted);
      }
      if (found) return await this.ask(`/${kind}/${found.id}`) || found;
    }
    return null;
  }

  /** What was found fills the gaps; nothing that is known already is replaced, but for the snapshot. */
  dress(item, found, isMovie) {
    item.thumbnailSource = 'poster';
    item.thumbnail = `${IMAGES}/w500${found.poster_path}`;
    if (!item.backdrop && found.backdrop_path) item.backdrop = `${IMAGES}/w1280${found.backdrop_path}`;
    item.tmdbId ||= found.id;
    item.overview ||= found.overview || null;
    if (!isMovie) return;
    if (RELEASE_NAME.test(item.title || '')) item.title = found.title;
    item.year ||= yearOf(found);
    item.rating ||= found.vote_average ? found.vote_average.toFixed(1) : null;
    item.runtime ||= found.runtime || null;
    if (!item.genres?.length && found.genres?.length) item.genres = found.genres.map(({ name }) => name);
  }

  /** The pictures lying beside a title, if there is a poster among them. */
  async beside(type, item) {
    const { poster, fanart } = await this.files?.known(type, item) || {};
    return poster ? { thumbnail: poster, backdrop: fanart } : null;
  }

  /** Saves the pictures that were found beside the title, where its owner wants that. */
  async keep(type, item, found) {
    if (!this.files) return null;
    if (found.backdrop_path) await this.files.save(type, item, 'fanart', `${IMAGES}/w1280${found.backdrop_path}`);
    return this.files.save(type, item, 'poster', `${IMAGES}/w780${found.poster_path}`);
  }

  isDue(item) { return needsPoster(item) && !(item.posterTriedAt > this.now() - AGAIN_AFTER_MS); }

  /** What to look up: each movie by itself, the episodes of a show together. */
  jobs() {
    const jobs = (this.db.movies || []).filter(item => item.filePath && this.isDue(item)).map(item => ({ type: 'movies', kind: 'movie', items: [item], names: namesOf(item), tmdbId: item.tmdbId }));
    const shows = new Map();
    for (const episode of this.db.tvShows || []) {
      const name = episode.seriesTitle || episode.showName;
      if (!name) continue;
      if (!shows.has(plain(name))) shows.set(plain(name), { name, missing: [], poster: null, tmdbId: null });
      const show = shows.get(plain(name));
      if (this.isDue(episode)) show.missing.push(episode);
      if (!needsPoster(episode)) show.poster ||= { thumbnail: episode.thumbnail, backdrop: episode.backdrop };
      show.tmdbId ||= episode.tmdbId;
    }
    for (const { name, missing, poster, tmdbId } of shows.values()) {
      if (missing.length) jobs.push({ type: 'tvShows', kind: 'tv', items: missing, poster, names: [{ name: titleOf(name), year: yearIn(name) }], tmdbId });
    }
    return jobs;
  }

  /** One round at a time: { looked, found }. */
  run() {
    this.running ||= this.round().finally(() => { this.running = null; });
    return this.running;
  }

  async round() {
    const jobs = this.jobs(), touched = new Set(); let found = 0;
    for (const { type, kind, items, poster: ofShow, names, tmdbId } of jobs) {
      try {
        const poster = ofShow || await this.beside(type, items[0]);
        if (!poster && !this.key()) continue;
        const title = poster ? null : await this.find(kind, tmdbId, names);
        const kept = title && await this.keep(type, items[0], title);
        for (const item of items) {
          if (poster) { item.thumbnail = poster.thumbnail; item.thumbnailSource = 'poster'; item.backdrop ||= poster.backdrop; }
          else if (title) { this.dress(item, title, kind === 'movie'); if (kept) item.thumbnail = kept; }
          else { item.posterTriedAt = this.now(); continue; }
          delete item.posterTriedAt;
          this.changed(type, item);
        }
        touched.add(type);
        if (poster || title) found++;
        if (!poster) await new Promise(done => setTimeout(done, this.pause));
      } catch (error) {
        this.log(`[Posters] ${names[0]?.name}: ${error.message}`);          // asked again next time
      }
    }
    touched.forEach(type => this.saved(type));
    if (jobs.length) this.log(`[Posters] ${found} of ${jobs.length} titles without a poster got one`);
    return { looked: jobs.length, found };
  }
}

module.exports = { RealPosters, isSnapshot, needsPoster, namesOf, sameTitle, titleOf };
