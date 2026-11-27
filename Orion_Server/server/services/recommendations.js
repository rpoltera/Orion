// Home recommendations: random titles rated 7+, refreshed every 5 minutes.
const cache = new Map();

function recommendations(db, type) {
  const key = type === 'movies' ? 'movies' : 'tv';
  const now = Date.now();
  const saved = cache.get(key);
  if (saved && now - saved.ts < 300000) return saved.items;
  let pool;
  if (key === 'movies') {
    pool = db.movies.filter(movie => movie.rating >= 7);
  } else {
    const seen = new Set();
    pool = db.tvShows.filter(episode => {
      const name = episode.seriesTitle || episode.showName;
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    }).filter(episode => episode.rating >= 7);
  }
  const items = pool.sort(() => Math.random() - 0.5).slice(0, 20);
  cache.set(key, { items, ts: now });
  return items;
}

module.exports = { recommendations };
