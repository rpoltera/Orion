import React, { useState } from 'react';
import { DirectPlayChoice } from './QualityMenu';
import { SIZES, kept } from '../utils/pictureQuality';

const TITLE = { fontSize: 14, fontWeight: 600 };
const HELP = { fontSize: 12, color: 'var(--text-muted)', margin: '3px 0 10px' };

/** Settings > Direct Play & Quality: what the player's own Quality tab starts with. */
export default function PlaybackSettings() {
  const [way, setWay] = useState(() => kept.read('way'));
  const [quality, setQuality] = useState(() => kept.read('quality'));
  const keep = (name, show) => value => { kept.write(name, value); show(value); };
  return (
    <div style={{ maxWidth: 560 }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Direct Play &amp; Quality</h3>
      <p style={{ ...HELP, fontSize: 13, marginBottom: 24 }}>For this browser. You can also change both while something plays. The TV apps have the same choice in their own settings.</p>
      <div style={TITLE}>Direct play</div>
      <div style={HELP}>Playing a file as it is gives the best picture, such as 4K, and costs the server almost nothing.</div>
      <DirectPlayChoice way={way} onWay={keep('way', setWay)} />
      <div style={{ ...TITLE, marginTop: 24 }}><label htmlFor="playback-quality">Quality</label></div>
      <div style={HELP}>{way === 'direct' ? 'Not used while direct play is forced.' : 'Automatic follows your connection.'}</div>
      <select id="playback-quality" value={quality} disabled={way === 'direct'} onChange={event => keep('quality', setQuality)(event.target.value)}
        style={{ padding: '7px 12px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13 }}>
        <option value="auto">Automatic</option>
        <option value="original">Original</option>
        {SIZES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </div>
  );
}
