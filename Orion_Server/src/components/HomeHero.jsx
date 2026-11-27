import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Volume2, VolumeX } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import './HomeHero.css';

const EMPTY = [];
const LOOKUP_TIMEOUT = 10000;
const START_TIMEOUT = 45000;
const MAX_PER_LIBRARY = 3;

function mediaUrl(api, value) {
  if (typeof value !== 'string') return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/api/')) return `${api.replace(/\/api\/?$/, '')}${value}`;
  return null;
}

function artworkFor(api, item) {
  return [...new Set([item?.backdrop, item?.thumbnail].map(value => mediaUrl(api, value)).filter(Boolean))];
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
    const result = await fetchJson(`/tv-trailers/${id}`);
    return mediaUrl(api, result?.trailers?.[0]?.url);
  }
  const cached = await fetchJson(`/trailers/${id}`);
  const saved = mediaUrl(api, cached?.trailers?.[0]?.url);
  if (saved) return saved;
  const remote = await fetchJson(`/home-trailer/${id}`);
  return mediaUrl(api, remote?.url);
}

const videoAttempts = new WeakMap();

function startVideo(element, sound, allowMutedFallback) {
  const attempt = {};
  videoAttempts.set(element, attempt);
  element.muted = !sound;
  element.play()?.catch(() => {
    if (videoAttempts.get(element) !== attempt || !element.isConnected || element.muted) return;
    element.muted = true;
    if (allowMutedFallback) element.play()?.catch(() => {});
  });
}

function HeroMedia({ artwork, trailerUrl, playbackAllowed, soundWanted, video, onSoundChange, onAdvance }) {
  const [artIndex, setArtIndex] = useState(0);
  const [ready, setReady] = useState(false);
  const [done, setDone] = useState(false);
  const showTrailer = trailerUrl && !done;

  useEffect(() => {
    const element = video.current;
    if (!showTrailer || !element) return;
    if (playbackAllowed) startVideo(element, soundWanted, true);
    else { element.muted = true; element.pause(); }
  }, [playbackAllowed, soundWanted, showTrailer, video]);

  const finish = () => {
    if (video.current) video.current.muted = true;
    onSoundChange(false);
    setDone(true);
    onAdvance();
  };

  useEffect(() => {
    const element = video.current;
    if (!showTrailer || !element) return;
    return () => { element.muted = true; element.pause(); };
  }, [showTrailer, video]);

  useEffect(() => {
    if (!showTrailer || ready || !playbackAllowed) return;
    const timeout = setTimeout(onAdvance, START_TIMEOUT);
    return () => clearTimeout(timeout);
  }, [showTrailer, ready, playbackAllowed, onAdvance]);

  return <>
    {artwork[artIndex] && (
      <img className="orion-home-hero__media" src={artwork[artIndex]} alt=""
        onError={() => setArtIndex(index => index + 1)} />
    )}
    {showTrailer && (
      <video ref={video} className={`orion-home-hero__media orion-home-hero__video${ready ? ' is-ready' : ''}`}
        src={trailerUrl} muted playsInline aria-hidden="true"
        onVolumeChange={event => onSoundChange(!event.currentTarget.muted)}
        onPlaying={() => setReady(true)} onEnded={finish} onError={finish} />
    )}
  </>;
}

export default function HomeHero({ onSelect }) {
  const { library, API, playerOpen, setActiveSection } = useApp();
  const movies = library.movies || EMPTY;
  const shows = library.tvShows || EMPTY;
  const latestLibrary = useRef(library);
  latestLibrary.current = library;
  const previous = useRef([]);
  const video = useRef(null);
  const [preview, setPreview] = useState(null);
  const [round, setRound] = useState(0);
  const advance = useCallback(() => setRound(value => value + 1), []);
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [soundLive, setSoundLive] = useState(false);
  const [reduceMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || false);
  const entries = movies.length ? movies : shows;
  const hasTitles = entries.length > 0;
  const hasShows = shows.length > 0;
  const featured = useMemo(() => entries.find(item => item?.title && artworkFor(API, item).length)
    || entries.find(item => item?.title), [entries, API]);
  const playbackAllowed = pageVisible && !playerOpen;

  const mute = () => {
    if (video.current) video.current.muted = true;
    setSoundLive(false);
  };

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && video.current) {
        video.current.muted = true;
        video.current.pause();
        setSoundLive(false);
      }
      setPageVisible(!document.hidden);
    };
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
        setSoundLive(false);
        setPreview({ ...entry, trailerUrl, round });
        return;
      }
    };
    void load();
    return () => { stopped = true; candidateRequest?.abort(); };
  }, [API, hasTitles, hasShows, reduceMotion, round]);

  if (!featured) return null;
  const item = preview?.item || featured;
  const isShow = preview ? preview.kind === 'tv' : !movies.length;
  const trailerUrl = preview?.round === round ? preview.trailerUrl : null;
  const toggleSound = () => {
    const element = video.current;
    if (!element || !playbackAllowed) return;
    if (!element.muted) { setSoundEnabled(false); mute(); return; }
    setSoundEnabled(true);
    startVideo(element, true, false);
  };
  return (
    <section className="orion-home-hero" aria-label="Featured title">
      <HeroMedia key={`${item.id || item.title}:${trailerUrl || ''}:${round}`}
        artwork={artworkFor(API, item)} trailerUrl={trailerUrl} video={video}
        playbackAllowed={playbackAllowed} soundWanted={soundEnabled}
        onSoundChange={setSoundLive} onAdvance={advance} />
      <div className="orion-home-hero__shade" />
      <div className="orion-home-hero__copy">
        <h1>{item.title || item.showName || item.seriesTitle}</h1>
        {item.overview && <p>{item.overview}</p>}
        <div className="orion-home-hero__actions">
          <button className="btn btn-primary" onClick={() => { mute(); onSelect?.(item); }}>
            <Play size={16} fill="white" /> {isShow ? 'View Show' : 'Play'}
          </button>
          <button className="btn btn-secondary" onClick={() => { mute(); setActiveSection(isShow ? 'tvshows' : 'movies'); }}>Browse Library</button>
          {trailerUrl && (
            <button className="btn btn-secondary" onClick={toggleSound} aria-pressed={soundLive}>
              {soundLive ? <Volume2 size={16} /> : <VolumeX size={16} />} {soundLive ? 'Mute Trailer' : 'Enable Trailer Sound'}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
