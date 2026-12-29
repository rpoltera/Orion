import { useCallback } from 'react';
import { useApp } from '../contexts/AppContext';
import inChanceOrder from '../utils/chanceOrder';

const SHUFFLED = 100;           // episodes at a time
const json = address => fetch(address).then(answer => (answer.ok ? answer.json() : {})).catch(() => ({}));

export const isShow = item => item.type === 'tvShows' && !item.filePath;
export const playLabel = item => (isShow(item) ? 'Play next episode' : 'Play');
const showName = item => item.showName || item.seriesTitle || item.title;

/** Starts a title at once. A show goes on where this viewer left it, or begins with its first episode. */
export default function usePlayTitle() {
  const { API, playMedia } = useApp();
  return useCallback(async item => {
    if (!isShow(item) || !showName(item)) { playMedia(item); return; }
    const name = encodeURIComponent(showName(item));
    const episode = (await json(`${API}/tv/next/${name}`)).episode || (await json(`${API}/library/tvShows/byShow/${name}`)).items?.[0];
    if (episode?.filePath) playMedia({ ...episode, type: 'tvShows' });
  }, [API, playMedia]);
}

/** Plays a show's episodes one after the other, in chance order. */
export function useShuffleShow() {
  const { API, playMedia } = useApp();
  return useCallback(async show => {
    const { items = [] } = await json(`${API}/library/tvShows/byShow/${encodeURIComponent(showName(show))}`);
    const queue = inChanceOrder(items.filter(item => item.filePath && Number(item.seasonNum || item.season) > 0)).slice(0, SHUFFLED).map(item => ({ ...item, type: 'tvShows' }));
    if (queue.length) playMedia(queue[0], queue);
  }, [API, playMedia]);
}
