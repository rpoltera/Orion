import { useCallback, useEffect, useRef, useState } from 'react';
import { findShowTrailer, loadSavedShowTrailer } from '../components/TrailerPreviews';
import { reachable } from '../utils/movieTrailer';
import { episodesOf, showScenes } from '../utils/showScenes';

const WAIT = 10000;                // the page is quiet this long first
const MOST_FAILURES = 3;           // scenes in a row that would not play; then the picture stays
const NOTHING = { url: null, isScenes: false };

/** The show's own trailer: the one beside its episodes, else one from outside. */
async function showTrailer(api, show, signal) {
  const saved = await loadSavedShowTrailer(api, show, signal).catch(() => null);
  return saved?.url || reachable(api, () => findShowTrailer(api, show, signal), signal);
}

/**
 * What plays over the picture of a show's page: its trailer, then scenes from random episodes for as long as the page is open.
 * Returns { url, ended, failed, choose }; choose plays a trailer at once.
 */
export default function useShowTrailer(api, show) {
  const { showName } = show;
  const [playing, setPlaying] = useState(NOTHING);
  const visit = useRef(null);

  const begin = useCallback(() => {
    visit.current?.abort();
    visit.current = new AbortController();
    return visit.current.signal;
  }, []);

  const episodes = useRef(null), failures = useRef(0);
  const playScenes = useCallback(async signal => {
    episodes.current ||= episodesOf(api, showName);
    const url = await showScenes(api, await episodes.current, signal).catch(() => null);
    if (!signal.aborted) setPlaying(url ? { url, isScenes: true } : NOTHING);
  }, [api, showName]);

  useEffect(() => {
    const signal = begin(), trailer = showTrailer(api, show, signal).catch(() => null);
    const timer = setTimeout(async () => {
      const url = await trailer;
      if (signal.aborted) return;
      if (url) setPlaying({ url, isScenes: false });
      else playScenes(signal);
    }, WAIT);
    return () => { clearTimeout(timer); visit.current.abort(); };
  }, [showName]);

  const ended = useCallback(() => { failures.current = 0; playScenes(visit.current.signal); }, [playScenes]);
  const failed = useCallback(() => {
    if (playing.isScenes) failures.current += 1;
    if (failures.current < MOST_FAILURES) playScenes(visit.current.signal);
    else setPlaying(NOTHING);
  }, [playing.isScenes, playScenes]);
  const choose = useCallback(url => { begin(); setPlaying({ url, isScenes: false }); }, [begin]);

  return { url: playing.url, ended, failed, choose };
}
