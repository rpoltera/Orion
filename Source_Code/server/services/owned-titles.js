'use strict';
const { sameName } = require('./episode-info');

const FRESH_FOR = 60 * 1000;

/** Whether the library has a title, looked up fast: with tens of thousands of episodes the list is read once a minute, not for every question. */
class OwnedTitles {
  constructor(db, now = Date.now) { Object.assign(this, { db, now, readAt: -Infinity }); }

  read() {
    if (this.now() - this.readAt < FRESH_FOR) return;
    const { movies = [], tvShows = [] } = this.db;
    this.readAt = this.now();
    this.ids = { movie: new Set(movies.map(({ tmdbId }) => String(tmdbId))), tv: new Set(tvShows.map(({ tmdbId }) => String(tmdbId))) };
    this.shows = [...new Set(tvShows.map(({ seriesTitle }) => seriesTitle).filter(Boolean))];
    this.years = new Map();
    for (const movie of movies) { const year = Number(movie.year); if (!this.years.has(year)) this.years.set(year, []); this.years.get(year).push(movie); }
  }

  has({ type, tmdbId, title, year }) {
    this.read();
    if (this.ids[type].has(String(tmdbId))) return true;
    return type === 'tv' ? this.shows.some(name => name === title || (year && name === `${title} (${year})`)) : (this.years.get(year) || []).some(movie => sameName(movie.title || '', title));
  }
}

module.exports = { OwnedTitles };
