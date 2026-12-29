import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Share2, Users } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import useParty from '../hooks/useParty';
import party, { Party } from '../utils/party';
import Notice from './Notice';
import PartyFaces from './PartyFaces';
import './WatchTogether.css';

const LOOK_AGAIN = 10000;
const fromHomeOnly = link => /^https?:\/\/(localhost|\d+\.\d+\.\d+\.\d+)(:|\/)/.test(link);

/** The others who use this Orion: whoever is chosen gets the invitation on their screen. */
function InvitePeople() {
  const [people, setPeople] = useState([]);
  const [words, setWords] = useState({});                       // person → how it went
  useEffect(() => { party.people().then(setPeople, () => {}); }, []);
  const invite = ({ id, name }) => party.send('invite', { people: [id] })
    .then(({ refused }) => refused.length ? `${name} may not watch this title` : 'Invited', error => error.message).then(said => setWords(now => ({ ...now, [id]: said })));
  if (!people.length) return null;
  return (
    <div className="party-people">
      <p>Or invite somebody here. It pops up where they have Orion open.</p>
      {people.map(person => <div key={person.id}><span>{person.name}</span>{words[person.id] ? <em role="status">{words[person.id]}</em> : <button type="button" className="btn btn-secondary btn-sm" onClick={() => invite(person)}>Invite</button>}</div>)}
    </div>
  );
}

/** In the player: starts a party, and shows who is in it and how others come in. */
export function WatchTogetherButton({ item, position, playing, onTrailersFirst = null }) {
  const room = useParty();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const start = async () => {
    setOpen(true); setWords('');
    if (!room) try { await party.start(item, position(), playing); } catch (error) { setWords(error.message); }
  };
  const share = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: 'Watch together', text: `Watch “${item.title}” with me on Orion`, url: party.link }); return; }
      await navigator.clipboard.writeText(party.link); setWords('Link copied. Send it to whoever should join.');
    } catch (error) { if (error.name !== 'AbortError') setWords('Select the link and copy it.'); }
  };
  return (
    <div className="party-menu" onClick={event => event.stopPropagation()}>
      <button type="button" className={`party-button ${room ? 'is-on' : ''}`} title="Watch together" aria-expanded={open} onClick={() => (open ? setOpen(false) : start())}><Users size={14} /> {room ? room.people.length : 'Watch together'}</button>
      {open && (
        <div className="party-panel" role="dialog" aria-label="Watch together">
          <h4>Watch together</h4>
          {room && <>
            <p>Send this link. Whoever opens it joins you here, in step with you.</p>
            <div className="party-link"><input readOnly value={party.link} aria-label="Link to this party" onFocus={event => event.target.select()} /><button type="button" onClick={share} aria-label="Share the link">{navigator.share ? <Share2 size={15} /> : <Copy size={15} />}</button></div>
            {fromHomeOnly(party.link) && <p className="party-hint">This link works in your home only. For other homes, open Orion at its outside address first, or enter that address under Users → Passwords.</p>}
            <InvitePeople />
            <p>On a TV, enter <strong>{room.code.replace(/(\d{3})/, '$1 ')}</strong></p>
            <ul>{room.people.map(({ tag, name, host, you }) => <li key={tag}>{name}{you ? ' (you)' : ''}{host ? ' · host' : ''}</li>)}</ul>
            {onTrailersFirst && <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom: 12 }} onClick={onTrailersFirst}>Everybody is here: start over with the trailers</button>}
            {room.isHost
              ? <label><input type="checkbox" checked={room.everyone} onChange={event => party.tell({ everyone: event.target.checked })} /> Everybody may pause and skip</label>
              : <p className="party-hint">{room.everyone ? 'Everybody may pause and skip.' : `${room.host} has the remote.`}</p>}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { party.leave(); setOpen(false); }}>{room.isHost ? 'End the party' : 'Leave the party'}</button>
          </>}
          {words && <p role="status">{words}</p>}
        </div>
      )}
    </div>
  );
}

/** Outside the player: the invitation, the title the host puts on, and the end. */
export default function WatchTogether() {
  const { playMedia, playerOpen, nowPlaying, closePlayer, currentUser } = useApp();
  const room = useParty();
  const [invitation, setInvitation] = useState(null);          // { code, title, host } or { error }
  const [notice, setNotice] = useState({ text: '' });
  const closeNotice = useCallback(() => setNotice({ text: '' }), []);
  const wasOpen = useRef(false);
  const seen = useRef(new Set());                              // invitations already on this screen once
  const isIn = Boolean(room), userId = currentUser?.id;

  useEffect(() => {
    const code = Party.invited();
    if (!code) return;
    Party.forgetInvitation();
    party.look(code).then(setInvitation, error => setInvitation({ error: error.message }));
  }, []);

  // An invitation from somebody on this Orion.
  useEffect(() => {
    if (!userId || isIn) return undefined;
    const look = () => { if (!document.hidden) party.invitations().then(([first]) => { if (first && !seen.current.has(first.code)) { seen.current.add(first.code); setInvitation({ ...first, isPersonal: true }); } }, () => {}); };
    look();
    const timer = setInterval(look, LOOK_AGAIN);
    return () => clearInterval(timer);
  }, [userId, isIn]);

  // The host's title, also when the next episode starts.
  const item = room && !room.isHost && !room.cameraOnly ? room.item : null;
  useEffect(() => { if (item && item.id === room.mediaId && nowPlaying?.id !== item.id) playMedia(item, [item]); }, [item?.id, room?.mediaId]);

  // Closing the player leaves the party.
  useEffect(() => { if (wasOpen.current && !playerOpen && !party.now?.cameraOnly) party.leave(); wasOpen.current = playerOpen; }, [playerOpen]);
  useEffect(() => party.subscribe(() => { if (party.ended) { setNotice({ text: party.ended }); party.ended = ''; } }), []);

  const join = async cameraOnly => {
    if (cameraOnly) closePlayer();
    try { await party.join(invitation.code, cameraOnly); setInvitation(null); } catch (error) { setInvitation({ error: error.message }); }
  };

  return <>
    {invitation && (
      <div className="party-invitation" role="dialog" aria-label="Invitation">
        <div>
          {invitation.error ? <><h2>Watch together</h2><p>{invitation.error}</p><button type="button" className="btn btn-primary" onClick={() => setInvitation(null)}>OK</button></> : <>
            <h2>{invitation.host || 'Somebody'} invites you to watch</h2>
            <p className="party-invitation__title">{invitation.show ? `${invitation.show} · ` : ''}{invitation.title}</p>
            <button type="button" className="btn btn-primary" autoFocus onClick={() => join(false)}>Join</button>
            {navigator.mediaDevices && <button type="button" className="btn btn-secondary" onClick={() => join(true)}>Only my camera, I watch on the TV</button>}
            <button type="button" className="party-invitation__no" onClick={() => { if (invitation.isPersonal) void party.refuse(invitation.code); setInvitation(null); }}>Not now</button>
            {navigator.mediaDevices && <small>If you have a camera and allow it, the others see you. Close the faces and it is off.</small>}
          </>}
        </div>
      </div>
    )}
    {room?.cameraOnly && (
      <div className="party-invitation"><div className="is-wide"><h2>{room.item?.title}</h2><PartyFaces large /><button type="button" className="btn btn-secondary" onClick={() => party.leave()}>Leave the party</button></div></div>
    )}
    <Notice notice={notice} onClose={closeNotice} />
  </>;
}
