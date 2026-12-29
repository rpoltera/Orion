const nameOf = item => String(item.showName || item.seriesTitle || item.title || '').trim();

/** The shows that a list of episodes belongs to, each once, as the library knows them. */
export function showsOf(episodes, library) {
  const known = new Map(library.map(show => [nameOf(show).toLowerCase(), show]));
  const shows = new Map();
  for (const episode of episodes) {
    const name = String(episode.seriesTitle || episode.showName || episode.title || '').trim(), key = name.toLowerCase();
    if (name && !shows.has(key)) shows.set(key, known.get(key) || { ...episode, showName: name, title: name, filePath: undefined });      // a show, not one of its files
  }
  return [...shows.values()];
}
