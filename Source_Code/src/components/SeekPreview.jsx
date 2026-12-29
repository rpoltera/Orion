import React, { useEffect, useState } from 'react';
import { readSeekPictures } from '../utils/seekPictures';

const ASK_AFTER = 2000;         // the movie itself starts first
const WIDTH = 240;

/** Lies over the seek bar: shows the picture and the time under the mouse. Clicks go on to the bar. */
export default function SeekPreview({ mediaId, duration, API, fmtTime }) {
  const [pictures, setPictures] = useState(null);
  const [mouse, setMouse] = useState(null);

  useEffect(() => {
    if (!mediaId) return undefined;
    const request = new AbortController();
    let mine = null;
    const timer = setTimeout(() => {
      fetch(`${API}/seek-pictures/${encodeURIComponent(mediaId)}.bif`, { signal: request.signal })
        .then(answer => (answer.ok ? answer.arrayBuffer() : null))
        .then(buffer => { if (buffer && !request.signal.aborted) { mine = readSeekPictures(buffer); setPictures(mine); } })
        .catch(() => {});
    }, ASK_AFTER);
    return () => { clearTimeout(timer); request.abort(); mine?.release(); setPictures(null); };
  }, [mediaId, API]);

  const follow = event => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setMouse({ x: event.clientX - left, width });
  };
  const seconds = mouse && duration > 0 ? Math.max(0, Math.min(1, mouse.x / mouse.width)) * duration : 0;
  const picture = mouse && pictures?.at(seconds);
  return (
    <div onMouseMove={follow} onMouseLeave={() => setMouse(null)} style={{ position: 'absolute', left: 0, right: 0, top: -8, height: 21, zIndex: 3 }}>
      {mouse && duration > 0 && (
        <div style={{ position: 'absolute', bottom: 24, left: Math.max(0, Math.min(mouse.width - WIDTH, mouse.x - WIDTH / 2)), width: WIDTH, textAlign: 'center', pointerEvents: 'none' }}>
          {picture && <img src={picture} alt="" style={{ display: 'block', width: '100%', borderRadius: 6, border: '2px solid rgba(255,255,255,0.85)', boxShadow: '0 6px 24px rgba(0,0,0,0.7)' }} />}
          <span style={{ display: 'inline-block', marginTop: 6, padding: '2px 8px', borderRadius: 4, background: 'rgba(0,0,0,0.8)', color: '#fff', fontSize: 13, fontWeight: 700 }}>{fmtTime(seconds)}</span>
        </div>
      )}
    </div>
  );
}
