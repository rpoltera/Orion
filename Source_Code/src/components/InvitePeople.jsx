import React, { useCallback, useEffect, useState } from 'react';
import { Mail, X } from 'lucide-react';
import sendJson from '../utils/sendJson';
import { playerOrigin } from '../utils/site';

/** Users > Invite somebody: what they may watch, how the link reaches them, and the invitations that are still open. */

const LIBRARY = [['movies', 'Movies'], ['tvShows', 'TV Shows'], ['music', 'Music'], ['musicVideos', 'Music Videos'], ['liveChannels', 'My Channels'], ['iptvChannels', 'IPTV']];
const WAYS = { link: 'Give me a link to send myself', email: 'Send an email', text: 'Send a text message' };
const SENT = { link: '', email: 'by email', text: 'by text message' };
const RATINGS = ['G', 'TV-G', 'TV-Y', 'TV-Y7', 'PG', 'TV-PG', 'PG-13', 'TV-14', 'R', 'TV-MA', 'NC-17'];
const NEW = { name: '', email: '', phone: '', way: 'link', all: false, whole: ['movies', 'tvShows'], maxRating: '' };
const AT_HOME = /^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[^./:]+(:|$))/i;

const CARD = { background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: 20, marginBottom: 20 };
const ROW = { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 };
const FIELD = { flex: 1, minWidth: 180, padding: '8px 12px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13 };
const CHECK = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' };
const HELP = { fontSize: 12, color: 'var(--text-muted)', margin: '0 0 14px' };
const TITLE = { fontSize: 14, fontWeight: 700, marginBottom: 14 };

const day = time => new Date(time).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export default function InvitePeople({ onClose }) {
  const [known, setKnown] = useState({ ways: [], invitations: [] });
  const [site, setSite] = useState({ address: '', roku: '' });
  const [link, setLink] = useState(null);
  const [failure, setFailure] = useState('');
  const load = useCallback(async () => {
    const found = await sendJson('/invitations', 'GET');
    setKnown(found);
    setSite({ address: found.address || playerOrigin(), roku: found.roku });
  }, []);
  useEffect(() => { load().catch(error => setFailure(error.message)); }, [load]);

  /** Does something with an invitation; what comes back with a link is shown. */
  const change = async (path, method, body, name = '') => {
    setFailure(''); setLink(null);
    try {
      const made = await sendJson(path, method, body);
      if (made.link) setLink({ ...made, name });
      await load();
      return true;
    } catch (error) { setFailure(error.message); return false; }
  };
  return (
    <>
      <InviteForm ways={known.ways} site={site} onSite={setSite} onClose={onClose} onSend={asked => change('/invitations', 'POST', { ...asked, ...site }, asked.name)} />
      {failure && <p role="alert" style={{ fontSize: 13, fontWeight: 600, color: '#ef4444', marginBottom: 14 }}>{failure}</p>}
      {link && <TheLink {...link} />}
      <OpenInvitations list={known.invitations} onRenew={({ id, name }) => change(`/invitations/${id}/renew`, 'POST', {}, name)} onCancel={({ id }) => change(`/invitations/${id}`, 'DELETE')} />
    </>
  );
}

function InviteForm({ ways, site, onSite, onSend, onClose }) {
  const [asked, setAsked] = useState(NEW);
  const [busy, setBusy] = useState(false);
  const set = change => setAsked(now => ({ ...now, ...change }));
  const switched = kind => set({ whole: asked.whole.includes(kind) ? asked.whole.filter(known => known !== kind) : [...asked.whole, kind] });
  const send = async event => {
    event.preventDefault();
    setBusy(true);
    const { all, whole, ...invitation } = asked;
    if (await onSend({ ...invitation, access: { all, whole } })) setAsked(NEW);
    setBusy(false);
  };
  return (
    <form onSubmit={send} style={{ ...CARD, borderColor: 'var(--border-accent)' }}>
      <div style={{ ...ROW, justifyContent: 'space-between' }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>Invite somebody to your library</div>
        <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={16} /></button>
      </div>
      <p style={HELP}>They get a link where they choose their own name and password and find the app for their phone, TV or computer. It works once, for a week.</p>
      <div style={ROW}>
        <input aria-label="Their name" placeholder="Their name" maxLength={40} value={asked.name} onChange={e => set({ name: e.target.value })} style={FIELD} />
        <select aria-label="How they get it" className="select-input" value={asked.way} onChange={e => set({ way: e.target.value })}>
          {Object.entries(WAYS).map(([way, label]) => <option key={way} value={way} disabled={way !== 'link' && !ways.includes(way)}>{label}{way !== 'link' && !ways.includes(way) ? ' (set up under Passwords first)' : ''}</option>)}
        </select>
        {asked.way === 'email' && <input type="email" required aria-label="Their email address" placeholder="Their email address" value={asked.email} onChange={e => set({ email: e.target.value })} style={FIELD} />}
        {asked.way === 'text' && <input type="tel" required aria-label="Their mobile number" placeholder="Their mobile number" value={asked.phone} onChange={e => set({ phone: e.target.value })} style={FIELD} />}
      </div>
      <div style={{ ...ROW, gap: 16 }}>
        <strong style={{ fontSize: 13 }}>They can watch</strong>
        <label style={CHECK}><input type="checkbox" checked={asked.all} onChange={e => set({ all: e.target.checked })} /> Everything</label>
        {!asked.all && LIBRARY.map(([kind, label]) => <label key={kind} style={CHECK}><input type="checkbox" checked={asked.whole.includes(kind)} onChange={() => switched(kind)} /> {label}</label>)}
        <select aria-label="Highest rating" className="select-input" value={asked.maxRating} onChange={e => set({ maxRating: e.target.value })}>
          <option value="">No rating restriction</option>
          {RATINGS.map(rating => <option key={rating} value={rating}>Max: {rating}</option>)}
        </select>
      </div>
      <div style={ROW}>
        <label style={{ ...CHECK, flex: 1, minWidth: 260 }}>Address <input required value={site.address} onChange={e => onSite({ ...site, address: e.target.value })} placeholder="https://orion.example.com" style={FIELD} /></label>
        <label style={{ ...CHECK, flex: 1, minWidth: 260 }}>Roku link <input value={site.roku} onChange={e => onSite({ ...site, roku: e.target.value })} placeholder="Link of your Roku channel, if you have one" style={FIELD} /></label>
      </div>
      {AT_HOME.test(site.address) && <p style={{ ...HELP, color: '#f59e0b' }}>This address only works inside your home. For people somewhere else, enter the address that reaches Orion from outside.</p>}
      <button type="submit" className="btn btn-primary btn-sm" disabled={busy}><Mail size={14} /> {busy ? 'One moment…' : asked.way === 'link' ? 'Make the link' : 'Send the invitation'}</button>
    </form>
  );
}

/** The link itself, once. Copying needs a secure page in most browsers; the text can always be selected. */
function TheLink({ link, way, name }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {});
  return (
    <div role="status" style={{ ...CARD, borderColor: '#10b981' }}>
      <div style={TITLE}>{way === 'link' ? `Send this link to ${name || 'them'}` : `The invitation went out ${SENT[way]}. This is its link:`}</div>
      <div style={{ ...ROW, marginBottom: 0 }}>
        <input readOnly aria-label="Invitation link" value={link} onFocus={e => e.target.select()} style={FIELD} />
        {navigator.clipboard && <button type="button" className="btn btn-primary btn-sm" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>}
      </div>
      <p style={{ ...HELP, margin: '10px 0 0' }}>It is shown only now. Whoever opens it first can join.</p>
    </div>
  );
}

function OpenInvitations({ list, onRenew, onCancel }) {
  if (!list.length) return null;
  return (
    <div style={CARD}>
      <div style={TITLE}>Invitations</div>
      {[...list].reverse().map(invitation => {
        const { id, name, email, phone, way, joined, until } = invitation, who = name || email || phone || 'Somebody';
        return (
          <div key={id} style={{ ...ROW, marginBottom: 8, fontSize: 13 }}>
            <span style={{ flex: 1, minWidth: 200 }}><strong>{who}</strong> · {joined ? `joined as ${joined}` : `${way === 'link' ? 'link made' : `sent ${SENT[way]}`}, works until ${day(until)}`}</span>
            {!joined && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRenew(invitation)}>{way === 'link' ? 'New link' : 'Send again'}</button>}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCancel(invitation)}>{joined ? 'Remove from list' : 'Cancel'}</button>
          </div>
        );
      })}
    </div>
  );
}
