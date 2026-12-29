import React, { useMemo, useState } from 'react';
import Notice from './Notice';
import { useApp } from '../contexts/AppContext';
import useOrionList from '../hooks/useOrionList';

/** Users > Downloads: who may keep titles on their phone or computer, how many and which, and what was taken. */
const FIELD = { padding: '6px 10px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13 };
const HELP = { fontSize: 13, color: 'var(--text-muted)', margin: '4px 0 14px' };
const ROW = { padding: '12px 0', borderTop: '1px solid var(--border)', fontSize: 13 };
const KINDS = [['any', 'Movies and episodes'], ['movies', 'Movies only'], ['shows', 'Episodes only']];
const RATINGS = ['', 'G', 'TV-Y', 'TV-G', 'PG', 'TV-PG', 'PG-13', 'TV-14', 'R', 'TV-MA'];
const when = time => new Date(time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const stand = ({ state, isHeld, deviceName }) => (!isHeld ? 'gone again' : state === 'got' ? `on the ${deviceName}` : state === 'failed' ? 'did not work' : 'on its way');

function Rule({ person, genres, busy, onChange }) {
  const { rule } = person, [open, setOpen] = useState(false);
  const number = (key, label, most) => (
    <label key={`${key}${rule[key]}`} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{label}
      <input type="number" min="1" max={most} defaultValue={rule[key]} disabled={busy} style={{ ...FIELD, width: 70 }} onBlur={event => { if (Number(event.target.value) !== rule[key]) onChange({ [key]: event.target.value }); }} /></label>
  );
  const flip = genre => onChange({ genres: rule.genres.includes(genre) ? rule.genres.filter(other => other !== genre) : [...rule.genres, genre] });
  return (
    <div style={ROW}>
      <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}><input type="checkbox" checked={rule.on} disabled={busy} onChange={event => onChange({ on: event.target.checked })} /> {person.name}</label>
      {rule.on && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', margin: '10px 0 0 24px' }}>
          {number('most', 'At once', 200)}{number('monthly', 'In 30 days', 1000)}
          <select aria-label="What" value={rule.kinds} disabled={busy} style={FIELD} onChange={event => onChange({ kinds: event.target.value })}>{KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
          <select aria-label="Highest rating" value={rule.rating} disabled={busy} style={FIELD} onChange={event => onChange({ rating: event.target.value })}>{RATINGS.map(rating => <option key={rating} value={rating}>{rating ? `Up to ${rating}` : 'Any rating'}</option>)}</select>
          <button type="button" className="btn btn-secondary btn-sm" aria-expanded={open} onClick={() => setOpen(now => !now)}>{rule.genres.length ? rule.genres.join(', ') : 'Every genre'}</button>
          <span style={{ color: 'var(--text-muted)' }}>{`Has ${person.used} now, ${person.monthly} in 30 days`}</span>
          {open && <div style={{ flexBasis: '100%', display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>{genres.map(genre => <label key={genre} style={{ display: 'flex', gap: 5 }}><input type="checkbox" checked={rule.genres.includes(genre)} disabled={busy} onChange={() => flip(genre)} />{genre}</label>)}</div>}
        </div>
      )}
    </div>
  );
}

export default function DownloadRules() {
  const { library } = useApp();
  const { state, change, busy, notice, closeNotice } = useOrionList('/download-rules', 20000);
  const genres = useMemo(() => [...new Set([...(library.movies || []), ...(library.tvShows || [])].flatMap(item => item.genres || []))].sort(), [library]);
  if (!state) return <><p style={HELP}>One moment…</p><Notice notice={notice} onClose={closeNotice} /></>;
  return (
    <div style={{ maxWidth: 860 }}>
      <h3 style={{ margin: 0, fontSize: 16 }}>Downloads</h3>
      <p style={HELP}>Watching without internet, in Orion’s phone and computer apps. Nobody can until you switch it on for them. They only get what they may watch, and a title disappears two weeks after the device last saw Orion.</p>
      {state.people.map(person => <Rule key={person.id} person={person} genres={genres} busy={busy} onChange={rule => change(`/download-rules/${person.id}`, 'PUT', rule)} />)}
      <h3 style={{ margin: '26px 0 6px', fontSize: 16 }}>What was downloaded</h3>
      {!state.titles.length && <p style={HELP}>Nothing yet.</p>}
      {state.titles.map(title => (
        <div key={title.id} style={{ ...ROW, display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ flex: 1 }}><b>{title.person}</b> · {title.title} {title.sub} · <span style={{ color: 'var(--text-muted)' }}>{when(title.at)}, {stand(title)}</span></span>
          {title.isHeld && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => change(`/download-rules/titles/${title.id}`, 'DELETE', {}, 'It goes away as soon as the device sees Orion.')}>Take back</button>}
        </div>
      ))}
      <Notice notice={notice} onClose={closeNotice} />
    </div>
  );
}
