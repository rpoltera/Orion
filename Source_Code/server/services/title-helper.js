'use strict';
/**
 * The helper in the search bar: "something funny from the 90s", "play Shrek", "put Heat on my list", "where do I set bedtimes".
 *
 * The AI the owner set up says what is meant and then picks from the person's own titles by number, so it can't name one that
 * isn't there. It decides nothing else: playing, the person's own watchlist and opening a page are all it can ask for.
 */
const AT_ONCE = 250;                    // titles the AI looks through
const SHOWN = 12;
const LONGEST = 300;                    // letters of a question
const ASKS = { most: 20, in: 10 * 60 * 1000 };
const ACTIONS = ['find', 'play', 'save', 'unsave', 'go', 'answer'];

const PAGES = [
  { page: 'home', name: 'Home' }, { page: 'movies', name: 'Movies' }, { page: 'tvshows', name: 'TV shows' }, { page: 'music', name: 'Music' }, { page: 'collections', name: 'Collections' }, { page: 'guide', name: 'TV guide, live channels' },
  { page: 'requests', name: 'Ask for a movie or show that is not here' }, { page: 'safety', name: 'Two-step sign-in, and where this person is signed in' },
  { page: 'settings:playback', name: 'Picture quality and direct play' },
  ...[['dashboard', 'Admin page'], ['year', 'Your year: what this person watched'], ['users', 'Users and what they may watch'], ['users:times', 'Bedtimes, daily limits and PIN for kids'], ['users:passwords', 'Passwords and reset links'], ['users:invite', 'Invite somebody'], ['users:letter', 'Weekly email'], ['users:downloads', 'Who may download'],
    ['streamforge', 'Channel Builder'], ['livetv', 'IPTV streams and their guide'], ['settings:subtitles', 'Subtitles'], ['settings:extras', 'Trailers, pre-rolls and commercials'], ['settings:outside', 'Outside access'], ['media-library', 'Library folders and scanning'],
    ['updates', 'Updates']].map(([page, name]) => ({ page, name, admin: true })),
];

const MEANING = `You help people find something to watch in their own media library and find their way in the app. Say what a person means. Answer with JSON only:
{"do": "find" to look for titles, "play" to start one, "save" to put a title on their watchlist, "unsave" to take it off, "go" to open a page of the app, "answer" for a question about the library itself,
"title": the title they name, or "", "kind": "movies", "shows" or "any", "genres": [numbers of genres they ask for], "years": {"from": year, "to": year} or null, "people": [names of actors or directors],
"wish": what else matters, in a few words, or "", "page": number of the page for "go", or 0, "reply": one short friendly sentence, only for "answer", else ""}
A title counts only when they name it. "Something like X" is a wish, not a title.`;
const PICKING = `You choose what fits a wish from a numbered list of somebody's own movies and shows, the best first, 12 at most. Use what you know about them.
Answer with JSON only: {"titles": [numbers], "reply": one short friendly sentence about the choice, without naming a title that is not in the list}. An empty list is fine.`;

const plain = text => String(text || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '').replace(/^(the|a|an) /, '').replace(/\s+/g, ' ').trim();
const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
const numbered = list => list.map((text, index) => `${index + 1}. ${text}`).join('\n');
const picked = (numbers, list) => [...new Set((Array.isArray(numbers) ? numbers : []).map(Number))].map(number => list[number - 1]).filter(Boolean);
const lists = value => (Array.isArray(value) ? value : []);

/** Everything a person may watch, each show once: { kind, id, title, year, ended, genres, people, rating }. */
function titlesOf(movies, episodes) {
  const peopleOf = item => [...lists(item.cast).map(person => person?.name || person), ...[item.director].flat()].filter(Boolean).map(plain);
  const aboutOf = item => plain(`${item.seriesTitle || item.title} ${item.overview || ''}`);
  const all = movies.map(item => ({ kind: 'movies', id: item.id, title: item.title || '', year: Number(item.year) || 0, ended: Number(item.year) || 0, genres: lists(item.genres), people: peopleOf(item), rating: Number(item.rating) || 0, about: aboutOf(item) }));
  const shows = new Map();
  for (const item of episodes) {
    const title = item.seriesTitle || item.title || '', year = Number(item.year) || 0, show = shows.get(title);
    if (!show) shows.set(title, { kind: 'shows', id: `show_${title}`, title, year, ended: year, genres: lists(item.genres), people: peopleOf(item), rating: Number(item.rating) || 0, about: aboutOf(item) });
    else if (year) { show.year = Math.min(show.year || year, year); show.ended = Math.max(show.ended, year); }
  }
  return [...all, ...shows.values()].filter(({ title }) => title);
}

/** The titles somebody means by a name, the closest first. */
function named(titles, name) {
  const wanted = plain(name);
  if (!wanted) return [];
  const near = ({ title }) => { const own = plain(title); return own === wanted ? 0 : own.startsWith(`${wanted} `) ? 1 : wanted.length > 3 && own.includes(wanted) ? 2 : own.length > 3 && wanted.startsWith(`${own} `) ? 3 : 9; };
  return titles.map(title => [near(title), title]).filter(([distance]) => distance < 9).sort(([a, x], [b, y]) => a - b || y.year - x.year).map(([, title]) => title);
}

class TitleHelper {
  /** ask(system, words) answers an object; titles(user) → { movies, episodes } they may watch. */
  constructor({ ask, titles, now = Date.now, mistake = message => new Error(message) }) { Object.assign(this, { ask, titles, now, mistake, asked: new Map() }); }

  count(user) {
    const since = this.now() - ASKS.in, times = (this.asked.get(user.id) || []).filter(time => time > since);
    if (times.length >= ASKS.most) throw this.mistake('That is a lot of questions. Wait a few minutes.');
    this.asked.set(user.id, [...times, this.now()]);
  }

  /** { do, reply, page, titles: [{ kind, id, title }] } */
  async help(words, user) {
    const question = clean(words).slice(0, LONGEST);
    if (question.length < 2) throw this.mistake('Say what you are looking for.');
    this.count(user);
    const { movies, episodes } = this.titles(user), all = titlesOf(movies, episodes), genres = [...new Set(all.flatMap(title => title.genres))].sort(), pages = PAGES.filter(({ admin }) => !admin || user.role === 'admin');
    const facts = `The library has ${movies.length} movies and ${all.length - movies.length} shows with ${episodes.length} episodes. It is ${new Date(this.now()).toDateString()}.`;
    const said = await this.ask(MEANING, `${facts}\n\nGenres:\n${numbered(genres)}\n\nPages:\n${numbered(pages.map(({ name }) => name))}\n\nThe person says: ${question}`);
    const wants = ACTIONS.includes(said.do) ? said.do : 'find', reply = clean(said.reply).slice(0, 300);
    if (wants === 'go' && pages[Number(said.page) - 1]) { const { page, name } = pages[Number(said.page) - 1]; return { do: 'go', page, reply: name.split(/[:,]/)[0], titles: [] }; }
    if (wants === 'answer' && reply) return { do: 'answer', reply, titles: [] };
    const answer = (found, text) => ({ do: found.length && wants !== 'go' && wants !== 'answer' ? wants : 'find', reply: text, titles: found.slice(0, SHOWN).map(({ kind, id, title }) => ({ kind, id, title })) });
    if (clean(said.title)) {
      const found = named(all, said.title);
      if (found.length) return answer(found, '');
      if (wants !== 'find') return answer([], `"${clean(said.title)}" is not in the library.`);
    }
    const some = this.narrow(all, said, genres, question), { titles = [], reply: why } = some.length ? await this.ask(PICKING, `Wish: ${question}\n\nTitles:\n${numbered(some.map(({ title, year, kind, genres: of }) => `${title} (${year || '?'}; ${kind === 'shows' ? 'show' : 'movie'}; ${of.slice(0, 3).join('/') || '?'})`))}`) : {};
    const found = picked(titles, some);
    return answer(found, found.length ? clean(why).slice(0, 300) : 'I found nothing like that in the library.');
  }

  /** The titles worth showing to the AI: what was asked for, or a little less strictly when that leaves nothing. */
  narrow(all, { kind, genres, years, people, wish }, known, question) {
    const about = [...new Set(plain(`${question} ${wish}`).split(' '))].filter(word => word.length > 3).map(word => word.replace(/s$/, ''));
    const worth = title => title.rating + Math.random() + about.filter(word => title.about.includes(word)).length * 100;      // a word of the wish in its story counts most
    const wanted = picked(genres, known), names = lists(people).map(plain).filter(Boolean), from = Number(years?.from) || 0, to = Number(years?.to) || 9999;
    const tests = [
      title => kind !== 'movies' && kind !== 'shows' ? true : title.kind === kind,
      title => !names.length || names.some(name => title.people.some(person => person.includes(name))),
      title => (!from && to === 9999) || (title.year && title.year <= to && title.ended >= from),
      title => !wanted.length || wanted.some(genre => title.genres.includes(genre)),
    ];
    for (let strict = tests.length; strict > 0; strict--) {
      const some = all.filter(title => tests.slice(0, strict).every(test => test(title)));
      if (some.length || (names.length && strict === 2)) return some.map(title => [worth(title), title]).sort(([a], [b]) => b - a).slice(0, AT_ONCE).map(([, title]) => title);
    }
    return [];
  }
}

module.exports = { TitleHelper, titlesOf, named };
