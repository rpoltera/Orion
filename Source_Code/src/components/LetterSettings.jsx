import React, { useEffect, useState } from 'react';
import Notice from './Notice';
import useOrionList from '../hooks/useOrionList';

/** Users > Weekly email: what is new on Orion, to everybody with an email address. */

const FIELD = { padding: '8px 12px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13 };
const HELP = { fontSize: 13, color: 'var(--text-muted)', margin: '4px 0 14px' };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const standOf = ({ hasEmail, gets }) => (gets ? 'Gets it' : hasEmail ? 'Doesn’t want it' : 'No email address');

export default function LetterSettings() {
  const { state, change, busy, notice, closeNotice } = useOrionList('/news-letter', 60000);
  const [choice, setChoice] = useState(null);
  useEffect(() => { if (state) setChoice(now => now || { on: state.on, day: state.day, time: state.time }); }, [state]);
  if (!state || !choice) return <><p style={HELP}>One moment…</p><Notice notice={notice} onClose={closeNotice} /></>;
  const set = more => setChoice(now => ({ ...now, ...more }));
  return (
    <div style={{ maxWidth: 640 }}>
      <h3 style={{ margin: 0, fontSize: 16 }}>Weekly email of what is new</h3>
      <p style={HELP}>New movies and episodes of the last seven days, only what each person may watch. In a week with nothing new, nobody gets one. It goes out through your own mail account.</p>
      {!state.canMail && <p role="alert" style={{ ...HELP, color: '#f59e0b' }}>Set up email under Passwords first.</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 16 }}>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}><input type="checkbox" checked={choice.on} onChange={event => set({ on: event.target.checked })} /> Send it every</label>
        <select aria-label="Day" value={choice.day} onChange={event => set({ day: Number(event.target.value) })} style={FIELD}>{DAYS.map((name, day) => <option key={name} value={day}>{name}</option>)}</select>
        <input type="time" aria-label="Time" value={choice.time} onChange={event => set({ time: event.target.value })} style={FIELD} />
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => change('/news-letter', 'PUT', choice, 'Saved.')}>Save</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !state.canMail} onClick={() => change('/news-letter/test', 'POST', {}, 'Sent to you. Look in your mail.')}>Send me one now</button>
      </div>
      {state.lastSent > 0 && <p style={HELP}>{`${state.lastResult || 'Sending'} · ${new Date(state.lastSent).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`}</p>}
      {state.people.map(person => (
        <div key={person.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid var(--border)', fontSize: 13 }}><span>{person.name}</span><span style={{ color: 'var(--text-muted)' }}>{standOf(person)}</span></div>
      ))}
      <Notice notice={notice} onClose={closeNotice} />
    </div>
  );
}
