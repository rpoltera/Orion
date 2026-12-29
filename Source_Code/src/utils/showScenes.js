import { movieScenes } from './movieTrailer';

const TRIES = 3;                   // episodes, when a file turns out to be missing or too short

/** The episodes of a show, without those known to have no file. */
export async function episodesOf(api, showName) {
  const response = await fetch(`${api}/library/tvShows/byShow/${encodeURIComponent(showName)}`).catch(() => null);
  const { items = [] } = response?.ok ? await response.json() : {};
  return items.filter(({ id, filePath }) => id && filePath !== null && filePath !== '');
}

/** Scenes from a random episode, as a playlist; null when there are none to be had. */
export async function showScenes(api, episodes, signal, { random = Math.random, scenesOf = movieScenes } = {}) {
  const left = [...episodes];
  for (let attempt = 0; attempt < TRIES && left.length; attempt += 1) {
    const [episode] = left.splice(Math.floor(random() * left.length), 1);
    const url = await scenesOf(api, episode.id, signal);
    if (url) return url;
  }
  return null;
}
