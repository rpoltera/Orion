'use strict';
/**
 * Turns a week plan into the programs of a channel, with the time each one starts: a slot begins with its own show,
 * further episodes fill it up, and a slot without a show is time off the air.
 */
const { WEEK } = require('./aired-lineups');
const { holidayAt, isSummer, seasonOf } = require('./tv-calendar');

const DAY = 24 * 60, MINUTE = 60 * 1000;
const OVERRUN = 3 * MINUTE;             // a last episode may run this far into the next slot
const PRIME = { from: 19 * 60, to: 21 * 60 };              // when the holiday specials were on
const TOO_SHORT = 5 * MINUTE;           // what is left of a slot when it is not worth starting anything

/** An order that looks random but is the same every time for the same channel. */
function shuffled(list, seed) {
  let state = [...String(seed)].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7);
  const order = [...list];
  for (let index = order.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    const other = state % (index + 1);
    [order[index], order[other]] = [order[other], order[index]];
  }
  return order;
}

/** Every time a slot comes round between two moments: [{ slot, start, end }], in order. */
function occurrences(slots, from, to) {
  const first = new Date(from), found = [];
  for (let ahead = -1; ; ahead += 1) {
    const at = minutes => new Date(first.getFullYear(), first.getMonth(), first.getDate() + ahead, 0, minutes).getTime();
    if (at(0) >= to) break;
    const day = WEEK[new Date(at(DAY / 2)).getDay()];
    for (const slot of slots) if (slot.day === day && at(slot.to) > from && at(slot.from) < to) found.push({ slot, start: at(slot.from), end: at(slot.to) });
  }
  return found.sort((a, b) => a.start - b.start);
}

class LineupClock {
  /** library: LineupLibrary. lengthOf(file): how long a file really is in seconds, or undefined while that is unknown. */
  constructor({ library, lengthOf = () => undefined }) { Object.assign(this, { library, lengthOf }); }

  /**
   * channel.lineup = { slots, years, between: 'early' | 'blank' | 'ads', extras }. With 'ads' a show keeps the slot after it is
   * over, and the channel fills that time with commercials while it plays. cursor remembers how far each show has come.
   * joining: nothing comes before `from`, so a slot that is under way counts as begun on time; otherwise it is carried on with.
   */
  programs(channel, from, to, cursor = {}, joining = true) {
    const { slots, between } = channel.lineup, onTime = between !== 'early';
    const next = cursor.lineup ||= {}, programs = [];
    let at = from, before = null;                         // before: the end of the slot in front, when it had a show
    for (const { slot, start, end } of occurrences(slots, from, to)) {
      const turns = this.turns(channel, slot), underWay = start < from;
      if (underWay && joining) at = start;
      if (end - at < TOO_SHORT) { before = turns && end; continue; }
      const begin = Math.max(at, turns && !onTime && before === start ? at : start);
      if (begin > at) programs.push(this.offAir(at, begin));
      at = begin;
      let played = turns && underWay && !joining ? 1 : 0;
      while (turns && at < end) {
        const today = this.onThisDay(turns, channel, slot, start, next), place = this.upNext(today, next[today.key] || 0), item = today.items[place], length = this.seconds(item) * 1000;
        if (played && at + length > end + OVERRUN) break;
        next[today.key] = this.after(today, place);
        today.begun?.();
        programs.push(this.program(item, at, length, slot));
        at += length;
        played += 1;
      }
      if (at < end && played && between === 'ads') { programs[programs.length - 1].end = end; at = end; }
      if (at < end && (!turns || onTime)) { programs.push(this.offAir(at, end)); at = end; }
      before = turns && end;
    }
    if (at < to) programs.push(this.offAir(at, to));
    return this.joined(programs).filter(program => program.end > from);
  }

  /** What takes turns in a slot, under the name its place is remembered by. Null when it stays empty. */
  turns(channel, { title, kind, from, to }) {
    const { years } = channel.lineup;
    if (kind === 'movie') {
      const items = this.library.moviesFor(years, to - from, from);
      return items.length ? { key: `movies ${to - from} ${from >= 21 * 60 ? 'late' : 'early'}`, items: shuffled(items, channel.id) } : null;
    }
    const show = title && this.library.show(title);
    return show ? { key: show.key, show, items: show.episodesOf(years).map(({ item }) => item) } : null;
  }

  /**
   * The same turns with the day taken into account, as far as the channel asks for it: holiday episodes and specials on
   * their own days only, last season's episodes again in summer, and a new season in September.
   */
  onThisDay(usual, channel, slot, start, next) {
    const { extras = {}, years } = channel.lineup, holiday = extras.holidays ? holidayAt(start) : null;
    if (!usual) return null;
    const special = holiday && this.special(holiday, years, slot, start, next);
    if (special) return special;
    if (!usual.show) return usual;
    const about = extras.holidays ? usual.show.holidays : new Map();
    const itsDay = holiday ? usual.items.filter(({ id, filePath }) => about.get(id) === holiday && this.lengthOf(filePath) !== 0) : [], key = `${usual.key} ${holiday} ${seasonOf(start)}`;
    if ((next[key] || 0) < itsDay.length) return { key, items: itsDay, once: true };
    const ordinary = usual.items.some(({ id }) => !about.has(id)) ? { ...usual, skips: ({ id }) => about.has(id) } : usual;
    return extras.seasons ? this.inSeason(ordinary, channel, start, next) : ordinary;
  }

  /** One holiday special an evening, in the first slot it fits. */
  special(holiday, years, slot, start, next) {
    const day = new Date(start).toDateString(), key = `specials ${holiday} ${new Date(start).getFullYear()}`;
    if (slot.from < PRIME.from || slot.from >= PRIME.to || next.specialOn === day) return null;
    const items = this.library.specialsFor(holiday, years, slot.to - slot.from).filter(({ filePath }) => this.lengthOf(filePath) !== 0);
    if ((next[key] || 0) >= items.length) return null;
    return { key, items, once: true, begun: () => { next.specialOn = day; } };
  }

  inSeason(usual, channel, start, next) {
    const seasonAt = item => Number(item.seasonNum ?? item.season), season = seasonOf(start), { items, key } = usual;
    const place = this.upNext(usual, next[key] || 0), now = seasonAt(items[place]);
    if (isSummer(start)) {
      const last = seasonAt(items[(next[key] || 1) - 1] || items[0]);
      return { key: `${key} reruns ${season}`, items: shuffled(items.filter(item => seasonAt(item) === last && !usual.skips?.(item)), `${channel.id}${season}`) };
    }
    const opened = `${key} season`;
    if (next[opened] && next[opened] !== season && place && seasonAt(items[place - 1]) === now) {
      next[key] = Math.max(0, items.findIndex((item, index) => index > place && seasonAt(item) !== now));
    }
    next[opened] = season;
    return usual;
  }

  /** The place behind this one, past other files of the same episode. */
  after({ items, once }, place) {
    if (once) return place + 1;
    const same = other => other.seriesTitle && ['seriesTitle', 'seasonNum', 'season', 'episode'].every(part => other[part] === items[place][part]);
    let next = (place + 1) % items.length;
    while (next !== place && same(items[next])) next = (next + 1) % items.length;
    return next;
  }

  /** The place of the next one whose file is there; with none there the disk is away, and they are kept. */
  upNext({ items, skips = () => false }, place) {
    for (let ahead = 0; ahead < items.length; ahead += 1) {
      const item = items[(place + ahead) % items.length];
      if (!skips(item) && this.lengthOf(item.filePath) !== 0) return (place + ahead) % items.length;
    }
    return place % items.length;
  }

  seconds(item) { return this.lengthOf(item.filePath) || (Number(item.runtime) || 25) * 60; }

  program(item, start, length, slot) {
    const season = Number(item.seasonNum ?? item.season) || null, episode = Number(item.episode) || null;
    const name = item.seriesTitle ? `${item.seriesTitle} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}${item.episodeTitle ? ` — ${item.episodeTitle}` : ''}` : item.title;
    return { start, end: start + length, mediaId: item.id, filePath: item.filePath, duration: length / 1000, title: name, desc: item.overview || '',
      icon: item.thumbnail || '', season, episode, seriesTitle: item.seriesTitle || '', episodeTitle: item.episodeTitle || '', showTitle: item.seriesTitle || slot.title || item.title };
  }

  offAir(start, end) {
    return { start, end, mediaId: null, filePath: null, offAir: true, duration: (end - start) / 1000, title: 'Off air', desc: '', icon: '',
      season: null, episode: null, seriesTitle: '', episodeTitle: '', showTitle: '' };
  }

  /** Stretches off the air that follow each other become one. */
  joined(programs) {
    const list = [];
    for (const program of programs) {
      const last = list[list.length - 1];
      if (last?.offAir && program.offAir) list[list.length - 1] = this.offAir(last.start, program.end);
      else list.push(program);
    }
    return list;
  }
}

module.exports = { LineupClock, occurrences };
