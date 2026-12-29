import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Pencil, Plus, Trash2 } from 'lucide-react';
import sendJson from '../utils/sendJson';
import Notice from './Notice';
import WatchScreenChoice from './WatchScreenChoice';
import './WatchTimes.css';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_SETS = [['Mon to Fri', [1, 2, 3, 4, 5]], ['Weekend', [0, 6]], ['Every day', [0, 1, 2, 3, 4, 5, 6]]];
const NEW_RULE = { name: '', devices: [], people: 'everyone', days: [1, 2, 3, 4, 5], from: '20:00', until: '06:00', limit: 0, screen: null, on: true };
const LIMITS = [30, 45, 60, 90, 120, 150, 180, 240, 300, 360];
const PASSES = [['', 'Let it play…'], ['30', 'for 30 minutes'], ['60', 'for 1 hour'], ['120', 'for 2 hours'], ['720', 'for the rest of the night']];
const LONG_AGO = 7 * 24 * 60 * 60 * 1000;

const switched = (list, entry) => (list.includes(entry) ? list.filter(one => one !== entry) : [...list, entry]);
const same = (a, b) => a.length === b.length && a.every(day => b.includes(day));
const clock = time => new Date(`2000-01-01T${time}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const daysInWords = days => DAY_SETS.find(([, set]) => same(set, days))?.[0] || days.map(day => DAYS[day]).join(', ');
const inHours = minutes => [Math.floor(minutes / 60) && `${Math.floor(minutes / 60)} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ') || '0 min';
const titleOf = device => device.name || device.called || device.kind;

function seen({ playing, lastSeen }) {
  if (playing) return 'playing now';
  const minutes = Math.round((Date.now() - lastSeen) / 60000);
  return minutes < 2 ? 'just now' : minutes < 60 ? `${minutes} minutes ago` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} hours ago` : `${Math.round(minutes / 1440)} days ago`;
}

/** Choose one rule: which devices, for whom, on which days, and between which times or how long a day. */
function RuleForm({ rule, devices, users, onSave, onClose }) {
  const [draft, setDraft] = useState(rule);
  const [showOld, setShowOld] = useState(false);
  const set = change => setDraft(now => ({ ...now, ...change }));
  const all = draft.devices === 'all';
  const recent = devices.filter(({ id, lastSeen, name }) => showOld || name || (!all && draft.devices.includes(id)) || Date.now() - lastSeen < LONG_AGO);
  const chosenPeople = Array.isArray(draft.people);

  return (
    <form className="watch-form" onSubmit={event => { event.preventDefault(); onSave(draft); }}>
      <input className="search-input" aria-label="Name" placeholder="Name, such as School nights" value={draft.name} onChange={e => set({ name: e.target.value })} />
      <fieldset>
        <legend>Devices</legend>
        <div className="watch-chips">
          <button type="button" aria-pressed={all} onClick={() => set({ devices: all ? [] : 'all' })}>Every device</button>
          {!all && recent.map(device => (
            <button type="button" key={device.id} aria-pressed={draft.devices.includes(device.id)} onClick={() => set({ devices: switched(draft.devices, device.id) })}>
              {titleOf(device)}<small>{device.address || 'away from home'} · {seen(device)}</small>
            </button>
          ))}
          {!all && recent.length < devices.length && <button type="button" onClick={() => setShowOld(true)}>Older devices…</button>}
        </div>
      </fieldset>
      <fieldset>
        <legend>For</legend>
        <div className="watch-chips">
          <button type="button" aria-pressed={draft.people === 'everyone'} onClick={() => set({ people: 'everyone' })}>Everyone</button>
          <button type="button" aria-pressed={draft.people === 'kids'} onClick={() => set({ people: 'kids' })}>All kids</button>
          {users.filter(({ role }) => role !== 'admin').map(user => (
            <button type="button" key={user.id} aria-pressed={chosenPeople && draft.people.includes(user.id)} onClick={() => set({ people: switched(chosenPeople ? draft.people : [], user.id) })}>{user.avatar} {user.name}</button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Days</legend>
        <div className="watch-chips">
          {DAY_SETS.map(([label, set_]) => <button type="button" key={label} aria-pressed={same(set_, draft.days)} onClick={() => set({ days: set_ })}>{label}</button>)}
          <span className="watch-gap" />
          {DAYS.map((label, day) => <button type="button" key={label} aria-pressed={draft.days.includes(day)} onClick={() => set({ days: switched(draft.days, day).sort() })}>{label}</button>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>Rule</legend>
        <div className="watch-chips">
          <button type="button" aria-pressed={!draft.limit} onClick={() => set({ limit: 0 })}>No playing between two times</button>
          <button type="button" aria-pressed={draft.limit > 0} onClick={() => set({ limit: draft.limit || 120 })}>So much a day</button>
        </div>
        {draft.limit > 0 ? (
          <div className="watch-times-row">
            <select className="select-input" aria-label="How long a day" value={draft.limit} onChange={e => set({ limit: Number(e.target.value) })}>
              {[...new Set([...LIMITS, draft.limit])].sort((a, b) => a - b).map(minutes => <option key={minutes} value={minutes}>{inHours(minutes)}</option>)}
            </select>
            <span>{draft.people === 'everyone' ? 'a day on each device, whoever is watching' : 'a day for each person, on all devices together'}</span>
          </div>
        ) : <div className="watch-times-row">
          <input type="time" aria-label="From" required value={draft.from} onChange={e => set({ from: e.target.value })} /> and
          <input type="time" aria-label="Until" required value={draft.until} onChange={e => set({ until: e.target.value })} />
          {draft.until <= draft.from && <span>the next day</span>}
        </div>}
      </fieldset>
      <WatchScreenChoice screen={draft.screen} limit={draft.limit} again={`Orion plays again at ${clock(draft.limit ? '00:00' : draft.until || '06:00')}.`} onChange={screen => set({ screen })} />
      <div className="watch-times-row">
        <button className="btn btn-primary btn-sm">Save</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

/** Bedtimes & limits: when a TV, or a kid on any TV, may not play anything. */
export default function WatchTimes({ users }) {
  const [state, setState] = useState({ devices: [], rules: [], clock: '' });
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState({ text: '', failed: false });
  const closeNotice = useCallback(() => setNotice({ text: '', failed: false }), []);

  const send = useCallback(async (path, method, body, done = '') => {
    try { setState(await sendJson(`/watch-times${path}`, method, body)); if (done) setNotice({ text: done, failed: false }); return true; }
    catch (error) { setNotice({ text: error.message, failed: true }); return false; }
  }, []);
  useEffect(() => {
    send('', 'GET');
    const timer = setInterval(() => send('', 'GET'), 20000);
    return () => clearInterval(timer);
  }, [send]);

  const save = async rule => { if (await send('/rules', 'PUT', rule, 'Saved. It counts from now on.')) setEditing(null); };
  const nameOf = id => { const device = state.devices.find(one => one.id === id); return device ? titleOf(device) : 'a removed device'; };
  const peopleOf = ({ people }) => (people === 'everyone' ? 'everyone' : people === 'kids' ? 'all kids' : people.map(id => users.find(user => user.id === id)?.name || 'a removed user').join(', '));
  const usedOf = ({ limit, people, devices }) => {
    if (!limit) return '';
    const whom = people === 'everyone' ? (devices === 'all' ? state.devices : state.devices.filter(({ id }) => devices.includes(id))).map(device => [titleOf(device), `device:${device.id}`])
      : users.filter(user => (people === 'kids' ? user.kid : people.includes(user.id))).map(user => [user.name, `user:${user.id}`]);
    return whom.filter(([, key]) => state.used?.[key]).map(([name, key]) => `${name} ${inHours(state.used[key])}`).join(', ');
  };
  const choosePin = () => {
    const pin = window.prompt(state.hasPin ? 'New PIN, 4 to 8 digits. Leave it empty to remove the PIN.' : 'PIN, 4 to 8 digits');
    if (pin !== null) send('/pin', 'PUT', { pin: pin.trim() }, pin.trim() ? 'PIN saved.' : 'No PIN is needed now.');
  };
  const rename = device => { const name = window.prompt('What should this device be called?', titleOf(device)); if (name !== null) send(`/devices/${encodeURIComponent(device.id)}`, 'PUT', { name }); };

  return (
    <div className="watch-times">
      <Notice notice={notice} onClose={closeNotice} />
      <p className="watch-hint">Choose when a TV may not play Orion, or how long a day. When the time is up, what is playing stops. Orion&apos;s clock: {state.clock}.</p>
      {editing ? <RuleForm rule={editing} devices={state.devices} users={users} onSave={save} onClose={() => setEditing(null)} />
        : <button className="btn btn-secondary btn-sm" onClick={() => setEditing(NEW_RULE)}><Plus size={14} /> New watch time</button>}
      {!editing && state.rules.map(rule => (
        <div className={`watch-card${rule.on ? '' : ' is-off'}`} key={rule.id}>
          <Clock size={18} />
          <div className="watch-words">
            <b>{rule.name || 'Watch time'}</b>
            <span>{rule.limit ? `At most ${inHours(rule.limit)} a day, ${daysInWords(rule.days)}` : `No playing ${daysInWords(rule.days)}, ${clock(rule.from)} to ${clock(rule.until)}`} · {rule.devices === 'all' ? 'every device' : rule.devices.map(nameOf).join(', ')} · {peopleOf(rule)}</span>
            {rule.screen && <span>Shows: “{rule.screen.title || rule.screen.text}”</span>}
            {usedOf(rule) && <span>Today: {usedOf(rule)}</span>}
          </div>
          <label><input type="checkbox" checked={rule.on} onChange={e => send('/rules', 'PUT', { ...rule, on: e.target.checked })} /> On</label>
          <button className="btn-icon" aria-label="Change" onClick={() => setEditing(rule)}><Pencil size={15} /></button>
          <button className="btn-icon" aria-label="Remove" onClick={() => window.confirm(`Remove ${rule.name || 'this watch time'}?`) && send(`/rules/${rule.id}`, 'DELETE')}><Trash2 size={15} /></button>
        </div>
      ))}
      <h3>Kids&apos; profiles</h3>
      <div className="watch-card">
        <div className="watch-words"><b>PIN to leave a kid&apos;s profile</b><span>{state.hasPin ? 'On. “Switch user” asks for it on a profile marked as a kid.' : 'Off. Anybody can switch to the sign-in page.'}</span></div>
        <button className="btn btn-secondary btn-sm" onClick={choosePin}>{state.hasPin ? 'Change' : 'Choose a PIN'}</button>
      </div>
      <h3>Devices</h3>
      {!state.devices.length && <p className="watch-hint">A device appears here once it has played something.</p>}
      {state.devices.map(device => (
        <div className="watch-card" key={device.id}>
          <div className="watch-words">
            <b>{titleOf(device)}</b>
            <span>{[device.kind, device.address || 'away from home', seen(device), users.find(user => user.id === device.userId)?.name].filter(Boolean).join(' · ')}</span>
            {device.closed && <span className="watch-closed">{device.closed}</span>}
            {device.pass > 0 && <span className="watch-open">May play until {new Date(device.pass).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
          </div>
          {device.pass > 0 && <button className="btn btn-secondary btn-sm" onClick={() => send(`/devices/${encodeURIComponent(device.id)}/pass`, 'POST', { minutes: 0 })}>Take back</button>}
          {device.closed && (
            <select aria-label="Let it play" className="select-input" value="" onChange={e => send(`/devices/${encodeURIComponent(device.id)}/pass`, 'POST', { minutes: Number(e.target.value) })}>
              {PASSES.map(([minutes, label]) => <option key={label} value={minutes} disabled={!minutes}>{label}</option>)}
            </select>
          )}
          <button className="btn btn-secondary btn-sm" onClick={() => rename(device)}>Name</button>
        </div>
      ))}
    </div>
  );
}
