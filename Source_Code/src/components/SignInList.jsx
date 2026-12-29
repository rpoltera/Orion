import React from 'react';
import { MonitorSmartphone } from 'lucide-react';

const when = time => new Date(time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Sign-ins, new devices marked. onSettle(entry, end): an admin says it is fine, or anybody signs that device out. */
export default function SignInList({ signIns, isAdmin, busy, onSettle }) {
  return signIns.map(entry => (
    <div className={`watch-card sign-in-row${entry.waits ? ' sign-in-new' : ''}`} key={entry.id}>
      <MonitorSmartphone size={18} />
      <div className="watch-words">
        <b>{entry.name}{entry.waits && ' signed in on a new device'}</b>
        <span>{[entry.here ? 'This device' : entry.device, entry.away ? 'away from home' : 'at home', entry.address, when(entry.at), entry.ended && 'signed out'].filter(Boolean).join(' · ')}</span>
      </div>
      {isAdmin && entry.waits && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => onSettle(entry, false)}>That’s fine</button>}
      {!entry.ended && !entry.here && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onSettle(entry, true)}>Sign it out</button>}
    </div>
  ));
}

export const settleSignIn = change => (entry, end) => change(`/sign-in-safety/sign-ins/${entry.id}`, 'POST', { end }, end ? `${entry.name} is signed out on that device.` : '');
