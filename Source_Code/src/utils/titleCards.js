/** The library as one card for each title: every movie, and each show once with its episodes. */
export function showCards(episodes = []) {
  const shows = new Map();
  for (const episode of episodes) {
    const showName = episode.seriesTitle || episode.showName || episode.title || 'Unknown Show';
    let show = shows.get(showName);
    if (!show) {
      show = { id: `show_${showName}`, showName, title: showName, type: 'tvShows', mediaType: 'tvShows', thumbnail: null, backdrop: episode.backdrop || null, overview: episode.overview || null, rating: episode.rating || null, year: episode.year || null, episodes: [] };
      shows.set(showName, show);
    }
    show.episodes.push(episode);
    show.thumbnail ||= episode.thumbnail || null;
    if (episode.rating && parseFloat(episode.rating) > parseFloat(show.rating || 0)) show.rating = episode.rating;
  }
  return [...shows.values()];
}

const card = (item, type) => ({ ...item, type, mediaType: type });

/** Everything whose name has these words in it. */
export function cardsNamed(library, words) {
  const wanted = words.trim().toLowerCase();
  if (!wanted) return [];
  const others = ['movies', 'music', 'musicVideos'].flatMap(type => (library[type] || []).filter(({ title }) => title?.toLowerCase().includes(wanted)).map(item => card(item, type)));
  return [...others, ...showCards(library.tvShows).filter(({ showName }) => showName.toLowerCase().includes(wanted))];
}

/** The cards of titles the server named: [{ kind: 'movies' | 'shows', id }]. */
export function cardsOf(library, titles) {
  const shows = titles.some(({ kind }) => kind === 'shows') ? new Map(showCards(library.tvShows).map(show => [show.id, show])) : new Map(), movies = new Map((library.movies || []).map(movie => [movie.id, movie]));
  return titles.map(({ kind, id }) => (kind === 'shows' ? shows.get(id) : movies.has(id) && card(movies.get(id), 'movies'))).filter(Boolean);
}
