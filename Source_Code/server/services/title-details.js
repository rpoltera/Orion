'use strict';
/** The words the Roku shows about the title in focus on its TV and Movie pages. Presenter: data in, text out. */
const { episodeInfo, nameInFile } = require('./episode-info');

const names = (value, most) => (Array.isArray(value) ? value : [value])
  .map(entry => String(entry?.name || entry || '').trim()).filter(Boolean).slice(0, most).join(', ');

function length(minutes) {
  const whole = Math.round(Number(minutes) || 0);
  if (whole <= 0) return '';
  return whole < 60 ? `${whole}m` : `${Math.floor(whole / 60)}h ${whole % 60}m`;
}

/** Minutes left of something begun. seen: the viewer's history entry. */
function timeLeft(seen, minutes) {
  const position = Number(seen?.position) || 0, share = Number(seen?.resumePct) || 0;
  const whole = Number(minutes) > 0 ? minutes * 60 : (share > 0 ? position / (share / 100) : 0);
  return position > 30 && whole > position ? `${length(Math.max(1, (whole - position) / 60))} left` : '';
}

const episodeCode = item => {
  const season = item.seasonNum || item.season, episode = item.episodeNum || item.episode;
  return season && episode ? `S${season} · E${episode}` : '';
};
const facts = list => list.filter(Boolean).map(String).join('   ');

const movieDetails = (item, seen) => ({
  heading: item.title || item.name || '', subheading: '',
  facts: facts([item.year, length(item.runtime), names(item.genres, 2)]),
  left: timeLeft(seen, item.runtime), people: names(item.cast, 3),
});

const episodeDetails = (item, seen, showName) => ({
  heading: showName, subheading: item.episodeTitle || nameInFile(String(item.filePath || '')),
  facts: facts([episodeCode(item), length(item.runtime)]),
  left: timeLeft(seen, item.runtime), people: '',
});

/** newest: the show's episode added last. */
const showDetails = (newest, showName, subheading = '') => ({
  heading: showName, subheading,
  facts: facts([newest.year, newest.seasonCount > 0 && `${newest.seasonCount} season${newest.seasonCount === 1 ? '' : 's'}`, names(newest.genres, 2)]),
  left: '', people: names(newest.cast, 3),
});

const NEW_FOR = 90 * 24 * 60 * 60 * 1000;
/** Some info files give the film series as if it were an actor. */
const listed = (value, most) => (Array.isArray(value) ? value : [value])
  .map(entry => String(entry?.name || entry || '').trim()).filter(name => name && !/ Collection$/i.test(name)).slice(0, most);
const placeOf = item => (Number(item.seasonNum || item.season) || 0) * 10000 + (Number(item.episodeNum || item.episode) || 0);

/** The episode of a show that was added last; of those added together, the last one of the show. */
const newestOf = episodes => episodes.reduce((best, item) => {
  const later = best ? Date.parse(item.addedAt || 0) - Date.parse(best.addedAt || 0) || placeOf(item) - placeOf(best) : 1;
  return later > 0 ? item : best;
}, null);

/** What a banner or the player says about a title: { title, cover, subtitle, facts, people, story }. words: the episode's own { name, story }. */
const movieWords = item => ({ title: item.title || item.name || '', cover: item.thumbnail || '', subtitle: '',
  facts: [item.year, length(item.runtime), names(item.genres, 2)].filter(Boolean).map(String), people: listed(item.cast, 3), story: item.overview || item.description || '' });

const episodeWords = (item, showName, words) => ({ ...movieWords(item), title: showName, facts: [length(item.runtime)].filter(Boolean),
  subtitle: [episodeCode(item), words.name || nameInFile(String(item.filePath || ''))].filter(Boolean).join('  '), story: words.story || item.overview || '' });

/** A show with a new episode is about that episode. */
function showWords(episodes, showName, newest, words, now = Date.now()) {
  const seasons = new Set(episodes.map(item => Number(item.seasonNum || item.season)).filter(Boolean)).size;
  const about = { ...movieWords(newest), title: showName,
    facts: [newest.year, seasons > 0 && `${seasons} season${seasons === 1 ? '' : 's'}`, names(newest.genres, 2)].filter(Boolean).map(String) };
  if (!isNew(newest, now)) return about;
  const { subtitle, story } = episodeWords(newest, showName, words);
  return { ...about, subtitle: subtitle && `New: ${subtitle}`, story };
}
const isNew = (item, now = Date.now()) => Date.parse(item.addedAt) > now - NEW_FOR;

/** Gives episode cards their own names and stories from the info files, as far as those can be read in time. */
async function addStories(cards, itemOf, { parallel = 8, within = 1500 } = {}) {
  const queue = cards.values();
  let late = false;
  const worker = async () => {
    for (const card of queue) {
      if (late) return;
      const item = itemOf(card);
      if (!item?.filePath) continue;
      const { name, plot } = await episodeInfo(item.filePath);
      if (late) return;
      if (name) card.subheading = name;
      if (plot) card.description = plot;
    }
  };
  let timer;
  await Promise.race([
    Promise.all(Array.from({ length: parallel }, worker)),
    new Promise(resolve => { timer = setTimeout(resolve, within); }),
  ]);
  clearTimeout(timer);
  late = true;
}

module.exports = { movieWords, episodeWords, showWords, newestOf, isNew, movieDetails, episodeDetails, showDetails, addStories, length, timeLeft };
