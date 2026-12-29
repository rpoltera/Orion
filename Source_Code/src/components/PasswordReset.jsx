import React, { useEffect, useState } from 'react';
import sendJson from '../utils/sendJson';

/** Users > Edit: how to reach a user, and a reset link or a new password for them, whichever Users > Passwords says. */

const FIELD = { padding: '8px 12px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13, minWidth: 220 };
const ROW = { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 };
const HELP = { fontSize: 12, color: 'var(--text-muted)' };
/** The ways a link can go, and the field of the user it needs. */
const WAYS = { email: { field: 'email', label: 'by email' }, text: { field: 'phone', label: 'by text message' } };

const whyNot = ways => (ways.length ? `Enter ${ways.map(way => (way === 'email' ? 'an email address' : 'a mobile number')).join(' or ')} first.` : 'Finish the set-up under Passwords first.');

export default function PasswordReset({ user, own, onDone, onClose }) {
  const [{ ways, byAdmin }, setKnown] = useState({ ways: [], byAdmin: false });
  const [contact, setContact] = useState({ email: user.email || '', phone: user.phone || '' });
  const [wanted, setWanted] = useState(false);
  const [picked, setPicked] = useState('email');
  const [password, setPassword] = useState('');
  const [current, setCurrent] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { sendJson('/password-mail', 'GET').then(known => setKnown({ ways: known.ways || [], byAdmin: Boolean(known.byAdmin) })).catch(error => setFailure(error.message)); }, []);

  const typed = event => { const { name, value } = event.target; setContact(now => ({ ...now, [name]: value })); };
  const possible = ways.filter(way => contact[WAYS[way].field].trim());
  const way = possible.includes(picked) ? picked : possible[0];
  const typing = own || byAdmin;
  const save = async () => {
    setFailure('');
    setBusy(true);
    try {
      const now = { email: contact.email.trim(), phone: contact.phone.trim() };
      if (now.email !== (user.email || '') || now.phone !== (user.phone || '')) await sendJson(`/users/${user.id}`, 'PUT', now);
      if (typing && password) {
        const { token } = await sendJson(`/users/${user.id}/password`, 'POST', { password, current });
        if (token) window.orionSetToken(token);
        onDone(own ? 'Your password is changed.' : `${user.name} has a new password and is signed out everywhere. Tell them what it is.`);
      } else if (!typing && wanted && way) {
        await sendJson(`/users/${user.id}/reset-link`, 'POST', { way });
        onDone(`A password reset has been sent to ${user.name} ${WAYS[way].label}.`);
      } else onDone('Saved.');
    } catch (error) { setFailure(error.message); setBusy(false); }
  };
  return (
    <div style={{ width: '100%', borderTop: '1px solid var(--border)', paddingTop: 14 }}>
      <div style={ROW}>
        <input type="email" name="email" aria-label="Email address" placeholder="Email address" value={contact.email} onChange={typed} style={FIELD} />
        <input type="tel" name="phone" aria-label="Mobile number" placeholder="Mobile number" value={contact.phone} onChange={typed} style={FIELD} />
      </div>
      {typing ? (
        <div style={ROW}>
          {own && <input type="password" aria-label="Current password" placeholder="Current password" autoComplete="current-password" value={current} onChange={event => setCurrent(event.target.value)} style={FIELD} />}
          <input type="password" aria-label="New password" placeholder="New password, 8 characters or more" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} style={FIELD} />
        </div>
      ) : (
        <div style={{ ...ROW, fontSize: 13 }}>
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: way ? 'pointer' : 'default', opacity: way ? 1 : 0.6 }}>
            <input type="checkbox" disabled={!way} checked={wanted && Boolean(way)} onChange={event => setWanted(event.target.checked)} /> Send {user.name} a password reset link
          </label>
          {possible.length > 1 && (
            <select aria-label="How to send it" className="select-input" value={way} onChange={event => setPicked(event.target.value)}>
              {possible.map(id => <option key={id} value={id}>{WAYS[id].label}</option>)}
            </select>
          )}
          {possible.length === 1 && <span style={HELP}>{WAYS[way].label}</span>}
          {!way && <span style={HELP}>{whyNot(ways)}</span>}
        </div>
      )}
      {failure && <p role="alert" style={{ fontSize: 13, fontWeight: 600, color: '#ef4444', marginBottom: 12 }}>{failure}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}>Save</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
