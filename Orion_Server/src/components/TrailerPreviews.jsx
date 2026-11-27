import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../contexts/AppContext';
import './TrailerPreviews.css';

const HoverActions = createContext(null);
const HoverPlaying = createContext(false);
const CardPreviewActive = createContext(false);
const HOVER_DELAY = 2000;
const IDLE_DELAY = 10000;
const PREVIEW_MARGIN = 12;

function trailerTitle(item, type = item?.type || item?.mediaType) {
  if (!item) return null;
  if (type === 'tvShows') {
    const showName = item.showName || item.seriesTitle;
    if (!showName) return null;
    return { key: 'tv:' + showName, path: '/tv-trailers/' + encodeURIComponent(showName), title: showName,
      kind: 'tv', tmdbId: item.tmdbId,
      description: item.description || item.overview, year: item.year, rating: item.contentRating };
  }
  if (!['movie', 'movies'].includes(type) || item.id == null || item.id === '') return null;
  return { key: 'movie:' + item.id, path: '/trailers/' + encodeURIComponent(item.id), title: item.title,
    kind: 'movie', movieId: item.id, tmdbId: item.tmdbId,
    description: item.description || item.overview, year: item.year, rating: item.contentRating };
}

async function fetchTrailerData(url, signal) {
  const response = await fetch(url, { signal });
  if (response.status === 404) return {};
  if (!response.ok) throw new Error('Trailer lookup HTTP ' + response.status);
  return response.json();
}

function trailerStream(api, title, videoId) {
  const query = new URLSearchParams({ url: 'https://www.youtube.com/watch?v=' + videoId });
  if (title.kind === 'tv') query.set('showName', title.title);
  else query.set('movieId', title.movieId);
  return api + '/ytdlp/stream?' + query;
}

async function findUncachedTrailer(api, title, signal) {
  if (title.kind === 'tv') {
    const override = await fetchTrailerData(api + '/tv-trailers/override/' + encodeURIComponent(title.title), signal);
    if (/^[\w-]{11}$/.test(override.trailerOverride)) return trailerStream(api, title, override.trailerOverride);
  }

  let tmdbId = title.tmdbId;
  if (!tmdbId && title.title) {
    const query = new URLSearchParams({ q: title.title, type: title.kind });
    const search = await fetchTrailerData(api + '/tmdb/search?' + query, signal);
    const matching = (search.results || []).filter(item =>
      [item.title, item.name, item.original_title, item.original_name].some(name =>
        name?.trim().toLowerCase() === title.title.trim().toLowerCase()
      )
    );
    const match = matching.find(item =>
      (item.release_date || item.first_air_date || '').slice(0, 4) === String(title.year)
    ) || matching[0];
    tmdbId = match?.id;
  }
  if (!tmdbId) return null;

  const route = title.kind === 'tv' ? '/tmdb/tv-videos/' : '/tmdb/videos/';
  const data = await fetchTrailerData(api + route + encodeURIComponent(tmdbId), signal);
  const videos = (data.videos || []).filter(video =>
    (!video.site || video.site === 'YouTube') && /^[\w-]{11}$/.test(video.key)
  );
  const video = videos.find(item => item.type === 'Trailer') || videos.find(item => item.type === 'Teaser');
  return video ? trailerStream(api, title, video.key) : null;
}

async function loadTrailer(api, title, signal, allowUncached = false) {
  const requestSignal = typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, AbortSignal.timeout(allowUncached ? 12000 : 5000)]) : signal;
  const data = await fetchTrailerData(api + title.path + '?cachedOnly=1', requestSignal);
  let source = data.trailers?.find(trailer => trailer.url)?.url;
  if (!source && allowUncached) source = await findUncachedTrailer(api, title, requestSignal);
  if (!source) return null;

  const url = trailerMediaUrl(api, source);
  return url ? { ...title, url } : null;
}

export function trailerMediaUrl(api, source) {
  const server = new URL(api, window.location.href);
  const url = new URL(source, server);
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  const token = window.orionGetToken?.();
  if (token && url.origin === server.origin && url.pathname.startsWith('/api/') && !url.searchParams.has('token')) {
    url.searchParams.set('token', token);
  }
  return url.href;
}

export function loadSavedShowTrailer(api, show, signal) {
  const title = trailerTitle(show, 'tvShows');
  return title ? loadTrailer(api, title, signal) : Promise.resolve(null);
}

function TrailerVideo({ url, onEnded, onError, onBlocked, showLoading, paused = false }) {
  const video = useRef(null);
  const [needsPlay, setNeedsPlay] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const play = useCallback(() => {
    const player = video.current;
    if (!player) return;
    player.play()?.then(() => {
      if (video.current !== player) return;
      setNeedsPlay(false);
      onBlocked?.(false);
    }).catch(error => {
      if (video.current !== player || error.name === 'AbortError') return;
      if (error.name !== 'NotAllowedError') {
        onError?.();
        return;
      }
      setNeedsPlay(true);
      onBlocked?.(true);
    });
  }, [onBlocked, onError]);

  useEffect(() => {
    if (paused) video.current?.pause();
    else play();
  }, [paused, play]);

  return (
    <div className="orion-trailer-video">
      <video ref={video} src={url} playsInline preload="metadata" onEnded={onEnded} onError={onError}
        onPlaying={() => setHasPlayed(true)} />
      {showLoading && !hasPlayed && !needsPlay && (
        <span className="orion-trailer-loading" role="status">Loading trailer…</span>
      )}
      {needsPlay && !paused && <button type="button" className="btn btn-primary" onClick={play}>Play trailer</button>}
    </div>
  );
}

function TrailerText({ trailer, onOpen }) {
  return (
    <div className="orion-trailer-copy">
      {onOpen ? (
        <button type="button" className="orion-trailer-title" onClick={onOpen}
          aria-label={'Open ' + trailer.title}>{trailer.title}</button>
      ) : <strong>{trailer.title}</strong>}
      {(trailer.year || trailer.rating) && (
        <span>{[trailer.year, trailer.rating].filter(Boolean).join(' · ')}</span>
      )}
      {trailer.description && <p>{trailer.description}</p>}
    </div>
  );
}

export function TrailerPreviewProvider({ children }) {
  const { API, activeSection, playerOpen, currentUser, searchQuery } = useApp();
  const [preview, setPreview] = useState(null);
  const [cardActive, setCardActive] = useState(false);
  const request = useRef(null);
  const closeTimer = useRef(null);
  const popup = useRef(null);

  const hold = useCallback(() => clearTimeout(closeTimer.current), []);
  const cancel = useCallback(() => {
    hold();
    if (request.current) {
      clearTimeout(request.current.timer);
      request.current.controller.abort();
      request.current = null;
    }
    setPreview(null);
    setCardActive(false);
  }, [hold]);

  const leave = useCallback(anchor => {
    if (anchor && request.current?.anchor !== anchor) return;
    if (!request.current?.shown) {
      cancel();
      return;
    }
    hold();
    closeTimer.current = setTimeout(cancel, 180);
  }, [cancel, hold]);

  const openPreview = useCallback(() => request.current?.anchor.click(), []);

  const enter = useCallback((title, anchor) => {
    if (!title || playerOpen || document.hidden) return;
    hold();
    if (request.current?.anchor === anchor && request.current.key === title.key) return;
    cancel();
    const pending = { key: title.key, anchor, controller: new AbortController() };
    request.current = pending;
    setCardActive(true);
    pending.timer = setTimeout(async () => {
      let trailer;
      let message;
      try {
        trailer = await loadTrailer(API, title, pending.controller.signal, true);
        if (!trailer) message = 'No trailer available';
      } catch {
        message = 'Could not load trailer';
      }
      if (request.current !== pending || !anchor.isConnected) return;
      const rect = anchor.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) {
        cancel();
        return;
      }
      const width = Math.min(Math.max(280, rect.width * 1.18), 380, window.innerWidth - 2 * PREVIEW_MARGIN);
      pending.shown = true;
      setPreview({ ...title, ...trailer, message, width,
        centerX: rect.left + rect.width / 2, centerY: rect.top + rect.height / 2 });
    }, HOVER_DELAY);
  }, [API, cancel, hold, playerOpen]);

  useLayoutEffect(() => {
    const panel = popup.current;
    if (!preview || !panel) return;
    const clamp = (offset, limit) => Math.max(PREVIEW_MARGIN, Math.min(offset, limit - PREVIEW_MARGIN));
    panel.style.left = clamp(preview.centerX - preview.width / 2, window.innerWidth - preview.width) + 'px';
    panel.style.top = clamp(preview.centerY - panel.offsetHeight / 2, window.innerHeight - panel.offsetHeight) + 'px';
  }, [preview]);

  const playbackFailed = useCallback(() => {
    setPreview(current => current?.url ? { ...current, url: null, message: 'Trailer could not play' } : current);
  }, []);

  useEffect(() => {
    cancel();
  }, [activeSection, cancel, currentUser?.id, playerOpen, searchQuery]);

  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') cancel(); };
    const onScroll = event => {
      if (!(event.target instanceof Node && popup.current?.contains(event.target))) cancel();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', cancel);
      cancel();
    };
  }, [cancel]);

  const actions = useMemo(() => ({ enter, leave, cancel }), [enter, leave, cancel]);
  return (
    <HoverActions.Provider value={actions}>
      <HoverPlaying.Provider value={!!preview?.url && !playerOpen}>
        <CardPreviewActive.Provider value={cardActive}>
          {children}
        </CardPreviewActive.Provider>
        {preview && !playerOpen && createPortal(
          <aside ref={popup} className="orion-card-trailer" aria-label={preview.title + ' trailer'}
            style={{ width: preview.width }}
            onPointerEnter={hold} onPointerLeave={() => leave()} onFocus={hold} onBlur={e => {
              if (!e.currentTarget.contains(e.relatedTarget)) leave();
            }} onClick={e => {
              if (!e.target.closest('button')) openPreview();
            }}>
            {preview.url && <TrailerVideo key={preview.url} url={preview.url} onError={playbackFailed} showLoading />}
            <TrailerText trailer={preview} onOpen={openPreview} />
            {preview.message && <div className="orion-trailer-copy" role="status">{preview.message}</div>}
          </aside>,
          document.body
        )}
      </HoverPlaying.Provider>
    </HoverActions.Provider>
  );
}

export function useCardTrailer(item, open) {
  const actions = useContext(HoverActions);
  const anchor = useRef(null);
  const title = trailerTitle(item);

  const release = useCallback(node => {
    if (!node && anchor.current) actions?.leave(anchor.current);
    anchor.current = node;
  }, [actions]);

  if (!title || !actions) return { onClick: open };
  return {
    ref: release,
    tabIndex: 0,
    role: 'button',
    onPointerEnter: event => {
      if (event.pointerType === 'mouse') actions.enter(title, event.currentTarget);
    },
    onPointerLeave: event => actions.leave(event.currentTarget),
    onFocus: event => actions.enter(title, event.currentTarget),
    onBlur: event => {
      if (!event.currentTarget.contains(event.relatedTarget)) actions.leave(event.currentTarget);
    },
    onClick: event => { actions.cancel(); open(event); },
    onKeyDown: event => {
      if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        actions.cancel();
        open(event);
      }
    },
  };
}

export function useCardTrailerPlaying() {
  return useContext(HoverPlaying);
}

export function IdleTrailerRotation({ items, mediaType, viewKey = 'library', hero = false, heroArtwork }) {
  const { API, playerOpen } = useApp();
  const cardPlaying = useCardTrailerPlaying();
  const cardActive = useContext(CardPreviewActive);
  const suspended = playerOpen || (!hero && cardPlaying);
  const [trailer, setTrailer] = useState(null);
  const advance = useRef(null);
  const previewArea = useRef(null);
  const blocked = useRef(false);
  const onBlocked = useCallback(value => { blocked.current = value; }, []);
  const playbackFailed = useCallback(() => advance.current?.(true), []);
  const candidates = useMemo(() => {
    const unique = new Map();
    for (const item of items) {
      const title = trailerTitle(item, mediaType);
      if (title && !unique.has(title.key)) unique.set(title.key, title);
    }
    return [...unique.values()];
  }, [items, mediaType]);

  useEffect(() => {
    setTrailer(null);
    if (!candidates.length || suspended) return;
    const order = [...candidates];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const openerKey = 'orion:trailer-opener:' + mediaType + ':' + viewKey;
    let previousOpener;
    try { previousOpener = window.sessionStorage.getItem(openerKey); } catch {}
    const previousIndex = order.findIndex(candidate => candidate.key === previousOpener);
    if (previousIndex !== -1) order.push(order.splice(previousIndex, 1)[0]);

    let timer;
    let request;
    let index = 0;
    let last = '';
    let opened = false;
    const unavailable = new Set();

    const next = async () => {
      if (document.hidden) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      for (let attempt = 0; attempt < order.length; attempt++) {
        const candidate = order[index];
        index = (index + 1) % order.length;
        if (candidate.key === last || unavailable.has(candidate.key)) continue;
        let result;
        try { result = await loadTrailer(API, candidate, controller.signal); } catch {}
        if (controller.signal.aborted) return;
        if (result) {
          if (!opened) {
            opened = true;
            try { window.sessionStorage.setItem(openerKey, candidate.key); } catch {}
          }
          last = candidate.key;
          blocked.current = false;
          setTrailer(result);
          return;
        }
        unavailable.add(candidate.key);
      }
      setTrailer(null);
    };

    advance.current = failed => {
      if (failed && last) unavailable.add(last);
      setTrailer(null);
      next();
    };
    const arm = event => {
      if (event?.type === 'pointermove' && blocked.current) return;
      if (event?.type === 'keydown' && event.key === 'Tab' && blocked.current) return;
      if (event?.target instanceof Node && previewArea.current?.contains(event.target)) return;
      clearTimeout(timer);
      request?.abort();
      blocked.current = false;
      setTrailer(null);
      if (!document.hidden) timer = setTimeout(next, hero ? 0 : IDLE_DELAY);
    };
    const events = hero ? [] : ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'blur'];
    events.forEach(event => window.addEventListener(event, arm, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', arm);
    arm();
    return () => {
      clearTimeout(timer);
      request?.abort();
      advance.current = null;
      events.forEach(event => window.removeEventListener(event, arm, true));
      document.removeEventListener('visibilitychange', arm);
    };
  }, [API, candidates, hero, mediaType, suspended, viewKey]);

  const activeTrailer = !suspended && trailer && candidates.some(candidate => candidate.key === trailer.key)
    ? trailer : null;
  if (!hero && !activeTrailer) return null;
  return (
    <section ref={previewArea} className={hero ? 'orion-idle-trailer orion-idle-trailer--hero' : 'orion-idle-trailer'}
      aria-label={hero ? 'Featured trailers' : 'Trailer preview'}>
      {activeTrailer ? (
        <>
          <TrailerVideo key={activeTrailer.key} url={activeTrailer.url} onBlocked={onBlocked}
            paused={hero && cardActive} onEnded={() => advance.current?.(false)} onError={playbackFailed} />
          <TrailerText trailer={activeTrailer} />
        </>
      ) : (
        <div className="orion-trailer-hero-art">
          {heroArtwork && <img src={heroArtwork} alt="" />}
          <strong>Featured trailers</strong>
        </div>
      )}
    </section>
  );
}
