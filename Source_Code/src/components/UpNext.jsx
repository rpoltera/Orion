import React, { useEffect, useRef, useState } from 'react';
import { Play, X } from 'lucide-react';

const WAIT = 10;                // seconds before the next one starts

/** Shown when an episode is over. By itself it counts down and plays the next one; otherwise it only offers it. */
export default function UpNext({ item, byItself, server, onPlay, onClose }) {
  const [left, setLeft] = useState(WAIT);
  const actions = useRef({});
  actions.current = { onPlay, onClose };

  useEffect(() => {
    if (!byItself) return undefined;
    const timer = setInterval(() => setLeft(seconds => seconds - 1), 1000);
    return () => clearInterval(timer);
  }, [byItself]);
  useEffect(() => { if (left <= 0) actions.current.onPlay(); }, [left]);
  useEffect(() => {
    const onKey = event => {
      const act = { Enter: 'onPlay', ' ': 'onPlay', Escape: 'onClose' }[event.key];
      event.stopPropagation();
      if (act) { event.preventDefault(); actions.current[act](); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const season = item.seasonNum || item.season, number = item.episodeNum || item.episode;
  const art = item.backdrop || item.thumbnail || '';
  const button = { display: 'flex', alignItems: 'center', gap: 8, padding: '12px 26px', borderRadius: 6, cursor: 'pointer', fontSize: 15, fontWeight: 700 };
  return (
    <div role="dialog" aria-label="Up next" style={{ position: 'fixed', inset: 0, zIndex: 10000, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {art && <img src={art.startsWith('/api') ? server + art : art} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.35 }} />}
      <div style={{ position: 'relative', textAlign: 'center', color: '#fff', padding: 24, maxWidth: 760 }}>
        <div style={{ fontSize: 16, color: 'rgba(255,255,255,0.75)' }}>{byItself ? `Next episode in ${Math.max(0, left)}` : 'Next episode'}</div>
        <div style={{ fontSize: 34, fontWeight: 800, margin: '10px 0 6px' }}>{item.episodeTitle || item.title}</div>
        <div style={{ fontSize: 16, color: 'rgba(255,255,255,0.75)' }}>
          {[item.seriesTitle || item.showName, season && `Season ${season}`, number && `Episode ${number}`].filter(Boolean).join(' · ')}
        </div>
        <div style={{ display: 'flex', gap: 14, justifyContent: 'center', marginTop: 28 }}>
          <button autoFocus onClick={onPlay} style={{ ...button, background: '#fff', color: '#000', border: 'none' }}><Play size={18} fill="black" /> Play now</button>
          <button onClick={onClose} style={{ ...button, background: 'rgba(255,255,255,0.15)', color: '#fff', border: '1px solid rgba(255,255,255,0.35)' }}><X size={18} /> Close</button>
        </div>
      </div>
    </div>
  );
}
