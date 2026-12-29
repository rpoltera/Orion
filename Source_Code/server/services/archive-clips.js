'use strict';
/**
 * Old commercials, movie trailers and drive-in reels from the Internet Archive (archive.org), by decade.
 *
 * Only clips marked as public domain or Creative Commons count.
 *
 * Playback never waits for the internet: clips are fetched ahead of time, a few for every decade that is needed, made
 * playable, and picked from what is there. Settings > Extras & Pre-Roll says which kinds and which years.
 */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const SITE = 'https://archive.org';
const FREE = 'licenseurl:(*publicdomain* OR *creativecommons*)';
const DECADES = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
const ENOUGH = 25;                      // clips kept for one decade and choice of kinds
const TRIES = 60;                       // listings looked at for that in one go
const DAY = 24 * 60 * 60 * 1000;
const BIGGEST = 40e6;                   // bytes
const EVERYONE = 0, TEENS = 2;          // audience levels, as in cinema.js

/** What a commercial is for, in the order they are tried. */
const PRODUCTS = [
  { key: 'smoke', label: 'Tobacco and alcohol', words: /tobacco|cigar|smok(e|ing)|\bbeer|\bwines?\b|whisk|vodka|alcohol|liquor|budweiser|marlboro|winston|camel|lucky strike|guinness|schlitz/i },
  { key: 'psa', label: 'Public service messages', words: /public service|\bpsas?\b/i },
  { key: 'toys', label: 'Toys and games', words: /\btoys?\b|barbie|\blego|video ?games?|nintendo|\bsega\b|atari|playstation|hot wheels|hasbro|mattel|\bdolls?\b|action figure|board game|pokemon/i },
  { key: 'cars', label: 'Cars', words: /\bcars?\b|automobile|\btrucks?\b|\bford\b|chevrolet|\bchevy|chrysler|\bdodge|pontiac|buick|toyota|honda|volkswagen|plymouth|cadillac|gasoline|motor oil|\btires?\b/i },
  { key: 'food', label: 'Food and drinks', words: /food|cereal|snack|cand(y|ies)|chocolate|\bgum\b|pizza|soup|cheese|kellogg|mcdonald|burger|restaurant|kraft|cookie|edible|coca.?cola|pepsi|soda|soft drink|coffee|\btea\b|juice|\bmilk|beverage|taco|chips|bread|peanut|jell-?o|ice cream/i },
  { key: 'care', label: 'Health and beauty', words: /shampoo|toothpaste|deodorant|\bsoap\b|razor|shav(e|ing)|aspirin|medicine|cosmetic|make-?up|perfume|lotion|hair|huggies|pampers|diaper|vitamin|bandage/i },
  { key: 'home', label: 'Around the house', words: /detergent|laundry|cleaner|cleaning|appliance|refrigerator|washing machine|vacuum|insect|paper towel|fabric softener|\bglue\b|furniture|\bpaint\b|dish/i },
  { key: 'tech', label: 'Electronics and phones', words: /computer|camera|kodak|polaroid|\bphones?\b|telephone|at&t|\bradio|television set|\bibm\b|\bapple\b|macintosh|walkman|calculator|\bvcr\b|stereo/i },
  { key: 'stores', label: 'Stores', words: /sears|k-?mart|wal-?mart|\bstores?\b|supermarket|retail|target|jcpenney|toys.?r.?us/i },
  { key: 'other', label: 'Everything else', words: /(?:)/ },
];
const REELS = [
  { key: 'trailers', label: 'Movie trailers' },
  { key: 'reels', label: 'Drive-in intermission reels' },
  { key: 'ads', label: 'Commercials' },
];

const NEVER = /porn|\bxxx|nud(e|ity)|\bsex|erotic|uncensored|playboy|adult|banned|nsfw|cursed|hentai|fetish|stag film|parody|exploitation|strip|condom/i;
const FOREIGN = /\b(japanese|german|french|spanish|italian|brazilian|russian|korean|chinese|polish|turkish|dutch|swedish|arabic|indian)( tv| television)? (commercial|ad|advert|spot|trailer|version|dub)/i;
const MANY = /commercials|collection|compilation|break|block|tape|promos|episode|reels?\b|footage|part \d|vol(ume)?\b|full|complete/i;
const YEAR = /(?<!\d)(19[2-9]\d|20[0-4]\d)(?!\d)/;

const textOf = ({ title, subject }) => [title, subject].flat().join(' ; ');
const decadeOf = year => Math.floor(Number(year) / 10) * 10;
const lengthOf = text => String(text || '').split(':').reduce((sum, part) => sum * 60 + Number(part), 0) || 0;
const yearOf = item => Number(YEAR.exec(String(item.title))?.[1] || YEAR.exec(String(item.year || ''))?.[1]) || 0;
const nameOf = title => String(title).replace(/\b(official|original|theatrical|movie|film|trailers?|teaser|hd|1080p|720p)\b|[([]?\b(19|20)\d\d\b[)\]]?|[-_:|]+\s*$/gi, ' ').replace(/\s+/g, ' ').trim();

/** One kind of thing on the Archive: how it is found, which listings count, and who it is for (strategies). */
class Commercials {
  constructor() { this.longest = 130; }
  query(decade) { return `collection:(classic_tv_commercials_emperor OR classic_tv_commercials) AND mediatype:movies AND year:[${decade} TO ${decade + 9}]`; }
  accepts(item) { return /commercial|advertisement|\bads?\b|\bspot\b|\bpsa\b|service announcement/i.test(item.title) && !MANY.test(item.title); }
  kindOf(item) { return PRODUCTS.find(({ words }) => words.test(textOf(item))).key; }
  async audience(item) { return this.kindOf(item) === 'smoke' ? TEENS : EVERYONE; }
}

class MovieTrailers {
  /** audienceOf(name, year): for whom a known movie is, or null when nobody knows it. Unknown ones are left out. */
  constructor(audienceOf) { this.longest = 240; this.audienceOf = audienceOf; }
  query(decade) { return `collection:movie_trailers AND mediatype:movies AND title:(trailer OR teaser) AND (year:[${decade} TO ${decade + 9}] OR title:(${Array.from({ length: 10 }, (_, year) => decade + year).join(' OR ')}))`; }
  accepts(item) { return /trailer|teaser/i.test(item.title) && !MANY.test(item.title) && nameOf(item.title).length > 1; }
  kindOf() { return 'trailers'; }
  audience(item) { return this.audienceOf(nameOf(item.title), yearOf(item)); }
}

class DriveInReels {
  constructor() { this.longest = 130; this.ageless = true; }
  query() { return 'mediatype:movies AND title:("drive-in" OR intermission)'; }
  accepts(item) { return /^drive.?in ?:|from drive.?in movie ads|^drive.?in intermission/i.test(item.title); }
  kindOf() { return 'reels'; }
  async audience() { return EVERYONE; }
}

/** The Archive's own interface, turned into what is needed here (adapter). */
class ArchiveSite {
  /** biggest: the largest download in bytes. */
  constructor(get = fetch, { biggest = BIGGEST } = {}) { this.get = get; this.biggest = biggest; }

  async json(address) {
    const answer = await this.get(address, { signal: AbortSignal.timeout(45000) });
    if (!answer.ok) throw new Error(`the Archive answered ${answer.status}`);
    return answer.json();
  }

  async find(query) {
    const ask = new URLSearchParams({ q: `(${query}) AND ${FREE}`, rows: '1000', output: 'json' });
    ask.append('sort[]', 'downloads desc');
    for (const field of ['identifier', 'title', 'year', 'subject']) ask.append('fl[]', field);
    return (await this.json(`${SITE}/advancedsearch.php?${ask}`)).response?.docs || [];
  }

  /** The best single video of a listing that is not too long, as { address, height }, or null. */
  async best(id, longest) {
    const { files = [] } = await this.json(`${SITE}/metadata/${encodeURIComponent(id)}`);
    const videos = files.filter(file => /\.(mp4|webm|mkv)$/i.test(file.name) && file.size < this.biggest && !(Number(file.height) > 1080) && lengthOf(file.length) >= 8);
    const lengths = videos.map(file => lengthOf(file.length));
    if (!videos.length || Math.max(...lengths) - Math.min(...lengths) > 3) return null;       // none, or several different ones
    const best = videos.sort((a, b) => (b.height || 0) - (a.height || 0) || b.size - a.size)[0];
    if (lengthOf(best.length) > longest) return null;
    return { address: `${SITE}/download/${encodeURIComponent(id)}/${best.name.split('/').map(encodeURIComponent).join('/')}`, height: Number(best.height) || 0 };
  }

  /** Only its address. */
  async video(id, longest) { return (await this.best(id, longest))?.address ?? null; }

  async download(address, target) {
    const answer = await this.get(address, { signal: AbortSignal.timeout(Math.max(180000, this.biggest / 250)) });
    if (!answer.ok) throw new Error(`the Archive answered ${answer.status}`);
    let size = 0;
    const limit = new Transform({ transform: (chunk, _, next) => { size += chunk.length; next(size > this.biggest ? new Error('too big') : null, chunk); } });
    await pipeline(Readable.fromWeb(answer.body), limit, fs.createWriteStream(target));
  }
}

class ArchiveClips {
  constructor({ dir, prepare, audienceOf = async () => null, site = new ArchiveSite(), now = Date.now }) {
    Object.assign(this, { dir, prepare, site, now });
    this.shelves = { ads: new Commercials(), trailers: new MovieTrailers(audienceOf), reels: new DriveInReels() };
    this.index = path.join(dir, 'index.json');
    this.emptied = new Map();           // decade and kinds -> when everything the Archive has of them was tried
    try { this.clips = JSON.parse(fs.readFileSync(this.index, 'utf8')); } catch { this.clips = {}; }
  }

  /** Which shelves and kinds a wish ({ of, kinds }) means. No kinds ticked means all of them. */
  wanted({ of, kinds }) {
    const picked = Array.isArray(kinds) && kinds.length ? kinds : null;
    const every = () => true;
    if (of === 'tvShows') return { ads: kind => !picked || picked.includes(kind) };
    return Object.fromEntries(REELS.filter(({ key }) => !picked || picked.includes(key)).map(({ key }) => [key, every]));
  }

  /** The decades a wish covers, for something from the given year. */
  decades({ years }, year) {
    if (years === 'any') return DECADES;
    const decade = decadeOf(years === 'match' || !years ? year : years);
    if (!decade) return DECADES;
    return [DECADES.reduce((best, other) => (Math.abs(other - decade) < Math.abs(best - decade) ? other : best))];
  }

  has(wish, decade) {
    const wanted = this.wanted(wish);
    return Object.entries(this.clips).filter(([, clip]) => clip.kind && wanted[clip.shelf]?.(clip.kind) && (!clip.decade || clip.decade === decade)).map(([file]) => file);
  }

  /** The clips at hand for a title from this year; from the nearest decade that has any when its own has none. */
  choices(wish, year) {
    const decades = this.decades(wish, year);
    const own = [...new Set(decades.flatMap(decade => this.has(wish, decade)))];
    if (own.length || decades.length > 1) return own;
    const nearest = DECADES.filter(decade => decade !== decades[0]).sort((a, b) => Math.abs(a - decades[0]) - Math.abs(b - decades[0]));
    return nearest.map(decade => this.has(wish, decade)).find(files => files.length) || [];
  }

  audience(file) { return this.clips[file]?.audience; }
  title(file) { return this.clips[file]?.title; }

  /** Fetches until every decade asked for has enough. One run at a time; newer wishes take the place of older ones. */
  gather(wishes) {
    this.wishes = wishes;
    this.gathering ??= this.run().finally(() => { this.gathering = null; });
    return this.gathering;
  }

  async run() {
    for (let done = null; done !== this.wishes;) {
      done = this.wishes;
      await this.fill(done).catch(error => console.warn(`[Archive] ${error.message}`));
    }
  }

  async fill(wishes) {
    await fsp.mkdir(this.dir, { recursive: true });
    for (const { wish, years } of wishes) {
      for (const decade of new Set(years.flatMap(year => this.decades(wish, year)))) {
        if (this.wishes !== wishes) return;
        await this.fillDecade(wish, decade, () => this.wishes !== wishes);
      }
    }
  }

  async fillDecade(wish, decade, isOld) {
    const key = JSON.stringify([wish.of, wish.kinds, decade]);
    if (this.now() - (this.emptied.get(key) ?? -Infinity) < DAY) return;
    const wanted = this.wanted(wish);
    const missing = () => ENOUGH - this.has(wish, decade).length;
    if (missing() <= 0) return;
    const lists = await Promise.all(Object.keys(wanted).map(async name => (await this.site.find(this.shelves[name].query(decade)))
      .filter(item => this.fits(name, item, decade) && wanted[name](this.shelves[name].kindOf(item)))
      .map(item => ({ name, item, chance: Math.random() })).sort((a, b) => a.chance - b.chance)));
    const waiting = lists.flatMap(list => list.map((entry, place) => ({ ...entry, place }))).sort((a, b) => a.place - b.place);
    for (const { name, item } of waiting.slice(0, TRIES)) {
      if (missing() <= 0 || isOld()) return;
      await this.fetch(name, item, decade).catch(error => console.warn(`[Archive] ${item.identifier}: ${error.message}`));
    }
    if (missing() > 0) this.emptied.set(key, this.now());
  }

  fits(name, item, decade) {
    const shelf = this.shelves[name], text = textOf(item);
    return shelf.accepts(item) && !NEVER.test(text) && !FOREIGN.test(text) && !this.clips[this.fileOf(item)]
      && (shelf.ageless || decadeOf(yearOf(item)) === decade);
  }

  fileOf(item) { return path.join(this.dir, `${String(item.identifier).replace(/[^\w.-]/g, '_')}.mp4`); }

  async fetch(name, item, decade) {
    const shelf = this.shelves[name], file = this.fileOf(item);
    const audience = await shelf.audience(item);
    const address = audience === null ? null : await this.site.video(item.identifier, shelf.longest);
    let kept = {};                                                     // also remembered: listings that are no use
    if (address) {
      await this.site.download(address, file);
      if (await this.prepare(file)) {
        kept = { shelf: name, kind: shelf.kindOf(item), decade: shelf.ageless ? 0 : decade, audience, title: String(item.title) };
      }
      await fsp.rm(file, { force: true });                             // the converted copy is what plays
    }
    this.clips[file] = kept;
    await fsp.writeFile(`${this.index}.part`, JSON.stringify(this.clips));
    await fsp.rename(`${this.index}.part`, this.index);
  }

  /** For the settings page. */
  options() {
    return {
      decades: DECADES,
      kinds: { movies: REELS, tvShows: PRODUCTS.map(({ key, label }) => ({ key, label })) },
      ready: Object.values(this.clips).filter(clip => clip.kind).length,
    };
  }
}

module.exports = { ArchiveClips, ArchiveSite, nameOf, yearOf };
