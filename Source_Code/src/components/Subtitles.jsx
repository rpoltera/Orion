import React from 'react';

/** The words at the bottom of the picture, above the controls while those are up. */
export function SubtitleLines({ lines, raised }) {
  if (!lines.length) return null;
  return (
    <div aria-live="off" style={{ position: 'absolute', left: '8%', right: '8%', bottom: raised ? 130 : '6%', zIndex: 5, textAlign: 'center', pointerEvents: 'none', transition: 'bottom 0.2s' }}>
      <span style={{ display: 'inline-block', padding: '4px 12px', borderRadius: 6, background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 'clamp(16px, 2.4vw, 38px)', lineHeight: 1.3, fontWeight: 500, textShadow: '0 1px 3px #000' }}>
        {lines.map((line, index) => <React.Fragment key={index}>{index > 0 && <br />}{line}</React.Fragment>)}
      </span>
    </div>
  );
}

const row = on => ({ display: 'block', width: '100%', padding: '8px 10px', border: 0, borderRadius: 'var(--radius)', cursor: 'pointer', textAlign: 'left', fontSize: 13, marginBottom: 2, background: on ? 'var(--tag-bg)' : 'transparent', color: on ? 'var(--tag-color)' : 'var(--text-secondary)' });

/** Which subtitles to show, for the player's settings. */
export function SubtitleMenu({ tracks, track, pick, coming }) {
  return (
    <>
      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', margin: '12px 0 8px', letterSpacing: 1 }}>SUBTITLES</div>
      {[{ index: -1, label: tracks.length ? 'Off' : 'None for this title' }, ...tracks].map(({ index, label }) => <button key={index} type="button" aria-pressed={track === index} onClick={() => pick(index)} style={row(track === index)}>{label}{track === index && ' ✓'}</button>)}
      {coming && <div role="status" style={{ padding: '6px 10px', fontSize: 12, color: 'var(--text-muted)' }}>Orion is getting some…</div>}
    </>
  );
}
