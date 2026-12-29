import React from 'react';

/** The pieces the Channel Builder's pages are made of. */
export const FIELD = { background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 15, padding: '7px 12px' };
export const HELP = { fontSize: 14, color: 'var(--text-muted)' };

/** One setting. Its help opens with a click on the name, so that every setting fits on the screen. */
export function Line({ label, help, children }) {
  return (
    <div className="lineup-line">
      {help ? <details className="lineup-help"><summary title={help}>{label}</summary><div style={{ ...HELP, marginTop: 3 }}>{help}</div></details> : <div className="lineup-label">{label}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</div>
    </div>
  );
}

export function Pick({ on, onClick, children }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      style={{ ...FIELD, padding: '6px 11px', cursor: 'pointer', borderColor: on ? 'var(--accent)' : 'var(--border)', background: on ? 'var(--accent)' : FIELD.background, color: on ? '#fff' : 'var(--text-secondary)', fontWeight: on ? 700 : 400 }}>{children}</button>
  );
}

export function Choice({ label, value, options, onChange }) {
  return (
    <select aria-label={label} value={value} onChange={event => onChange(options.find(([option]) => String(option) === event.target.value)[0])} style={FIELD}>
      {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
    </select>
  );
}

export function Check({ label, checked, onChange }) {
  return (
    <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 15, cursor: 'pointer', marginRight: 14 }}>
      <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />{label}
    </label>
  );
}
