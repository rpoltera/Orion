import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../contexts/AppContext';
import Banner, { BannerWords } from './Banner';
import TitleButtons from './TitleButtons';
import TrailerMute from './TrailerMute';
import usePlayTitle, { isShow, playLabel, useShuffleShow } from '../hooks/usePlayTitle';
import { useTitleMenu } from './TitleMenu';
import { bannerWords, useTitleWords } from '../utils/useTitleWords';
import { holdTrailerSound, useTrailerSound } from '../utils/trailerSound';
import { movieTrailer } from '../utils/movieTrailer';
import { clipAddress } from '../edition';
import './TrailerPreviews.css';

const HoverActions = createContext(null);
const HoverPlaying = createContext(false);
const CardPreviewActive = createContext(false);
const HOVER_DELAY = 2000;
const IDLE_DELAY = 10000;
const MOST_FAILURES = 3;          // in a row; then the pictures stay, as during a watch time that is over
const BANNER_PATIENCE = 1200;     // a banner waits this long for a trailer before it shows a title without one
const MOST_LOOKUPS = 40;          // titles asked for a trailer in one go
const PREVIEW_MARGIN = 12;
const START_TIMEOUT = 45000;      // a trailer that has not started by then counts as failed

function trailerTitle(item, type = item?.type || item?.mediaType) {
  if (!item) return null;
  if (type === 'tvShows') {
    const showName = item.showName || item.seriesTitle;
    if (!showName) return null;
    return { item, key: 'tv:' + showName, path: '/tv-trailers/' + encodeURIComponent(showName), title: showName,
      kind: 'tv', tmdbId: item.tmdbId, cover: item.thumbnail, artwork: [item.backdrop, item.thumbnail],
      description: item.description || item.overview, year: item.year, rating: item.contentRating };
  }
  if (!['movie', 'movies'].includes(type) || item.id == null || item.id === '') return null;
  return { item, key: 'movie:' + item.id, path: '/trailers/' + encodeURIComponent(item.id), title: item.title,
    kind: 'movie', movieId: item.id, tmdbId: item.tmdbId, cover: item.thumbnail, artwork: [item.backdrop, item.thumbnail],
    description: item.description || item.overview, year: item.year, rating: item.contentRating };
}

async function fetchTrailerData(url, signal) {
  const response = await fetch(url, { signal });
  if (response.status === 404) return {};
  if (!response.ok) throw new Error('Trailer lookup HTTP ' + response.status);
  return response.json();
}

const trailerStream = (title, videoId) => clipAddress(videoId, title.kind === 'tv' ? { showName: title.title } : { movieId: title.movieId });

async function findUncachedTrailer(api, title, signal) {
  if (title.kind === 'tv') {
    const override = await fetchTrailerData(api + '/tv-trailers/override/' + encodeURIComponent(title.title), signal);
    const chosen = trailerStream(title, override.trailerOverride);
    if (chosen) return chosen;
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
  return video ? trailerStream(title, video.key) : null;
}

async function loadTrailer(api, title, signal, allowUncached = false) {
  const requestSignal = typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, AbortSignal.timeout(title.kind === 'movie' ? 20000 : allowUncached ? 12000 : 5000)]) : signal;
  let source;
  if (title.kind === 'movie') source = await movieTrailer(api, title.movieId, requestSignal);
  else source = (await fetchTrailerData(api + title.path + "?cachedOnly=1&files=1", requestSignal)).trailers?.find(trailer => trailer.url)?.url;
  if (!source && allowUncached && title.kind === 'tv') source = await findUncachedTrailer(api, title, requestSignal);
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

/** The same function at every redraw, so a page that redraws does not start its video over; it calls the newest one given. */
function useSteady(action) {
  const newest = useRef(action);
  newest.current = action;
  return useCallback((...facts) => newest.current?.(...facts), []);
}

/** The address of a show's trailer outside this server, or null. */
export function findShowTrailer(api, show, signal) {
  const title = trailerTitle(show, 'tvShows');
  return title ? findUncachedTrailer(api, title, signal) : Promise.resolve(null);
}

/** The one trailer player: with sound if wanted, silent where the browser insists, and the next one when it does not start. */
export function TrailerVideo({ url, onEnded, onError: failed, onBlocked: blocked, showLoading, paused = false, muteButton = true }) {
  const onError = useSteady(failed), onBlocked = useSteady(blocked);
  const video = useRef(null);
  const sound = useTrailerSound();
  const [needsPlay, setNeedsPlay] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const isPlaylist = /\.m3u8(\?|$)/.test(url);
  const [ready, setReady] = useState(!isPlaylist);
  useEffect(() => {
    if (!isPlaylist) return undefined;
    let hls = null, gone = false;
    import('hls.js').then(({ default: Hls }) => {
      if (gone) return;
      if (!Hls.isSupported()) { onError?.(); return; }
      hls = new Hls({ maxBufferLength: 20, fragLoadingTimeOut: 30000 });
      hls.on(Hls.Events.MANIFEST_PARSED, () => setReady(true));
      hls.on(Hls.Events.ERROR, (_, { fatal }) => { if (fatal) onError?.(); });
      hls.loadSource(url);
      hls.attachMedia(video.current);
    }).catch(() => { if (!gone) onError?.(); });
    return () => { gone = true; hls?.destroy(); };
  }, [url, isPlaylist, onError]);
  const play = useCallback(() => {
    const player = video.current;
    if (!player) return;
    const start = () => player.play()?.catch(error => {
      if (error.name !== 'NotAllowedError' || player.muted) throw error;
      player.muted = true;
      holdTrailerSound(true);
      return player.play();
    });
    start()?.then(() => {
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

  useEffect(() => { holdTrailerSound(false); }, []);

  useEffect(() => {
    if (hasPlayed || needsPlay || paused) return undefined;
    const timeout = setTimeout(() => onError?.(), START_TIMEOUT);
    return () => clearTimeout(timeout);
  }, [hasPlayed, needsPlay, paused, onError]);

  useEffect(() => {
    if (paused) video.current?.pause();
    else if (ready) play();
  }, [paused, play, ready]);

  return (
    <div className="orion-trailer-video">
      <video ref={video} className={hasPlayed ? 'is-playing' : ''} src={isPlaylist ? undefined : url} muted={!sound} playsInline preload="metadata" onEnded={onEnded} onError={onError}
        onPlaying={() => setHasPlayed(true)} />
      {showLoading && !hasPlayed && !needsPlay && (
        <span className="orion-trailer-loading" role="status">Loading trailer…</span>
      )}
      {needsPlay && !paused && <button type="button" className="btn btn-primary" onClick={play}>Play trailer</button>}
      {muteButton && hasPlayed && <TrailerMute small />}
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
  const { API, activeSection, covered, currentUser, searchQuery } = useApp();
  const playTitle = usePlayTitle(), shuffleShow = useShuffleShow();
  const titleMenu = useTitleMenu();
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
    if (!title || covered || document.hidden) return;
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
  }, [API, cancel, hold, covered]);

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
  }, [activeSection, cancel, currentUser?.id, covered, searchQuery]);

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
      <HoverPlaying.Provider value={!!preview?.url && !covered}>
        <CardPreviewActive.Provider value={cardActive}>
          {children}
        </CardPreviewActive.Provider>
        {preview && !covered && createPortal(
          <aside ref={popup} className="orion-card-trailer" aria-label={preview.title + ' trailer'}
            style={{ width: preview.width }}
            {...titleMenu({ title: preview.title, playLabel: playLabel(preview.item), onPlay: () => { cancel(); playTitle(preview.item); },
              onShuffle: isShow(preview.item) ? () => { cancel(); shuffleShow(preview.item); } : null, onOpen: openPreview })}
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

/** Trailers one after another. hero: as the banner of a library page, with `head` above the title, `label` for the collection its titles are from, and onOpen(item) and onPlay(item) behind its buttons; else a small preview for an idle viewer. */
export function IdleTrailerRotation({ items, mediaType, viewKey = 'library', hero = false, head, label, onOpen, onPlay }) {
  const { API, covered } = useApp();
  const cardPlaying = useCardTrailerPlaying();
  const cardActive = useContext(CardPreviewActive);
  const suspended = covered || (!hero && cardPlaying);
  const [trailer, setTrailer] = useState(null);
  const [featured, setFeatured] = useState(null);         // stays on the banner until the next title is ready
  const words = useTitleWords(API, featured?.kind === 'tv' ? { show: featured.title } : { id: featured?.movieId });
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
    let failures = 0;
    const unavailable = new Set();

    const showAnyTitle = () => setFeatured(shown =>
      (candidates.some(candidate => candidate.key === shown?.key) ? shown : order.find(candidate => candidate.artwork[0]) || order[0]));
    const patience = hero ? setTimeout(showAnyTitle, BANNER_PATIENCE) : null;

    const next = async () => {
      if (document.hidden) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      for (let attempt = 0; attempt < Math.min(order.length, MOST_LOOKUPS); attempt++) {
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
          setFeatured(result);
          return;
        }
        unavailable.add(candidate.key);
      }
      setTrailer(null);
      showAnyTitle();
    };

    advance.current = failed => {
      if (failed && last) unavailable.add(last);
      setTrailer(null);
      failures = failed ? failures + 1 : 0;
      if (failures >= MOST_FAILURES) return;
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
      clearTimeout(patience);
      request?.abort();
      advance.current = null;
      events.forEach(event => window.removeEventListener(event, arm, true));
      document.removeEventListener('visibilitychange', arm);
    };
  }, [API, candidates, hero, mediaType, suspended, viewKey]);

  const activeTrailer = !suspended && trailer && candidates.some(candidate => candidate.key === trailer.key)
    ? trailer : null;
  if (hero) {
    const title = candidates.some(candidate => candidate.key === featured?.key) ? featured : null;
    return (
      <Banner name="Featured trailers" head={head} artwork={title?.artwork}
        media={activeTrailer && (
          <TrailerVideo key={activeTrailer.key} url={activeTrailer.url} onBlocked={onBlocked}
            paused={cardActive} muteButton={false} onEnded={() => advance.current?.(false)} onError={playbackFailed} />
        )}>
        {title && (
          <BannerWords cover={title.cover} label={label} title={title.title} rating={title.rating} {...bannerWords(words, { facts: [title.year], description: title.description })}>
            <TitleButtons isShow={title.kind === 'tv'} onOpen={() => onOpen(title.item)} onPlay={() => onPlay(title.item)} />
            {activeTrailer && <TrailerMute />}
          </BannerWords>
        )}
      </Banner>
    );
  }
  if (!activeTrailer) return null;
  return (
    <section ref={previewArea} className="orion-idle-trailer" aria-label="Trailer preview">
      <TrailerVideo key={activeTrailer.key} url={activeTrailer.url} onBlocked={onBlocked}
        onEnded={() => advance.current?.(false)} onError={playbackFailed} />
      <TrailerText trailer={activeTrailer} />
    </section>
  );
}
