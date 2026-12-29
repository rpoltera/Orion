import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import Banner, { BannerWords } from './Banner';
import { pictureUrl } from '../utils/pictureUrl';
import { movieTrailer } from '../utils/movieTrailer';
import TitleButtons from './TitleButtons';
import TrailerMute from './TrailerMute';
import { bannerWords, useTitleWords } from '../utils/useTitleWords';
import { TrailerVideo } from './TrailerPreviews';

const EMPTY = [];
const LOOKUP_TIMEOUT = 20000;
const MAX_PER_LIBRARY = 3;

function mediaUrl(api, value) {
  if (typeof value !== 'string') return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/api/')) return `${api.replace(/\/api\/?$/, '')}${value}`;
  return null;
}

function artworkFor(item) {
  return [...new Set([item?.backdrop, item?.thumbnail].map(pictureUrl).filter(Boolean))];
}

function sample(items, limit) {
  const pool = [...items];
  for (let i = 0; i < Math.min(limit, pool.length); i += 1) {
    const pick = i + Math.floor(Math.random() * (pool.length - i));
    [pool[i], pool[pick]] = [pool[pick], pool[i]];
  }
  return pool.slice(0, limit);
}

function trailerCandidates(library, previous) {
  const movies = (library.movies || EMPTY).filter(item => item?.id && item.title)
    .map(item => ({ kind: 'movie', key: String(item.id), item }));
  const shows = (library.tvShows || EMPTY).filter(item => item?.showName || item?.seriesTitle || item?.title)
    .map(item => ({ kind: 'tv', key: item.showName || item.seriesTitle || item.title, item }));
  const fresh = items => {
    const remaining = items.filter(item => !previous.some(old => old.kind === item.kind && old.key === item.key));
    return remaining.length ? remaining : items;
  };
  const movie = sample(fresh(movies), MAX_PER_LIBRARY);
  const tv = fresh(shows);
  const saved = sample(tv.filter(entry => entry.item.trailerOverride), 1);
  const selectedTv = [...saved, ...sample(tv.filter(entry => !saved.includes(entry)), MAX_PER_LIBRARY - saved.length)];
  const tvFirst = previous.length ? previous[0].kind === 'movie' : Math.random() < 0.5;
  const [first, second] = tvFirst ? [selectedTv, movie] : [movie, selectedTv];
  return Array.from({ length: MAX_PER_LIBRARY }, (_, i) => [first[i], second[i]]).flat().filter(Boolean);
}

async function lookupTrailer(api, entry, signal) {
  async function fetchJson(endpoint) {
    if (signal.aborted) return null;
    try {
      const response = await fetch(`${api}${endpoint}`, { signal });
      return response.ok ? await response.json() : null;
    } catch { return null; }
  }

  const id = encodeURIComponent(entry.key);
  if (entry.kind === 'tv') {
    const result = await fetchJson(`/tv-trailers/${id}?cachedOnly=1`);
    return mediaUrl(api, result?.trailers?.[0]?.url);
  }
  return mediaUrl(api, await movieTrailer(api, entry.key, signal).catch(() => null));
}

const MOST_FAILURES = 3;                         // in a row; then the picture stays

export default function HomeHero({ onSelect }) {
  const { library, API, covered, setActiveSection } = useApp();
  const movies = library.movies || EMPTY;
  const shows = library.tvShows || EMPTY;
  const latestLibrary = useRef(library);
  latestLibrary.current = library;
  const previous = useRef([]);
  const [preview, setPreview] = useState(null);
  const [round, setRound] = useState(0);
  const failures = useRef(0);
  const advance = useCallback(failed => {
    failures.current = failed ? failures.current + 1 : 0;
    if (failures.current < MOST_FAILURES) setRound(value => value + 1);
  }, []);
  const onEnded = useCallback(() => advance(false), [advance]);
  const onFailed = useCallback(() => advance(true), [advance]);
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const [reduceMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || false);
  const entries = movies.length ? movies : shows;
  const hasTitles = entries.length > 0;
  const hasShows = shows.length > 0;
  const featured = useMemo(() => entries.find(item => item?.title && artworkFor(item).length)
    || entries.find(item => item?.title), [entries, API]);
  const playbackAllowed = pageVisible && !covered;

  useEffect(() => {
    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (!hasTitles || reduceMotion) return;
    let stopped = false;
    let candidateRequest;
    const load = async () => {
      for (const entry of trailerCandidates(latestLibrary.current, previous.current)) {
        if (stopped) return;
        candidateRequest = new AbortController();
        const timeout = setTimeout(() => candidateRequest.abort(), LOOKUP_TIMEOUT);
        const trailerUrl = await lookupTrailer(API, entry, candidateRequest.signal);
        clearTimeout(timeout);
        if (stopped) return;
        if (!trailerUrl) continue;
        previous.current = [entry, ...previous.current].slice(0, 6);
        setPreview({ ...entry, trailerUrl, round });
        return;
      }
    };
    void load();
    return () => { stopped = true; candidateRequest?.abort(); };
  }, [API, hasTitles, hasShows, reduceMotion, round]);

  const item = preview?.item || featured;
  const isShow = preview ? preview.kind === 'tv' : !movies.length;
  const words = useTitleWords(API, isShow ? { show: item?.showName || item?.seriesTitle } : { id: item?.id });
  if (!item) return null;
  const trailerUrl = preview?.round === round ? preview.trailerUrl : null;
  return (
    <Banner name="Featured title" artwork={artworkFor(item)}
      media={trailerUrl && (
        <TrailerVideo key={`${item.id || item.title}:${trailerUrl}:${round}`} url={trailerUrl} muteButton={false}
          paused={!playbackAllowed} onEnded={onEnded} onError={onFailed} />
      )}>
      <BannerWords cover={item.thumbnail} label={isShow ? 'FEATURED SERIES' : 'FEATURED MOVIE'}
        title={item.title || item.showName || item.seriesTitle}
        rating={item.contentRating} {...bannerWords(words, { facts: [item.year, isShow ? 'Series' : 'Movie'], description: item.overview })}>
        <TitleButtons isShow={isShow} onOpen={() => onSelect?.(item)} onPlay={() => onSelect?.(item, 'play')} />
        <button className="btn btn-secondary" onClick={() => setActiveSection(isShow ? 'tvshows' : 'movies')}>Browse Library</button>
        {trailerUrl && <TrailerMute />}
      </BannerWords>
    </Banner>
  );
}
