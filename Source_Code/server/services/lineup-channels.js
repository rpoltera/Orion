'use strict';
/** Channels made from a week plan: what can be chosen, the plan for a recipe, and keeping a channel's programs right. */
const { AiredLineups, WEEK } = require('./aired-lineups');
const { LineupLibrary } = require('./lineup-library');
const { LineupPlanner } = require('./lineup-planner');
const { LineupClock } = require('./lineup-clock');
const { FileLengths } = require('./file-lengths');
const { ChannelLogos } = require('./channel-logos');
const { CORNERS } = require('./channel-look');
const { ShowLists } = require('./show-lists');
const { seasonOf } = require('./tv-calendar');
const fs = require('fs');
const path = require('path');

const AIRED = ['ABC', 'CBS', 'Fox', 'NBC', 'The WB', 'UPN', 'The CW'];
const DAY = 24 * 60, MOST_SLOTS = 7 * 48;
const COMING_UP = 40;                   // episodes of each show measured ahead of time
const ROUNDS = 8;                       // a schedule made again with the real lengths can bring up new files
const SEASON_WEEKS = 35;                // from the middle of September to the middle of May
const SAMPLE = 3, CLIP = 1 / 3;         // a show whose first episodes all last less than this part of its slot is only clips
const MOVIES = 'movies';                // a marathon of movies instead of a show
const BETWEEN = ['early', 'blank', 'ads'], KINDS = ['aired', 'best', 'movie', 'blank', 'chosen'], EMPTY = ['best', 'blank'];

class Mistake extends Error {}
const need = (right, message) => { if (!right) throw new Mistake(message); };
const minutes = value => Number.isInteger(value) && value >= 0 && value <= DAY && value % 5 === 0;

/** The day a channel goes back to, or null. */
function dayOf(since) {
  const day = /^\d{4}-\d\d-\d\d$/.test(String(since)) ? new Date(`${since}T12:00`).getTime() : NaN;
  return day > new Date(1946, 8, 15) && day < Date.now() ? day : null;
}

const PLAYS = ['genres', 'shows', 'group', 'network', 'movies', 'blank'], MOST_BLOCKS = 30;
const texts = (list, most) => (Array.isArray(list) ? list : []).map(text => String(text).slice(0, 200)).slice(0, most);

/** The time blocks of a week, kept so that they can be changed later. The page has laid them into the slots already. */
function checkedBlocks(blocks) {
  need(!blocks || (Array.isArray(blocks) && blocks.length <= MOST_BLOCKS), `At most ${MOST_BLOCKS} time blocks.`);
  return (blocks || []).map(({ days = [], from, to, plays, genres, shows, list, network, years }) => {
    need(minutes(from) && minutes(to) && to > from && PLAYS.includes(plays), 'A time block has a wrong time.');
    const [first, last] = [Number(years?.from), Number(years?.to)];
    return { days: WEEK.filter(day => days.includes(day)), from, to, plays, genres: texts(genres, 10), shows: texts(shows, 60), list: String(list || '').slice(0, 60),
      network: typeof network === 'string' ? network.slice(0, 60) : null, years: first >= 1946 && last >= first ? { from: first, to: last } : null };
  });
}

/** A recipe as it may be used, or a Mistake that says what is wrong with it. */
function checkedRecipe({ network = '', years = {}, days = [], from = 0, to = DAY, genres = [], empty = 'best', list = '', marathon = '', since = '', blocks = [] } = {}) {
  const back = dayOf(since), [first, last] = back ? [seasonOf(back), seasonOf(back)] : [Number(years.from), Number(years.to)];
  need(first >= 1946 && last <= new Date().getFullYear() && first <= last && last - first < 30, 'Choose the years, at most thirty.');
  const chosen = WEEK.filter(day => days.includes(day));
  need(chosen.length, 'Choose at least one day.');
  need(minutes(from) && minutes(to) && to - from >= 30, 'The end has to be at least half an hour after the start.');
  return { network: String(network).slice(0, 60), years: { from: first, to: last }, days: chosen, from, to,
    genres: (Array.isArray(genres) ? genres : []).map(String).slice(0, 10), empty: EMPTY.includes(empty) ? empty : 'best',
    list: String(list || '').slice(0, 60), marathon: String(marathon || '').slice(0, 200), since: back ? since : '', ...(blocks?.length && { blocks: checkedBlocks(blocks) }) };
}

function checkedSlots(slots, library) {
  need(Array.isArray(slots) && slots.length && slots.length <= MOST_SLOTS, 'There is nothing in this schedule yet.');
  const checked = slots.map(({ day, from, to, title, kind }) => {
    need(WEEK.includes(day) && minutes(from) && minutes(to) && from < to && KINDS.includes(kind), 'A slot has a wrong day or time.');
    need(!title || library.show(title), `"${title}" is not in your library.`);
    return { day, from, to, title: title || null, kind };
  }).sort((a, b) => WEEK.indexOf(a.day) - WEEK.indexOf(b.day) || a.from - b.from);
  checked.forEach((slot, index) => {
    const before = checked[index - 1];
    need(!before || before.day !== slot.day || before.to <= slot.from, 'Two slots are at the same time.');
  });
  return checked;
}

const OFF_AIR = ['card', 'bars', 'guide'], LOGO = ['off', 'always', 'sometimes'];
const RETRO = ['static', 'tube', 'vhs', 'mono'];
const between = (value, least, most, usual) => { const number = Math.round(Number(value)); return number >= least && number <= most ? number : usual; };

/** A channel's extras as they may be used. logos: the uploaded ones. */
function checkedExtras({ offAir, signOff, next, holidays, seasons, logo = {}, retro = {} } = {}, logos) {
  const file = logos.path(logo?.name);
  return {
    offAir: OFF_AIR.includes(offAir) ? offAir : 'card', signOff: signOff === true, next: next === true, holidays: holidays === true, seasons: seasons === true,
    logo: { name: file ? logo.name : '', file: file || '', round: file ? logos.round(logo.name) : 0, show: file && LOGO.includes(logo.show) ? logo.show : 'off', corner: CORNERS[logo?.corner] ? logo.corner : 'bottom right',
      seconds: between(logo?.seconds, 5, 10, 0), minutes: between(logo?.minutes, 2, 60, 10) },
    retro: { on: retro?.on === true, ...Object.fromEntries(RETRO.map(part => [part, retro?.[part] === true])) },
  };
}

class LineupChannels {
  /** getLibrary() answers Orion's db. dir is where the TV schedules and file lengths are kept. */
  constructor({ dir, getLibrary, aired, lengths, logos }) {
    this.logos = logos || new ChannelLogos({ dir: path.join(dir, 'channel-logos') });
    this.getLibrary = getLibrary;
    this.aired = aired || new AiredLineups({ store: path.join(dir, 'aired-lineups.json') });
    this.lengths = lengths || new FileLengths({ store: path.join(dir, 'file-lengths.json') });
    this.loading = this.lengths.load?.();
    this.lists = new ShowLists({ file: path.join(dir, 'show-lists.json'), library: () => this.library, mistake: message => new Mistake(message) });
  }

  /** Read from the library once a minute at most, or when it is a different list. */
  get library() {
    const { tvShows, movies } = this.getLibrary();
    const fresh = this.read && this.read.tvShows === tvShows && this.read.count === tvShows?.length && Date.now() - this.read.at < 60000;
    if (!fresh) this.read = { tvShows, count: tvShows?.length, at: Date.now(), library: new LineupLibrary({ tvShows, movies }) };
    return this.read.library;
  }

  options() {
    const shows = [...this.library.shows.values()], count = list => list.reduce((counts, name) => counts.set(name, (counts.get(name) || 0) + 1), new Map());
    const known = new Set(AIRED.map(name => name.toLowerCase()));
    const others = [...count(shows.flatMap(({ networks }) => networks))].filter(([name, shown]) => shown > 2 && !known.has(name.toLowerCase()));
    return { aired: AIRED, networks: others.sort((a, b) => b[1] - a[1]).map(([name]) => name),
      genres: [...count(shows.flatMap(({ genres }) => genres))].filter(([, shown]) => shown > 2).map(([name]) => name).sort(),
      shows: shows.map(({ title, year, ended, slot }) => ({ title, year, ended, slot })).sort((a, b) => a.title.localeCompare(b.title)) };
  }

  /** { slots, seasons }: while seasons.read is below seasons.of the real schedules are still being fetched. */
  async plan(wish, userId) {
    const recipe = checkedRecipe(wish);
    if (recipe.marathon) return { slots: this.marathon(recipe), seasons: { of: 0, read: 0 } };
    const only = recipe.list ? this.lists.keysOf(recipe.list) : null;
    need(!recipe.list || only?.size, 'That group has no shows any more.');
    const aired = !recipe.network || AIRED.includes(recipe.network);
    const seasons = aired ? this.aired.ready(recipe.years) : { of: 0, read: 0 };
    if (seasons.read < seasons.of) return { slots: null, seasons };
    const watched = this.getLibrary().watchHistory?.[userId] || {};
    const seen = new Set([...this.library.shows.values()].filter(({ episodes }) => episodes.some(({ item }) => watched[item.id])).map(({ key }) => key));
    const source = aired ? this.aired : { on: async () => [] };
    await this.loading;
    const unfit = new Set();
    let slots;
    do slots = await new LineupPlanner({ aired: source, library: this.library, seen, unfit, only }).plan(recipe); while (await this.findUnfit(slots, unfit));
    return { slots, seasons };
  }

  /** All the years of a show, as far as a channel can go. */
  yearsOf({ year, ended }) { const from = Math.max(1946, year || 1990); return { from, to: Math.max(from, Math.min(ended || from, new Date().getFullYear(), from + 29)) }; }

  /** One show, or movies, for all of the chosen hours. */
  marathon({ marathon, days, from, to }) {
    const isMovies = marathon === MOVIES, show = !isMovies && this.library.show(marathon);
    need(isMovies || show, `"${marathon}" is not in your library.`);
    return days.map(day => ({ day, from, to, title: show ? show.title : null, kind: show ? 'chosen' : 'movie', was: [], choices: [] }));
  }

  /** Looks at a few files of the shows in a plan. True when one is only clips or its files are gone, so the plan has to be made again. */
  async findUnfit(slots, unfit) {
    const shows = [...new Set(slots.map(({ title }) => title).filter(Boolean))].map(title => this.library.show(title)), before = unfit.size;
    const sample = show => show.episodes.slice(0, SAMPLE).map(({ item }) => item.filePath);
    await this.lengths.learn(shows.flatMap(sample));
    for (const show of shows) {
      const lengths = sample(show).map(file => this.lengths.of(file)).filter(Boolean);
      const playable = lengths.length ? Math.max(...lengths) >= show.slot * 60 * CLIP : show.episodes.some(({ item }) => fs.existsSync(item.filePath));
      if (!playable) unfit.add(show.key);
    }
    return unfit.size > before;
  }

  /** What a network really showed on one day of a year, for whoever asks. */
  async listing({ network, year, day }) {
    need(AIRED.includes(network) && WEEK.includes(day), `Choose one of ${AIRED.join(', ')} and a day.`);
    const { years } = checkedRecipe({ years: { from: year, to: year }, days: [day] }), seasons = this.aired.ready(years);
    return { shows: seasons.read < seasons.of ? null : await this.aired.on({ year: years.from, day, network }), seasons };
  }

  /** What is kept with the channel. */
  lineup({ recipe, slots, between, extras }) {
    const checked = checkedRecipe(recipe);
    return { recipe: checked, years: checked.years, slots: checkedSlots(slots, this.library), between: BETWEEN.includes(between) ? between : 'early',
      extras: checkedExtras(extras, this.logos) };
  }

  programs(channel, from, to, cursor, joining) {
    return new LineupClock({ library: this.library, lengthOf: file => this.lengths.of(file) }).programs(channel, from, to, cursor, joining);
  }

  /** Where each show is now, so that changing the plan does not skip the week that was already scheduled. */
  placesNow(channel, now = Date.now()) {
    const clock = new LineupClock({ library: this.library }), coming = (channel.scheduledPrograms || []).filter(({ end, mediaId }) => end > now && mediaId);
    const places = { ...channel.scheduleCursor?.lineup };
    for (const slot of channel.lineup?.slots || []) {
      const turns = clock.turns(channel, slot), ids = new Set(turns?.items.map(({ id }) => id));
      const next = coming.find(({ mediaId }) => ids.has(mediaId));
      if (next) places[turns.key] = turns.items.findIndex(({ id }) => id === next.mediaId);
    }
    return places;
  }

  /** Where each show was on the day a channel goes back to: as far into its season as the season itself was. */
  placesOn(channel, day) {
    const clock = new LineupClock({ library: this.library }), places = {}, season = seasonOf(day), opened = new Date(season, 8, 15).getTime();
    const part = Math.min(0.999, (day - opened) / (SEASON_WEEKS * 7 * 864e5));
    for (const slot of channel.lineup.slots) {
      const turns = clock.turns(channel, slot);
      if (!turns?.show) continue;
      const known = new Map(turns.show.episodes.map(episode => [episode.item.id, turns.show.yearOf(episode)]));
      const first = turns.items.findIndex(({ id }) => known.get(id) >= season), count = turns.items.filter(({ id }) => known.get(id) === season).length;
      places[turns.key] = first < 0 ? 0 : (first + Math.floor(count * part)) % turns.items.length;
    }
    return places;
  }

  /** Makes the schedule, measures the files in it, and makes it again until the times are real. */
  async settle(channel, rebuild) {
    await this.loading;
    const { since } = channel.lineup.recipe || {}, cursor = channel.scheduleCursor ||= {}, goesBack = since && cursor.since !== since;
    const places = goesBack ? this.placesOn(channel, dayOf(since)) : this.placesNow(channel);
    cursor.since = since || '';
    for (let round = 0; round < ROUNDS; round += 1) {
      (channel.scheduleCursor ||= {}).lineup = { ...places };
      const programs = rebuild(channel);
      if (!await this.lengths.learn(programs.map(({ filePath }) => filePath).filter(Boolean))) break;
    }
    this.lookAhead(channel);
  }

  /** Measures what is up after the schedule that is there, for when it is made longer. */
  lookAhead(channel) {
    const clock = new LineupClock({ library: this.library }), files = new Set();
    for (const slot of channel.lineup.slots) {
      const turns = clock.turns(channel, slot), place = channel.scheduleCursor?.lineup?.[turns?.key] || 0;
      for (let ahead = 0; turns && ahead < Math.min(COMING_UP, turns.items.length); ahead += 1) files.add(turns.items[(place + ahead) % turns.items.length].filePath);
    }
    return this.lengths.learn([...files]).catch(error => console.warn(`[Lineups] ${error.message}`));
  }
}

module.exports = { LineupChannels, Mistake };
