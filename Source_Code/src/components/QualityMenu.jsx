import React from 'react';
import { WAYS } from '../utils/pictureQuality';

const HEAD = { fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', margin: '0 0 8px', letterSpacing: 1 };

function Row({ chosen, label, help, onPick }) {
  return (
    <button type="button" role="radio" aria-checked={chosen} onClick={onPick} style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', textAlign: 'left', padding: '8px 10px', marginBottom: 2, border: 'none', borderRadius: 'var(--radius)', cursor: 'pointer', fontSize: 13, background: chosen ? 'var(--tag-bg)' : 'transparent', color: chosen ? 'var(--tag-color)' : 'var(--text-secondary)' }}>
      <span style={{ flex: 1 }}><span style={{ fontWeight: 600 }}>{label}</span>{help && <span style={{ display: 'block', fontSize: 11, opacity: 0.75, marginTop: 2 }}>{help}</span>}</span>
      {chosen && <span aria-hidden="true">✓</span>}
    </button>
  );
}

/** Auto, Force or No direct play. Used by the player and by Settings. */
export function DirectPlayChoice({ way, onWay }) {
  return (
    <div role="radiogroup" aria-label="Direct play">
      {WAYS.map(([id, label, help]) => <Row key={id} chosen={way === id} label={label} help={help} onPick={() => onWay(id)} />)}
    </div>
  );
}

/** The player's Quality tab. steps: what this title can be played in; now: the step on screen. */
export default function QualityMenu({ steps, now, wish, way, onWish, onWay }) {
  const forced = way === 'direct';
  return (
    <div style={{ maxWidth: 320 }}>
      <div style={HEAD}>DIRECT PLAY</div>
      <DirectPlayChoice way={way} onWay={onWay} />
      <div style={{ ...HEAD, marginTop: 14 }}>QUALITY</div>
      {forced && <div style={{ padding: '4px 10px', fontSize: 12, color: 'var(--text-secondary)' }}>{now ? now.label : 'The file as it is'}</div>}
      {!forced && (
        <div role="radiogroup" aria-label="Quality">
          <Row chosen={wish === 'auto'} label={`Automatic${wish === 'auto' && now ? ` (${now.label})` : ''}`} help="Follows your connection." onPick={() => onWish('auto')} />
          {steps.map(step => <Row key={step.id} chosen={wish !== 'auto' && now?.id === step.id} label={step.label} onPick={() => onWish(step.id)} />)}
        </div>
      )}
    </div>
  );
}
