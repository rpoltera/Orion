'use strict';
/**
 * Works out a week of television: what a network showed in those years, where the library has it, and for the other
 * slots the best match from the library or nothing, as the owner prefers.
 *
 * A plan is a list of slots { day, from, to, title, kind, was, choices }, times in minutes after midnight. kind is
 * 'aired', 'best', 'movie' or 'blank'.
 */
const { WEEK } = require('./aired-lineups');
const { ENOUGH } = require('./lineup-library');

const STEP = 30;
const MOVIE_SLOT = /\bmovies?\b|cinema|theat(er|re)|film/i;
const LATE = 22 * 60, EVENING = 20 * 60, NEWS = 18 * 60, NOON = 12 * 60;
const UNLIKE = /\b(bbc|itv|channel [45]|cbc|ctv|abc tv|rté|sky|pbs)\b/i;     // nothing an American network showed
const WEEKEND = ['saturday', 'sunday'];

/** What people watch at that time of day. The first part that fits counts. */
const DAYPARTS = [
  { days: WEEKEND, until: NOON, genres: /animation|kids|children/i },
  { until: 10 * 60, genres: /animation|kids|family|comedy/i },
  { until: 16 * 60, genres: /soap|drama|reality|talk|western|mystery/i },
  { until: 18 * 60, genres: /animation|kids|family|comedy/i },
  { until: EVENING, genres: /comedy|family/i },
  { until: LATE, genres: /comedy|drama|crime|action|mystery/i },
  { until: 24 * 60, genres: /drama|crime|sci-fi|comedy|mystery/i },
];
const daypart = (day, at) => DAYPARTS.find(part => at < part.until && (!part.days || part.days.includes(day)));

const overlaps = (genres, wanted) => genres.filter(genre => wanted.includes(genre)).length;

class LineupPlanner {
  /** aired: AiredLineups. library: LineupLibrary. seen: keys of the shows the owner watches; unfit: of those there is nothing to play from; only: the keys to choose from, null for all. */
  constructor({ aired, library, seen = new Set(), unfit = new Set(), only = null }) { Object.assign(this, { aired, library, seen, unfit, only }); }

  /** Whether a show may be used at all. */
  allows({ key }) { return !this.unfit.has(key) && (!this.only || this.only.has(key)); }

  /** recipe: { network, years: { from, to }, days, from, to, genres, empty: 'best' | 'blank' } */
  async plan(recipe) {
    const used = new Map(), strips = new Map(), slots = [];
    for (const day of recipe.days) {
      const listed = await this.listed(recipe, day);
      for (const slot of this.day(recipe, day, listed, used)) {
        slots.push(...(slot.title || slot.kind === 'movie' || recipe.empty !== 'best' ? [slot] : this.fill(recipe, slot, used, strips)));
      }
    }
    return slots.map(({ cells, ...slot }) => slot).sort((a, b) => WEEK.indexOf(a.day) - WEEK.indexOf(b.day) || a.from - b.from);
  }

  /** What was on that day: [{ title, from, to, years, show }], a show once for every time it had. */
  async listed({ network, years }, day) {
    const found = new Map();
    for (let year = years.from; year <= years.to; year += 1) {
      for (const { title, from, to } of await this.aired.on({ year, day, network })) {
        const key = `${title}|${from}|${to}`;
        const entry = found.get(key) || { title, from, to, years: new Set(), show: null };
        entry.years.add(year);
        const show = this.library.aired(title, year);
        if (show && this.allows(show)) entry.show ||= show;
        found.set(key, entry);
      }
    }
    return [...found.values()];
  }

  /** The slots of one day, with the shows the library has where they were on. */
  day(recipe, day, listed, used) {
    const slots = [];
    const wanted = show => !recipe.genres?.length || overlaps(show.genres, recipe.genres) > 0;
    let at = recipe.from;
    while (at < recipe.to) {
      const on = listed.filter(({ from, to }) => from < at + STEP && to > at);
      const mine = on.filter(({ show, from }) => show && wanted(show) && (from >= at || at === recipe.from));
      const weight = entry => entry.years.size - 3 * (used.get(entry.show.key) || 0);
      const [best] = mine.sort((a, b) => weight(b) - weight(a));
      const was = [...new Set(on.sort((a, b) => b.years.size - a.years.size).map(({ title }) => title))];
      if (best) {
        const until = Math.min(recipe.to, Math.max(at + STEP, Math.round(best.to / STEP) * STEP));
        used.set(best.show.key, (used.get(best.show.key) || 0) + 1);
        const choices = [...new Set(mine.map(({ show }) => show.title))];
        slots.push({ day, from: at, to: until, title: best.show.title, kind: 'aired', was, choices });
        at = until;
        continue;
      }
      const film = on.find(({ title, from, to }) => MOVIE_SLOT.test(title) && from >= at && to - from >= 90);
      if (film && film === on.sort((a, b) => b.years.size - a.years.size)[0] && !recipe.genres?.length && !this.only && recipe.empty === 'best') {
        const until = Math.min(recipe.to, film.to);
        slots.push({ day, from: at, to: until, title: null, kind: 'movie', was, choices: [] });
        at = until;
        continue;
      }
      const last = slots[slots.length - 1];
      if (last?.kind === 'blank' && last.to === at) { last.to = at + STEP; last.was = [...new Set([...last.was, ...was])]; last.cells.push({ at, was }); }
      else slots.push({ day, from: at, to: at + STEP, title: null, kind: 'blank', was, choices: [], cells: [{ at, was }] });
      at += STEP;
    }
    return slots;
  }

  /** Fills an empty stretch with the best matches. On working days the same show comes at the same time, as on real TV. */
  fill(recipe, empty, used, strips) {
    const slots = [];
    const weekday = !WEEKEND.includes(empty.day);
    const wasOn = (from, to) => [...new Set(empty.cells.filter(cell => cell.at >= from && cell.at < to).flatMap(({ was }) => was))];
    let matinee = !weekday && !recipe.genres?.length && !this.only;
    let at = empty.from;
    while (at < empty.to) {
      const room = empty.to - at;
      if (matinee && at >= NOON + 60 && at < 17 * 60 && room >= 120) {
        slots.push({ day: empty.day, from: at, to: at + 120, title: null, kind: 'movie', was: wasOn(at, at + 120), choices: [] });
        at += 120;
        matinee = false;
        continue;
      }
      const strip = weekday && at < EVENING ? `${at}` : '';
      const kept = strips.get(strip);
      const ranked = kept && kept.slot <= room ? [kept] : this.best(recipe, empty.day, at, room, used);
      if (!ranked.length) { slots.push({ ...empty, from: at, was: wasOn(at, empty.to) }); break; }
      const [show] = ranked;
      if (strip) strips.set(strip, show);
      if (kept !== show) used.set(show.key, (used.get(show.key) || 0) + 1);
      slots.push({ day: empty.day, from: at, to: at + show.slot, title: show.title, kind: 'best', was: wasOn(at, at + show.slot), choices: ranked.slice(0, 8).map(({ title }) => title) });
      at += show.slot;
    }
    return slots;
  }

  /** The library's shows that suit this moment, best first. */
  best(recipe, day, at, room, used) {
    const { network = '', years, genres = [] } = recipe;
    const usual = daypart(day, at);
    const score = show => {
      const onThen = show.hasFrom(years);
      const earlier = show.year && show.ended < years.from;
      const late = show.year > years.to ? 6 + (show.year - years.to) / 4 : 0;
      const place = !network || !show.networks.length ? 0 : show.onNetwork(network) ? 6 : show.networks.some(name => UNLIKE.test(name)) ? -6 : -1;
      return place - (show.genres.some(genre => /soap/i.test(genre)) && (at < 10 * 60 || at >= 16 * 60) ? 8 : 0) + (onThen ? 7 : earlier ? 3 - Math.min(4, (years.from - show.ended) / 8) : 0) - late - (show.year ? 0 : 4)
        + 4 * Math.min(2, overlaps(show.genres, genres)) + (show.genres.some(genre => usual.genres.test(genre)) ? 5 : 0)
        + (this.seen.has(show.key) ? 2 : 0) - 5 * (used.get(show.key) || 0) - (show.episodes.length < ENOUGH ? 4 : 0)
        - (at < LATE && show.slot > 60 ? 4 : 0) - (at < EVENING && show.age === 2 ? 3 : 0) - (at >= NEWS && show.age === 0 && show.genres.some(genre => /animation|kids/i.test(genre)) ? 5 : 0);
    };
    return [...this.library.shows.values()]
      .filter(show => show.slot <= room && this.allows(show) && (show.age < 3 || at >= LATE) && (!genres.length || overlaps(show.genres, genres)))
      .map(show => [show, score(show)]).sort((a, b) => b[1] - a[1]).map(([show]) => show);
  }
}

module.exports = { LineupPlanner };
