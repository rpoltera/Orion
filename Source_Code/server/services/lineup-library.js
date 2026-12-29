'use strict';
/** The shows and movies in the library, as somebody putting a TV schedule together looks at them. */
const { holidayOf } = require('./tv-calendar');

const nameKey = title => String(title || '').toLowerCase().replace(/&/g, 'and').replace(/\((19|20)\d\d\)/g, '').replace(/^the /, '').replace(/[^a-z0-9]/g, '');
const RERUNS = 3;                       // years a show can still be on after its last season
const ENOUGH = 8;                       // episodes that make a slot worth having
const SPECIAL = { least: 18, most: 70 };                 // minutes of a holiday special
const RATING_AGE = { G: 0, 'TV-G': 0, 'TV-Y': 0, 'TV-Y7': 0, PG: 1, 'TV-PG': 1, 'PG-13': 2, 'TV-14': 2, R: 3, 'TV-MA': 3, 'NC-17': 3 };

const wordsOf = value => (Array.isArray(value) ? value : value ? [value] : []).map(String);
const numbered = item => ({ season: Number(item.seasonNum ?? item.season), episode: Number(item.episode) });
const middle = numbers => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)] || 0;

class Show {
  constructor(key, items) {
    const [first] = items;
    this.key = key;
    this.title = first.seriesTitle || first.showName;
    this.episodes = items.map(item => ({ item, ...numbered(item) }))
      .filter(({ season, episode }) => season > 0 && Number.isFinite(episode))
      .sort((a, b) => a.season - b.season || a.episode - b.episode);
    this.year = Math.min(...items.map(({ year }) => parseInt(year, 10)).filter(year => year > 1900));
    if (!Number.isFinite(this.year)) this.year = 0;
    this.networks = [...new Set(items.flatMap(item => [...wordsOf(item.networks), ...wordsOf(item.network)]))];
    this.genres = [...new Set(items.flatMap(({ genres }) => wordsOf(genres)))];
    this.age = Math.max(...items.map(({ contentRating }) => RATING_AGE[contentRating] ?? -1));
    this.seasons = Math.max(1, Number(first.seasonCount) || 0, ...this.episodes.map(({ season }) => (season > 1900 ? season - this.year + 1 : season)));
    const minutes = middle(items.map(({ runtime }) => Number(runtime)).filter(Boolean)) || (this.genres.some(genre => /animation|comedy|kids/i.test(genre)) ? 25 : 50);
    this.slot = minutes <= 35 ? 30 : minutes <= 70 ? 60 : minutes <= 100 ? 90 : 120;
  }

  /** The last year new episodes were on. */
  get ended() { return this.year + this.seasons - 1; }

  onNetwork(network) { return this.networks.some(name => name.toLowerCase() === network.toLowerCase()); }

  /** The holiday each episode is about: { mediaId: holiday }. */
  get holidays() {
    this.about ||= new Map(this.episodes.map(({ item }) => [item.id, holidayOf(item.episodeTitle, item.title === this.title ? '' : item.title, item.overview)]).filter(([, holiday]) => holiday));
    return this.about;
  }

  yearOf({ season }) { return season > 1900 ? season : this.year + season - 1; }

  /** Whether the library has episodes of those years, not only that the show was on. */
  hasFrom({ from, to }) { return this.episodes.some(episode => this.yearOf(episode) >= from && this.yearOf(episode) <= to); }

  /** The episodes of those years; when there are only a few, everything up to then; for a later show, all of it. */
  episodesOf({ from, to }) {
    const until = this.episodes.filter(episode => this.yearOf(episode) <= to);
    const within = until.filter(episode => this.yearOf(episode) >= from);
    return [within, until].find(({ length }) => length >= ENOUGH) || this.episodes;
  }
}

class LineupLibrary {
  constructor({ tvShows = [], movies = [] }) {
    const byShow = new Map();
    for (const item of tvShows) {
      const key = nameKey(item.seriesTitle || item.showName);
      if (key && item.filePath) byShow.set(key, [...(byShow.get(key) || []), item]);
    }
    this.shows = new Map();
    for (const [key, items] of byShow) {
      const show = new Show(key, items);
      if (show.episodes.length) this.shows.set(key, show);
    }
    this.specials = movies.filter(({ filePath, runtime, title }) => filePath && Number(runtime) >= SPECIAL.least && Number(runtime) <= SPECIAL.most && holidayOf(title))
      .map(item => ({ item, holiday: holidayOf(item.title) }));
    this.movies = movies.filter(({ filePath, runtime }) => filePath && Number(runtime) > 40);
  }

  show(title) { return this.shows.get(nameKey(title)) || null; }

  /** The TV specials for a holiday that were there by then, for a slot of so many minutes. */
  specialsFor(holiday, { to }, minutes) {
    return this.specials.filter(({ item, holiday: about }) => about === holiday && parseInt(item.year, 10) <= to && Number(item.runtime) <= minutes && Number(item.runtime) > minutes * 0.6
      && (RATING_AGE[item.contentRating] ?? 0) < 3).map(({ item }) => item).sort((a, b) => parseInt(a.year, 10) - parseInt(b.year, 10));
  }

  /** The show that was on TV under this name in that year, not a later or much older one with the same name. */
  aired(title, year) {
    const show = this.show(title);
    return show && (!show.year || (show.year <= year + 1 && show.ended + RERUNS >= year)) ? show : null;
  }

  /** Movies of those years or the ten before, short enough for the slot, and none for adults early in the evening. */
  moviesFor({ from, to }, minutes, startsAt) {
    return this.movies.filter(movie => {
      const year = parseInt(movie.year, 10);
      return year >= from - 10 && year <= to && Number(movie.runtime) <= minutes + 10
        && (startsAt >= 21 * 60 || (RATING_AGE[movie.contentRating] ?? 3) < 3);
    });
  }
}

module.exports = { LineupLibrary, nameKey, ENOUGH };
