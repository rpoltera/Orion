import React from 'react';
import { Check, HELP, Line } from './LineupParts';

/** Channel Builder: one checkbox for the retro look, which opens the list of what it is made of. */

const PARTS = [
  ['static', 'Static when you change to this channel', 'Snow and hiss for a moment, like turning the dial.'],
  ['tube', 'Old tube TV (CRT)', 'Scan lines and the dark, rounded edges of a tube.'],
  ['vhs', 'Worn VHS tape', 'Soft picture, bleeding colours and tape noise.'],
  ['mono', 'Black and white', 'No colour at all.'],
];
const FIRST = { static: true, tube: true };          // what a first click on the checkbox gives
const PAINTED = ['tube', 'vhs', 'mono'];             // these change the picture itself, so it has to be converted

export default function RetroLook({ retro, onChange }) {
  const isPicked = PARTS.some(([part]) => retro[part]);
  const turn = on => onChange({ ...retro, ...(on && !isPicked && FIRST), on });
  return (
    <Line label="Retro" help="Makes this channel look like TV did back then.">
      <div style={{ width: '100%' }}>
        <Check label="Retro look and feel" checked={retro.on} onChange={turn} />
        {retro.on && (
          <div role="group" aria-label="Retro options"
            style={{ display: 'grid', gap: 12, maxWidth: 460, marginTop: 10, padding: 14, background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
            {PARTS.map(([part, label, help]) => (
              <div key={part}>
                <Check label={label} checked={retro[part]} onChange={on => onChange({ ...retro, [part]: on })} />
                <div style={{ ...HELP, marginLeft: 21 }}>{help}</div>
              </div>
            ))}
            {!isPicked && <div style={HELP}>Pick at least one, or nothing changes.</div>}
            {PAINTED.some(part => retro[part]) && <div style={HELP}>Orion converts this channel all the time instead of sending ready copies.</div>}
          </div>
        )}
      </div>
    </Line>
  );
}
