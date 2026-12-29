import { WEEKEND, WORKDAYS } from './lineupTimes';

/** Time blocks of a channel's week: days and hours that get their own kind of show, over the rest of the week. */

const hour = number => number * 60, MOVIE = 120, SHORTEST_MOVIE = 90;

/** The block's own days and hours, one stretch for each day: lay(day) answers its slots. */
const everyDay = ({ days }, lay) => days.flatMap(day => lay(day));

/** The picked shows in their order, again and again. A rest that is too short for all of them stays off the air. */
function rotation({ from, to, shows, days }, library) {
  const list = shows.map(title => library.find(show => show.title === title)).filter(Boolean);
  if (!list.length) return [];
  return everyDay({ days }, day => {
    const slots = [];
    let at = from, turn = 0, tooLong = 0;
    while (at < to && tooLong < list.length) {
      const show = list[turn % list.length];
      turn += 1;
      if (at + show.slot > to) { tooLong += 1; continue; }
      tooLong = 0;
      slots.push({ day, from: at, to: at + show.slot, title: show.title, kind: 'chosen' });
      at += show.slot;
    }
    return at < to ? [...slots, { day, from: at, to, title: null, kind: 'blank' }] : slots;
  });
}

function movies({ from, to, days }) {
  return everyDay({ days }, day => {
    const slots = [];
    for (let at = from; at < to;) {
      const end = to - (at + MOVIE) < SHORTEST_MOVIE ? to : at + MOVIE;
      slots.push({ day, from: at, to: end, title: null, kind: 'movie' });
      at = end;
    }
    return slots;
  });
}

/**
 * What a block can play. slots(block, library) lays it here; ask(block) is what Orion has to be asked instead.
 * isReady says when there is enough to go by.
 */
export const PLAYS = {
  genres: { label: 'A kind of show', isReady: ({ genres }) => genres.length > 0, ask: ({ genres }) => ({ genres, list: '' }) },
  shows: { label: 'Shows I pick', isReady: ({ shows }) => shows.length > 0, slots: rotation },
  group: { label: 'One of my groups', isReady: ({ list }) => Boolean(list), ask: ({ list }) => ({ genres: [], list }) },
  network: { label: 'What the network had on', isReady: () => true, ask: () => ({ genres: [], list: '' }) },
  movies: { label: 'Movies', isReady: () => true, slots: movies },
  blank: { label: 'Nothing (off the air)', isReady: () => true, slots: ({ days, from, to }) => everyDay({ days }, day => [{ day, from, to, title: null, kind: 'blank' }]) },
};

export const isReady = block => block.days.length > 0 && PLAYS[block.plays].isReady(block);

/** The recipe Orion gets for a block it has to fill. Network and years are the channel's, unless the block has its own. */
export const recipeOf = (block, recipe) => ({ ...recipe, marathon: '', since: block.years ? '' : recipe.since, network: block.network ?? recipe.network, years: block.years || recipe.years,
  days: block.days, from: block.from, to: block.to, ...PLAYS[block.plays].ask(block), blocks: undefined });

export const BLOCK = { days: ['saturday'], from: hour(7), to: hour(12), plays: 'genres', genres: [], shows: [], list: '', network: null, years: null };

/** Blocks to begin with. genres are names in the library; the ones it doesn't have are left out. */
const SUGGESTED = [
  ['Saturday morning cartoons', { genres: ['Animation'] }],
  ['After-school cartoons', { days: WORKDAYS, from: hour(15), to: hour(17), genres: ['Animation'] }],
  ['Daytime soaps and talk', { days: WORKDAYS, from: hour(10), to: hour(15), genres: ['Soap', 'Talk'] }],
  ['Prime-time comedies', { days: WORKDAYS, from: hour(20), to: hour(22), genres: ['Comedy'] }],
  ['Late-night movies', { days: ['friday', 'saturday'], from: hour(22), to: hour(24), plays: 'movies' }],
  ['Weekend afternoon movies', { days: WEEKEND, from: hour(13), to: hour(17), plays: 'movies' }],
];
export const suggestions = genres => SUGGESTED
  .map(([name, some]) => [name, { ...BLOCK, ...some, ...(some.genres && { genres: some.genres.filter(genre => genres.includes(genre)) }) }])
  .filter(([, block]) => isReady(block));
