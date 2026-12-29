'use strict';
/**
 * A channel described in plain words, turned into the choices of the Channel Builder by the AI the owner has set up.
 *
 * The AI only ever picks numbers from the lists it is given, so it can't bring up a show or a network that isn't there.
 */
const { WEEK } = require('./aired-lineups');

const AT_ONCE = 250;                    // shows the AI looks through in one question
const LONGEST = 500;                    // letters of a description
const DAY = 24 * 60, HALF_HOUR = 30, THIS_YEAR = () => new Date().getFullYear();

const CHOICES = `You set up a TV channel in a media server from what its owner says. Answer with JSON only:
{"name": short channel name, "category": one or two words for the guide such as "Cartoons",
"network": number of the network it should be like, or 0 for none in particular or several,
"years": {"from": year, "to": year}, "days": [names of days in English], "from": "HH:MM", "to": "HH:MM" (24 hours; the end of the day is "24:00"),
"genres": [numbers of genres, none for everything], "marathon": true only when they ask for a marathon of one show or of movies,
"blocks": [parts of the week that should have something else, each {"days": [names of days], "from": "HH:MM", "to": "HH:MM", "genres": [numbers of genres], "movies": true only for movies}],
"pick": what kind of shows to look for in the library, in a few words, or "" when network, years and genres say it all}
Leave out nothing. Use every day and 06:00 to 24:00 when they don't say.
When they want a whole network and, say, cartoons on Saturday morning, the network goes above and the cartoons are a block (Saturday, 07:00 to 12:00). Without such parts, blocks is [].`;
const PICKING = `You choose TV shows for a group. You get a wish and a numbered list of shows with their first year, networks and genres.
Use what you know about the shows, such as the channel and the time of day they were on. Answer with JSON only: {"shows": [numbers that fit]}. An empty list is fine. Never explain.`;

const numbered = list => list.map((text, index) => `${index + 1}. ${text}`).join('\n');
const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
/** "19:20" as minutes after midnight, on the half hour. */
const minutesOf = (value, usual) => {
  const [, hours, minutes] = /^(\d{1,2}):(\d\d)$/.exec(clean(value)) || [];
  return hours === undefined ? usual : Math.min(DAY, Math.max(0, Math.round((hours * 60 + Number(minutes)) / HALF_HOUR) * HALF_HOUR));
};
const picked = (numbers, list) => [...new Set((Array.isArray(numbers) ? numbers : []).map(Number))].map(number => list[number - 1]).filter(Boolean);

const daysOf = names => WEEK.filter(day => (Array.isArray(names) ? names : []).some(name => clean(name).toLowerCase().startsWith(day.slice(0, 3))));

/** The time blocks an answer has, as the builder keeps them. One without days, hours or a kind of show is left out. */
const blocksOf = (said, genres) => (Array.isArray(said) ? said : []).slice(0, 12).map(block => ({
  days: daysOf(block?.days), from: minutesOf(block?.from, 0), to: minutesOf(block?.to, 0), plays: block?.movies === true ? 'movies' : 'genres',
  genres: picked(block?.genres, genres).slice(0, 5), shows: [], list: '', network: null, years: null,
})).filter(({ days, from, to, plays, genres: kinds }) => days.length && to > from && (plays === 'movies' || kinds.length));

class ChannelIdeas {
  /** ask(system, words) answers an object. mistake(message) makes the error a person gets to read. */
  constructor({ ask, mistake = message => new Error(message) }) { Object.assign(this, { ask, mistake }); }

  wish(words) {
    const wish = clean(words).slice(0, LONGEST);
    if (wish.length < 3) throw this.mistake('Say in a few words what you would like.');
    return wish;
  }

  /** The shows that fit a wish, from the library's own. */
  async pick(words, shows) {
    const wish = this.wish(words), found = [];
    for (let at = 0; at < shows.length; at += AT_ONCE) {
      const some = shows.slice(at, at + AT_ONCE);
      const lines = some.map(({ title, year, networks, genres }) => `${title} (${year || '?'}; ${networks.slice(0, 2).join('/') || '?'}; ${genres.slice(0, 3).join('/') || '?'})`);
      found.push(...picked((await this.ask(PICKING, `Wish: ${wish}\n\nShows:\n${numbered(lines)}`)).shows, some));
    }
    return found;
  }

  /** { name, group, recipe, pick }: recipe as the builder has it. options: { aired, networks, genres }. */
  async channel(words, { aired, networks, genres }) {
    const wish = this.wish(words), stations = [...aired, ...networks];
    const said = await this.ask(CHOICES, `What the owner says: ${wish}\n\nNetworks:\n${numbered(stations)}\n\nGenres:\n${numbered(genres)}`);
    const year = value => Math.min(THIS_YEAR(), Math.max(1946, Math.round(Number(value)) || 0)), first = Number(said.years?.from) ? year(said.years.from) : 1990;
    const last = Math.max(first, Number(said.years?.to) ? year(said.years.to) : Math.min(first + 9, THIS_YEAR()));
    const days = daysOf(said.days);
    const from = Math.min(minutesOf(said.from, 6 * 60), DAY - HALF_HOUR), until = minutesOf(said.to, DAY);
    return {
      name: clean(said.name).slice(0, 80), group: clean(said.category).slice(0, 40), marathon: said.marathon === true, pick: clean(said.pick).slice(0, 200),
      recipe: { network: stations[Number(said.network) - 1] || '', years: { from: first, to: Math.min(last, first + 29) }, days: days.length ? days : WEEK,
        from, to: until > from ? until : DAY, genres: picked(said.genres, genres).slice(0, 5), empty: 'best', blocks: blocksOf(said.blocks, genres) },
    };
  }
}

module.exports = { ChannelIdeas };
