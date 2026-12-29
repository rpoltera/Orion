import React, { useEffect, useRef, useState } from 'react';
import { SkipForward, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import PlayerOverlay from './PlayerOverlay';
import UpNext from './UpNext';
import PartyFaces from './PartyFaces';
import useParty from '../hooks/useParty';
import party from '../utils/party';

const ANSWER_WITHIN = 5000;     // the movie does not wait longer than this for its trailers
const START_WITHIN = 10000;
const KINDS = ['movies', 'tvShows'];

/** The player, with what Settings > Extras & Pre-Roll puts in front of a movie or episode, in it, or behind it. */
export default function MoviePlayer() {
  const { nowPlaying, closePlayer, playNext, queueNext, mediaQueue, queueIndex, API } = useApp();
  // breaks: still to come. now: the one on screen, with the clips left in it.
  const [show, setShow] = useState({ title: null, breaks: [], now: null, opening: null });
  const [over, setOver] = useState(null);               // the title that has come to its end
  const [byItself, setByItself] = useState(false);
  const following = mediaQueue[queueIndex + 1] || null;
  const stage = useRef(null);
  const room = useParty();                              // together, everybody sees the trailers of whoever started the party
  const isGuest = Boolean(room) && !room.isHost, isHost = Boolean(room?.isHost);
  const together = useRef(null);                        // the title somebody else put on: it goes on as it is when the party ends
  if (isGuest) together.current = nowPlaying;
  const hasClips = together.current !== nowPlaying && KINDS.includes(nowPlaying?.type) && Boolean(nowPlaying.id) && !nowPlaying.isExtra;
  const asking = hasClips && show.title !== nowPlaying;
  const { breaks, now } = hasClips && !asking ? show : { breaks: [], now: null };

  // An episode played by itself: the one after it goes behind it.
  useEffect(() => {
    if (nowPlaying?.type !== 'tvShows' || !nowPlaying.id || nowPlaying.isExtra) return undefined;
    let current = true;
    fetch(`${API}/next-episode/${encodeURIComponent(nowPlaying.id)}`).then(answer => (answer.ok ? answer.json() : {})).catch(() => ({}))
      .then(({ item, autoplay }) => {
        if (!current) return;
        setByItself(autoplay === true);
        if (item) queueNext(item);
      });
    return () => { current = false; };
  }, [nowPlaying, queueNext, API]);

  const start = due => setShow(state => ({ ...state, now: due, breaks: state.breaks.filter(other => other !== due) }));

  useEffect(() => {
    if (!hasClips) return undefined;
    const request = new AbortController();
    let current = true;
    const timer = setTimeout(() => request.abort(), ANSWER_WITHIN);
    fetch(`${API}/cinema/${encodeURIComponent(nowPlaying.id)}`, { signal: request.signal })
      .then(answer => (answer.ok ? answer.json() : {}))
      .catch(() => ({}))
      .then(({ breaks: all = [] }) => {
        if (!current) return;
        const opening = all.find(({ at }) => at === 0) || null;
        setShow({ title: nowPlaying, now: opening, opening, breaks: all.filter(({ at }) => at !== 0) });
      });
    return () => { current = false; clearTimeout(timer); request.abort(); };
  }, [nowPlaying, hasClips, API]);

  // In the middle or at the end: watch the movie's own clock. Jumping past a break skips it.
  useEffect(() => {
    const element = stage.current;
    if (!element || now) return undefined;
    let last = 0;
    const onTime = ({ target }) => {
      const due = breaks.find(({ at }) => last < at && target.currentTime >= at && target.currentTime - last < 5);
      last = target.currentTime;
      if (due) { target.pause(); start(due); }
    };
    const onEnd = () => {
      const behind = breaks.find(({ at }) => at === 'end');
      if (behind) start(behind);
      else if (nowPlaying?.type === 'tvShows') setOver(nowPlaying);
    };
    element.addEventListener('timeupdate', onTime, true);
    element.addEventListener('ended', onEnd, true);
    return () => { element.removeEventListener('timeupdate', onTime, true); element.removeEventListener('ended', onEnd, true); };
  }, [breaks, now, nowPlaying]);

  const clip = now?.clips[0] || null;

  // The host's trailers are everybody's; the title waits meanwhile.
  useEffect(() => {
    if (!isHost || (!clip && !party.now?.clip)) return;
    void party.tell(clip ? { clip: { id: clip.id, title: clip.title }, ...(now.at === 0 ? { mediaId: nowPlaying.id, position: 0, playing: false } : {}) } : { clip: null });
  }, [clip, isHost]);
  const startOver = isHost && hasClips && !asking && show.opening ? () => setShow(state => ({ ...state, now: state.opening })) : null;
  const shared = isGuest && !room.cameraOnly ? room.clip : null;
  const nextClip = () => {
    const left = now.clips.slice(1);
    setShow(state => ({ ...state, now: left.length ? { ...state.now, clips: left } : null }));
    if (left.length || now.at === 0) return;
    if (now.at === 'end') { if (following && nowPlaying.type === 'tvShows') setOver(nowPlaying); else closePlayer(); }
    else stage.current?.querySelector('.player-overlay video')?.play().catch(() => {});
  };
  // Fullscreen belongs to this element, so it carries over between the trailers and the movie.
  return (
    <div ref={stage} className="player-stage">
      {!asking && !(clip && now.at === 0) && <PlayerOverlay onTrailersFirst={startOver} />}
      {asking && <div style={SCREEN} />}
      {clip && <Clip key={clip.id} clip={clip} src={API.replace(/\/api$/, '') + clip.url} stage={stage} onDone={nextClip} onClose={closePlayer} />}
      {shared && <Clip key={shared.id} clip={shared} src={API.replace(/\/api$/, '') + shared.url} stage={stage} from={shared.position} onClose={closePlayer} />}
      {room && !room.cameraOnly && <PartyFaces />}
      {over && over === nowPlaying && following && !clip && (
        <UpNext key={following.id} item={following} byItself={byItself} server={API.replace(/\/api$/, '')} onPlay={playNext} onClose={closePlayer} />
      )}
    </div>
  );
}

const SCREEN = { position: 'fixed', inset: 0, zIndex: 10000, background: '#000' };
const BUTTON = {
  position: 'absolute', display: 'flex', alignItems: 'center', gap: 8, padding: '10px 18px', cursor: 'pointer', fontSize: 15,
  fontWeight: 600, color: '#fff', background: 'rgba(0,0,0,0.6)', border: '1px solid rgba(255,255,255,0.35)', borderRadius: 8,
};

const NOBODY = () => {};

/** One trailer. Without onDone somebody else decides when it is over; from: where they are in it. */
function Clip({ clip, src, stage, onDone = null, onClose, from = 0 }) {
  const video = useRef(null);
  const actions = useRef({});
  actions.current = { onDone: onDone || NOBODY, onClose };

  useEffect(() => {
    const slow = setTimeout(() => { if (!video.current?.currentTime) actions.current.onDone(); }, START_WITHIN);
    const keys = {
      Escape: () => actions.current.onClose(),
      Enter: () => actions.current.onDone(),
      ArrowRight: () => actions.current.onDone(),
      ' ': () => (!onDone ? undefined : video.current?.paused ? video.current.play() : video.current?.pause()),
    };
    // Heard before the movie's player underneath, which must not act on them too.
    const onKey = event => {
      event.stopPropagation();
      if (!keys[event.key]) return;
      event.preventDefault();
      keys[event.key]();
    };
    window.addEventListener('keydown', onKey, true);
    return () => { clearTimeout(slow); window.removeEventListener('keydown', onKey, true); };
  }, []);

  const fullscreen = () => {
    if (window.electron?.setFullscreen) window.electron.setFullscreen(true);
    else if (!document.fullscreenElement) stage.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <div style={SCREEN}>
      <video ref={video} src={src} autoPlay playsInline onLoadedMetadata={({ target }) => { if (from > 2 && from < target.duration) target.currentTime = from; }} onPlaying={fullscreen} onEnded={onDone || NOBODY} onError={onDone || NOBODY}
        style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      <button aria-label="Close" onClick={onClose} style={{ ...BUTTON, top: 24, right: 24, padding: 10 }}><X size={20} /></button>
      {onDone && <button onClick={onDone} title={clip.title} style={{ ...BUTTON, bottom: 40, right: 40 }}>Skip <SkipForward size={18} /></button>}
    </div>
  );
}
