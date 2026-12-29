import React, { useEffect, useState } from 'react';
import sendJson from '../utils/sendJson';

/** Users > Passwords: reset links by email or text message, or new passwords set by an admin. */

const FIELD = { padding: '8px 12px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13, width: '100%', maxWidth: 380 };
const HELP = { fontSize: 12, color: 'var(--text-muted)', marginTop: 4 };
const ADDRESS = ['address', 'Address of Orion', window.location.origin, 'What people type to open Orion. The links go there, so use the address that works away from home.'];
/** owner: the field that turns a way off when it is empty. known: whether its secret is already saved. */
const WAYS = [
  { id: 'email', owner: 'host', known: 'hasPassword', label: 'By email', help: 'Through your own mail account.', test: 'Your email address', fields: [
    ['host', 'Mail server', 'smtp.gmail.com', 'For Gmail this is smtp.gmail.com.'],
    ['port', 'Port', '465', '465 or 587.'],
    ['user', 'User name', 'you@gmail.com', 'Usually the whole email address.'],
    ['password', 'Password', '', 'Gmail needs an app password here, made in your Google account. It stays on the Orion server and is never shown again.'],
    ['from', 'Sent from', 'you@gmail.com', 'The address the links come from.']] },
  { id: 'text', owner: 'smsAccount', known: 'hasSmsToken', label: 'By text message', help: 'Through your own Twilio account. Twilio charges for each text.', test: 'Your mobile number', fields: [
    ['smsAccount', 'Account SID', 'AC…', 'On the first page of your Twilio account.'],
    ['smsToken', 'Auth Token', '', 'Right below the Account SID. It stays on the Orion server and is never shown again.'],
    ['smsFrom', 'Sent from', '+1 541 555 0123', 'Your Twilio phone number. In the US it has to be verified or registered with Twilio before texts arrive.']] },
];
const CHOICES = [
  [false, 'Send a reset link', 'By email or text message. The link goes only to the user, who picks a new password with it. No admin sees it.'],
  [true, 'An admin sets a new password', 'Nothing to set up. You type the new password at the user and tell them what it is.'],
];
const SECRET = new Set(['password', 'smsToken']);

function Field({ field: [key, label, example, help], value, saved, onType }) {
  const secret = SECRET.has(key);
  return (
    <label style={{ display: 'block', marginBottom: 14 }}>
      <span style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 5 }}>{label}</span>
      <input name={key} type={secret ? 'password' : 'text'} autoComplete={secret ? 'new-password' : 'off'} value={value || ''} style={FIELD} placeholder={secret && saved ? 'Saved' : example} onChange={onType} />
      <span style={{ ...HELP, display: 'block' }}>{help}</span>
    </label>
  );
}

export default function PasswordSettings() {
  const [account, setAccount] = useState(null);
  const [on, setOn] = useState({});
  const [tests, setTests] = useState({});
  const [note, setNote] = useState({ text: '', failed: false });
  const [busy, setBusy] = useState(false);
  const show = known => {
    setAccount({ ...known, byAdmin: Boolean(known.byAdmin), ways: known.ways || [], password: '', smsToken: '' });
    setOn(Object.fromEntries(WAYS.map(({ id, owner }) => [id, Boolean(known[owner])])));
  };
  useEffect(() => { sendJson('/password-mail', 'GET').then(show).catch(error => setNote({ text: error.message, failed: true })); }, []);
  if (!account) return <div style={HELP}>{note.text || 'One moment…'}</div>;

  const run = async (work, done) => {
    setBusy(true);
    setNote({ text: '', failed: false });
    try { await work(); setNote({ text: done, failed: false }); } catch (error) { setNote({ text: error.message, failed: true }); }
    setBusy(false);
  };
  const typed = event => { const { name, value } = event.target; setAccount(now => ({ ...now, [name]: value })); };
  const save = () => run(async () => {
    const off = Object.fromEntries(WAYS.filter(({ id }) => !on[id]).map(({ owner }) => [owner, '']));
    show(await sendJson('/password-mail', 'PUT', { ...account, ...off }));
  }, account.byAdmin ? 'Saved. Admins set new passwords.' : 'Saved. Send yourself a test to be sure.');
  return (
    <div style={{ maxWidth: 640 }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>When somebody forgets their password</div>
      {CHOICES.map(([byAdmin, label, help]) => (
        <label key={label} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', marginBottom: 14 }}>
          <input type="radio" name="reset-choice" checked={account.byAdmin === byAdmin} onChange={() => setAccount(now => ({ ...now, byAdmin }))} style={{ marginTop: 3 }} />
          <span><span style={{ fontSize: 14, fontWeight: 600 }}>{label}</span><span style={{ ...HELP, display: 'block' }}>{help}</span></span>
        </label>
      ))}
      {!account.byAdmin && <div style={{ marginLeft: 26 }}>{WAYS.map(({ id, known, label, help, test, fields }) => (
        <div key={id} style={{ marginBottom: 18 }}>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', marginBottom: 12 }}>
            <input type="checkbox" checked={Boolean(on[id])} onChange={event => { const { checked } = event.target; setOn(now => ({ ...now, [id]: checked })); }} style={{ marginTop: 3 }} />
            <span><span style={{ fontSize: 14, fontWeight: 600 }}>{label}</span><span style={{ ...HELP, display: 'block' }}>{help}</span></span>
          </label>
          {on[id] && fields.map(field => <Field key={field[0]} field={field} value={account[field[0]]} saved={account[known]} onType={typed} />)}
          {on[id] && account.ways.includes(id) && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input aria-label={`${label}: where to send the test`} placeholder={test} value={tests[id] || ''} onChange={event => { const { value } = event.target; setTests(now => ({ ...now, [id]: value })); }} style={{ ...FIELD, maxWidth: 260 }} />
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(() => sendJson('/password-mail/test', 'POST', { way: id, to: (tests[id] || '').trim() }), 'Test sent. Check that it arrives.')}>Send a test</button>
            </div>
          )}
        </div>
      ))}
      <Field field={ADDRESS} value={account.address} onType={typed} /></div>}
      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}>Save</button>
      {note.text && <p role={note.failed ? 'alert' : 'status'} style={{ fontSize: 13, fontWeight: 600, marginTop: 14, color: note.failed ? '#ef4444' : '#10b981' }}>{note.text}</p>}
    </div>
  );
}
