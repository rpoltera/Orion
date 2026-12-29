'use strict';
/**
 * What plays before, during or after a movie or an episode, from Settings > Extras & Pre-Roll.
 *
 * Four sources: trailers lying in the movie library's own folders, the pre-roll box, the Internet Archive, and trailers
 * of movies in theaters or coming soon. A path in the box may be a video, or a folder: then videos are picked at random from it, or from the trailers inside its
 * individual folders (/shows/<show>/trailer-xyz.mp4). Movies and TV shows each have their own settings and their own
 * times for it (strategies: MOVIES and EPISODES).
 */
const fs = require('fs');
const path = require('path');
const tvClip = require('./tv-clip');

const VIDEO = /\.(mp4|m4v|mkv|mov|webm|avi)$/i;
// trailer.mp4, trailer-abc.mp4, Some Movie-trailer.mkv, preroll 2.mp4 - but not "Trailer Park Boys.mkv"
const TRAILER = /^trailer(\d*\.|[-_])|[-_.]trailer\d*\.[^.]+$|^pre-?roll/i;
const FRESH = 24 * 60 * 60 * 1000;  // a folder is listed again after this long
const PATIENCE = 2500;              // a movie waits no longer than this for its trailer
const REMEMBER = 40;                // the last ones played are left out while there are others
const MOST = 5;                     // clips in a row
const MOST_BREAKS = 12;             // in one episode
const CLOSE = 150;                  // seconds: a timed break this near to one of the show's own is left out
const STOCK = 12;                   // clips kept converted for every kind of audience
const AUDIENCE = { G: 0, 'TV-G': 0, 'TV-Y': 0, 'TV-Y7': 0, PG: 1, 'TV-PG': 1, 'PG-13': 2, 'TV-14': 2, R: 3, 'TV-MA': 3, 'NC-17': 3 };
const FAMILY = 1, ADULTS = 3;

const audience = (rating, unknown) => AUDIENCE[String(rating || '').trim().toUpperCase()] ?? unknown;
const anyOf = list => list[Math.floor(Math.random() * list.length)];
const isEpisode = title => title.type === 'tvShows' || Boolean(title.seriesTitle || title.showName);
const count = (value, unset = 1) => Math.min(MOST, Math.max(0, Math.trunc(Number(value ?? unset)) || 0));

/** When clips play with a movie: before it, half-way, or after it. */
const MOVIES = {
  rules: extras => ({
    who: extras.cinemaTrailersFrom, box: extras.preRollVideo, boxAlways: true, library: Boolean(extras.includeLibraryTrailers),
    archive: extras.movieArchive && { of: 'movies', years: extras.movieArchiveYears, kinds: extras.movieArchiveKinds },
    coming: [extras.includeTheatersTrailers && 'theaters', extras.includeBlurayTrailers && 'bluray'].filter(Boolean),
    english: extras.alwaysIncludeEnglishTrailers !== false,
  }),
  year: movie => Number(movie.year) || 0,
  moments(extras, { seconds }) {
    const at = { after: 'end', middle: Math.round(seconds / 2) }[extras.trailerWhen] || 0;
    return [{ at, howMany: count(extras.trailerCount) || 1 }];
  },
};

/** The shows that get ads at intervals, by what is known of their own ad breaks: null while those are still being looked for. */
const TIMED_IN = { always: () => true, without: breaks => breaks?.length === 0, with: breaks => breaks?.length > 0 };

/** When commercials play with an episode: before it, at its own ad breaks, every so many minutes, after it. */
const EPISODES = {
  rules: extras => ({
    who: extras.tvClipsFor, box: extras.tvPreRollVideo, boxAlways: false, library: false,
    archive: extras.tvArchive && { of: 'tvShows', years: extras.tvArchiveYears, kinds: extras.tvArchiveKinds },
  }),
  /** The year this season was on TV: a show that ran from 1989 to today gets commercials of its time. */
  year(episode) {
    const first = Number(episode.year) || 0, season = Number(episode.seasonNum || episode.season) || 1;
    if (season > 1900) return season;
    return first && Math.min(first + season - 1, new Date().getFullYear());
  },
  wantsAdBreaks: extras => Boolean(extras.tvAdBreaks || ['with', 'without'].includes(extras.tvTimed)) && count(extras.tvBreakCount, 2) > 0,
  moments(extras, { seconds, adBreaks }) {
    const inBreak = count(extras.tvBreakCount, 2);
    const own = extras.tvAdBreaks ? adBreaks || [] : [];
    const timed = Boolean(TIMED_IN[extras.tvTimed]?.(adBreaks));
    const every = Math.max(1, Number(extras.tvEvery) || 10) * 60;
    const times = [];
    for (let at = every; timed && at < seconds - 2 * 60; at += every) if (own.every(other => Math.abs(other - at) > CLOSE)) times.push(at);
    const during = [...own, ...times].sort((a, b) => a - b).slice(0, MOST_BREAKS);
    return [
      { at: 0, howMany: count(extras.tvBefore) },
      ...during.map(at => ({ at, howMany: inBreak })),
      { at: 'end', howMany: count(extras.tvAfter, 0) },
    ].filter(({ howMany }) => howMany);
  },
};

/** The clips in a folder: its own videos, and the trailers in the folders inside it. */
class ClipFolders {
  constructor(now = Date.now) { this.now = now; this.known = new Map(); }

  async list(folder, ownVideos) {
    const key = `${ownVideos}:${folder}`;
    const entry = this.known.get(key) || { at: -Infinity, files: null, reading: null, since: 0 };
    this.known.set(key, entry);
    if (this.now() - entry.at > FRESH && !entry.reading) {
      entry.since = this.now();
      entry.reading = this.read(folder, ownVideos)
        .then(files => { entry.files = files; entry.at = this.now(); })
        .catch(error => { console.warn(`[Cinema] Cannot read ${folder}: ${error.message}`); })
        .finally(() => { entry.reading = null; });
    }
    const patience = entry.since + PATIENCE - this.now();
    if (!entry.files && entry.reading && patience > 0) {
      let timer;
      await Promise.race([entry.reading, new Promise(done => { timer = setTimeout(done, patience); })]);
      clearTimeout(timer);
    }
    return entry.files || [];
  }

  async read(folder, ownVideos) {
    const found = [];
    const inside = [];
    for (const entry of await fs.promises.readdir(folder, { withFileTypes: true })) {
      if (entry.isDirectory()) inside.push(path.join(folder, entry.name));
      else if (VIDEO.test(entry.name) && (ownVideos || TRAILER.test(entry.name))) found.push(path.join(folder, entry.name));
    }
    const readers = Array.from({ length: 4 }, async () => {
      for (let next = inside.pop(); next; next = inside.pop()) {
        const names = await fs.promises.readdir(next).catch(() => []);
        found.push(...names.filter(name => VIDEO.test(name) && TRAILER.test(name)).map(name => path.join(next, name)));
      }
    });
    await Promise.all(readers);
    return found;
  }
}

/** Who a clip is for, by the rating of the show or movie whose folder it lies in. */
class Ratings {
  constructor(db) { this.db = db; this.byFolder = null; this.at = 0; }

  of(file) {
    if (!this.byFolder || Date.now() - this.at > FRESH) {
      this.byFolder = new Map();
      this.at = Date.now();
      for (const item of [...(this.db.tvShows || []), ...(this.db.movies || [])]) {
        if (!item.filePath || !item.contentRating) continue;
        const folder = path.dirname(item.filePath);
        this.byFolder.set(folder, item.contentRating);
        if (item.type === 'tvShows' || item.seriesTitle) this.byFolder.set(path.dirname(folder), item.contentRating);
      }
    }
    return this.byFolder.get(path.dirname(file));
  }
}

/** Trailers kept in the movie library's folders. */
class LibraryTrailers {
  constructor(folders, libraryPaths) { this.folders = folders; this.libraryPaths = libraryPaths; }

  async choices(rules, movie, wanted) {
    if (!rules.library || !wanted) return [];
    const lists = await Promise.all(this.libraryPaths().map(folder => this.folders.list(folder, false)));
    const files = lists.flat().filter(file => path.dirname(file) !== path.dirname(movie.filePath || ''));
    return files.length ? [{ files, rated: true }] : [];
  }
}

/** The pre-roll box: commas play in a row, semicolons pick one of them. */
class PreRolls {
  /** libraryPaths: a folder that holds the library itself gives its trailers, never its movies and episodes. */
  constructor(folders, libraryPaths) { this.folders = folders; this.libraryPaths = libraryPaths; }

  holdsLibrary(folder) {
    const inside = root => { const way = path.relative(folder, root); return way === '' || !(way.startsWith('..') || path.isAbsolute(way)); };
    return this.libraryPaths().some(inside);
  }

  async choices(rules, title, wanted) {
    const text = rules.boxAlways || wanted ? String(rules.box || '') : '';
    const split = by => text.split(by).map(part => part.trim().replace(/^"|"$/g, '')).filter(Boolean);
    const paths = text.includes(';') ? split(';').sort(() => Math.random() - 0.5).slice(0, 1) : split(',');
    const slots = await Promise.all(paths.map(async wanted => {
      const kind = await fs.promises.stat(wanted).catch(() => null);
      if (kind?.isDirectory()) return { files: await this.folders.list(wanted, !this.holdsLibrary(wanted)), rated: true };
      if (kind && VIDEO.test(wanted)) return { files: [wanted], rated: false };     // named by the owner: always played
      console.warn(`[Cinema] Pre-roll not found: ${wanted}`);
      return { files: [] };
    }));
    return slots.filter(slot => slot.files.length);
  }
}

/** Commercials, trailers and drive-in reels from the Internet Archive. */
class FromArchive {
  constructor(archive) { this.archive = archive; }

  async choices(rules, title, wanted, year) {
    const files = rules.archive && wanted ? this.archive.choices(rules.archive, year) : [];
    return files.length ? [{ files, rated: true }] : [];
  }
}

/** Trailers of movies in theaters, coming soon, or coming out on Blu-ray. */
class FromTheaters {
  constructor(coming) { this.coming = coming; }

  async choices(rules, title, wanted) {
    const files = wanted ? this.coming.choices(rules.coming, title.title) : [];
    return files.length ? [{ files, rated: true }] : [];
  }
}

class Cinema {
  constructor({ db, getSettings, cacheDir, ffmpeg, archive = null, coming = null, adBreaks = null, clips = tvClip, folders = new ClipFolders() }) {
    Object.assign(this, { db, getSettings, cacheDir, ffmpeg, archive, coming, adBreaks, clips, folders });
    this.fetched = [archive, coming].filter(Boolean);         // these know the title and the audience of their own clips
    this.ratings = new Ratings(db);
    this.sources = [new LibraryTrailers(folders, () => db.libraryPaths?.movies || []), new PreRolls(folders, () => Object.values(db.libraryPaths || {}).flat().filter(Boolean)), ...(archive ? [new FromArchive(archive)] : []), ...(coming ? [new FromTheaters(coming)] : [])];
    this.offered = new Map();       // clip id -> its file: only what was picked here can be asked for
    this.played = [];
  }

  get extras() { return this.getSettings().extrasSettings || {}; }

  kind(title) { return isEpisode(title) ? EPISODES : MOVIES; }

  /** Whether the settings want clips with this title at all. */
  isWanted(rules, title, user) {
    if (rules.who === 'never') return false;
    const seen = this.db.watchHistory?.[user?.id]?.[title.id];
    return rules.who !== 'unwatched' || !(user ? Number(seen?.resumePct) >= 90 : title.watched);
  }

  /** What there is to choose from: one pool of clips for every source, and the videos named one by one. */
  async choices(title, user = null) {
    const kind = this.kind(title), rules = kind.rules(this.extras), wanted = this.isWanted(rules, title, user);
    const slots = await Promise.all(this.sources.map(source => source.choices(rules, title, wanted, kind.year(title))));
    return {
      pools: slots.map(list => [...new Set(list.filter(slot => slot.rated).flatMap(slot => slot.files))]).filter(pool => pool.length),
      named: slots.flat().filter(slot => !slot.rated).map(slot => slot.files[0]),
    };
  }

  /** Whether titles like this one come with clips at all. */
  isOn(title) {
    const kind = this.kind(title), rules = kind.rules(this.extras);
    const box = Boolean(String(rules.box || '').trim());
    if (rules.who === 'never') return box && rules.boxAlways;
    return (box || rules.library || Boolean(rules.archive) || Boolean(this.coming?.choices(rules.coming).length)) && [[1800], []].some(adBreaks => kind.moments(this.extras, { seconds: 3600, adBreaks }).length > 0);
  }

  /** What a source knows of a clip it fetched itself. */
  fact(name, file) { return this.fetched.map(source => source[name](file)).find(known => known !== undefined); }

  audienceOf(file) { return this.fact('audience', file) ?? audience(this.ratings.of(file), ADULTS); }

  suitable(files, limit) { return files.filter(file => this.audienceOf(file) <= limit); }

  isReady(file) { return this.clips.isReady(this.cacheDir, file); }

  /** Looks for an episode's own ad breaks before it is played, so they are known by then. */
  lookAhead(title) {
    if (!title?.filePath || !this.adBreaks || !this.isOn(title) || !this.kind(title).wantsAdBreaks?.(this.extras)) return;
    this.adBreaks.of(title.filePath).catch(error => console.warn(`[Cinema] No ad breaks for ${path.basename(title.filePath)}: ${error.message}`));
  }

  async moments(title, seconds, patience) {
    const kind = this.kind(title);
    const adBreaks = this.adBreaks && kind.wantsAdBreaks?.(this.extras) ? await this.adBreaks.soon(title.filePath, patience) : null;
    return kind.moments(this.extras, { seconds: seconds || (Number(title.runtime) || 0) * 60, adBreaks });
  }

  /**
   * What to play with this title and when: [{ at, clips }], at being seconds or 'end'.
   * user: only for the profile's own rating limit. seconds: how long the title is.
   * readyOnly: a TV gets nothing rather than a clip it may play without sound.
   */
  async plan(title, user = null, { readyOnly = false, seconds = 0, patience = PATIENCE } = {}) {
    if (!this.isOn(title)) return [];
    const limit = Math.min(audience(title.contentRating, FAMILY),
      user?.maxRating && user.role !== 'admin' ? audience(user.maxRating, ADULTS) : ADULTS);
    const [{ pools, named }, moments] = await Promise.all([this.choices(title, user), this.moments(title, seconds, patience)]);
    const fit = pools.map(pool => this.suitable(pool, limit)).filter(pool => pool.length);
    const usable = list => (readyOnly ? list.filter(file => this.isReady(file)) : list);
    const wanted = moments.reduce((sum, { howMany }) => sum + howMany, 0);
    this.makeReady([...named, ...fit.flat()], wanted);
    // Videos named one by one all play at the first moment; in the later ones they take their turn with the others.
    const drawn = this.draw(moments.length > 1 ? [...fit, named].map(usable) : fit.map(usable), wanted);
    const deal = howMany => Array.from({ length: howMany }, () => { const next = drawn.shift(); if (next) drawn.push(next); return next; });
    return moments.map(({ at, howMany }, index) => {
      const files = [...deal(howMany), ...(index ? [] : usable(named))].filter(Boolean);
      return { at, clips: [...new Set(files)].map(file => this.offer(file)) };
    }).filter(({ clips }) => clips.length);
  }

  /** Different ones at random, from every pool in turn: converted before not, and long unseen before recent. */
  draw(pools, howMany) {
    const rank = file => (this.isReady(file) ? 0 : 2 * REMEMBER) + this.played.lastIndexOf(file) + 1;
    const sorted = pools.map(files => files.map(file => ({ file, rank: rank(file), chance: Math.random() }))
      .sort((one, other) => one.rank - other.rank || one.chance - other.chance).slice(0, howMany).map(({ file }) => file))
      .sort(() => Math.random() - 0.5);
    const turns = Array.from({ length: howMany }, (_, turn) => sorted.map(files => files[turn])).flat().filter(Boolean);
    const drawn = [...new Set(turns)].slice(0, howMany);
    this.played = [...this.played, ...drawn].slice(-REMEMBER);
    return drawn;
  }

  offer(file) {
    const id = this.clips.keyOf(file);
    this.offered.set(id, file);
    const name = this.fact('title', file) || (TRAILER.test(path.basename(file)) ? path.basename(path.dirname(file)) : path.basename(file, path.extname(file)));
    return { id, title: name.replace(/\s*[\[(]\d{4}[\])].*$/, ''), url: `/api/cinema/clip/${id}` };
  }

  /** A few more clips are converted for next time, one after the other, so the choice grows without a burst of work. */
  makeReady(files, howMany = 1) {
    const waiting = files.filter(file => !this.isReady(file)).sort(() => Math.random() - 0.5).slice(0, Math.min(MOST, howMany));
    if (!waiting.length || this.making) return;
    this.making = waiting.reduce((before, file) => before.then(() => this.convert(file)), Promise.resolve())
      .finally(() => { this.making = null; });
  }

  convert(file, how = {}) { return this.clips.prepare(this.cacheDir, this.ffmpeg, file, { quietly: true, ...how }); }

  /** Commercials from a year for a channel: only ones that are ready, whatever the settings say about episodes. */
  async commercials({ year, howMany }) {
    const rules = { ...EPISODES.rules(this.extras), archive: { of: 'tvShows', years: 'match', kinds: this.extras.tvArchiveKinds } };
    const slots = (await Promise.all(this.sources.map(source => source.choices(rules, {}, true, year)))).flat();
    const pools = slots.map(({ files }) => this.suitable(files, FAMILY).filter(file => this.isReady(file)));
    return this.draw(pools.filter(pool => pool.length), howMany).map(file => this.clips.pathOf(this.cacheDir, file));
  }

  original(id) { return this.offered.get(id) || null; }

  /** The file behind a clip id: the converted one when there is one, else the original. */
  file(id) {
    const original = this.original(id);
    if (!original) return null;
    return this.isReady(original) ? this.clips.pathOf(this.cacheDir, original) : original;
  }

  /** Before the first movie or episode: have clips ready for both. */
  async stock() {
    for (const type of ['movies', 'tvShows']) await this.stockFor({ type });
    const { who, coming, english } = MOVIES.rules(this.extras);
    await Promise.all([this.archive?.gather(this.archiveWishes()), this.coming?.refresh(who === 'never' ? [] : coming, { english })]);
  }

  /** What the settings page can offer. */
  options() { return { ...this.archive?.options(), coming: this.coming?.options() }; }

  /** What the settings want from the Archive, for the years there is something to watch from. */
  archiveWishes() {
    return [[MOVIES, this.db.movies], [EPISODES, this.db.tvShows]].flatMap(([kind, titles]) => {
      const { who, archive: wish } = kind.rules(this.extras);
      return wish && who !== 'never' ? [{ wish, years: [...new Set((titles || []).map(title => kind.year(title)).filter(Boolean))] }] : [];
    });
  }

  /** Reads the folders, and converts until every audience has some clips to choose from. */
  async stockFor(title) {
    await this.choices(title);
    await Promise.all([...this.folders.known.values()].map(entry => entry.reading));
    const { pools, named } = await this.choices(title);
    const levels = [0, 1, 2, 3].map(limit => this.suitable(pools.flat(), limit).sort(() => Math.random() - 0.5));
    for (const [files, wanted] of [[named, named.length], ...levels.map(files => [files, STOCK])]) {
      const waiting = files.filter(file => !this.isReady(file));
      const missing = Math.min(wanted, files.length) - (files.length - waiting.length);
      for (const file of waiting.slice(0, Math.max(0, missing))) await this.convert(file);
    }
  }
}

module.exports = { Cinema, ClipFolders, TRAILER, audience, ADULTS };
