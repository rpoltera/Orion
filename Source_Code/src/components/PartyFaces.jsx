import React, { useEffect, useReducer, useRef, useState } from 'react';
import { Move, Video, VideoOff, X } from 'lucide-react';
import useParty from '../hooks/useParty';
import party from '../utils/party';
import PartyCameras from '../utils/partyCameras';
import './WatchTogether.css';

const CORNERS = ['top-right', 'bottom-right', 'bottom-left', 'top-left'];
const CORNER = 'orion_party_corner', CAMERA = 'orion_party_camera';
const STILL_EVERY = 400;

function Face({ stream, own }) {
  const video = useRef(null);
  useEffect(() => { if (video.current) { video.current.srcObject = stream; video.current.play().catch(() => {}); } }, [stream]);
  return <video ref={video} muted playsInline autoPlay className={own ? 'is-own' : ''} />;
}

/** The same face as small stills through Orion, where the two players can't reach each other. */
function Stills({ tag }) {
  const [picture, setPicture] = useState('');
  useEffect(() => {
    let current = true, timer, shown = '';
    const next = async () => {
      try {
        const still = await party.still(tag);
        if (still && current) { const url = URL.createObjectURL(still); setPicture(url); if (shown) URL.revokeObjectURL(shown); shown = url; }
      } catch { /* the next one comes in a moment */ }
      if (current) timer = setTimeout(next, STILL_EVERY);
    };
    next();
    return () => { current = false; clearTimeout(timer); if (shown) URL.revokeObjectURL(shown); };
  }, [tag]);
  return picture ? <img src={picture} alt="" /> : null;
}

/** Who you are watching with, in a corner. Comes up by itself; closing it also turns your camera off. */
export default function PartyFaces({ large = false }) {
  const room = useParty();
  const code = room?.code;
  const [, redraw] = useReducer(count => count + 1, 0);
  const [closed, setClosed] = useState(false);
  const [corner, setCorner] = useState(() => localStorage.getItem(CORNER) || CORNERS[0]);
  const cameras = useRef(null);

  useEffect(() => { setClosed(false); }, [code]);
  useEffect(() => {
    if (!code || closed) return undefined;
    const faces = new PartyCameras(redraw);
    cameras.current = faces;
    faces.start(localStorage.getItem(CAMERA) !== 'off');
    return () => { faces.stop(); cameras.current = null; };
  }, [code, closed]);
  useEffect(() => { cameras.current?.meet(); });

  if (!room) return null;
  if (closed) return <button type="button" className={`party-reopen is-${corner}`} title="Show who is watching" aria-label="Show who is watching" onClick={() => setClosed(false)}><Video size={16} /></button>;

  const own = cameras.current?.own;
  const turn = () => { localStorage.setItem(CAMERA, own ? 'off' : 'on'); if (own) cameras.current.turnOff(); else cameras.current.turnOn(); };
  const move = () => { const next = CORNERS[(CORNERS.indexOf(corner) + 1) % CORNERS.length]; localStorage.setItem(CORNER, next); setCorner(next); };
  return (
    <div className={`party-faces is-${corner} ${large ? 'is-large' : ''}`} onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
      <div className="party-faces__buttons">
        {PartyCameras.possible && <button type="button" title={own ? 'Turn my camera off' : 'Turn my camera on'} aria-label={own ? 'Turn my camera off' : 'Turn my camera on'} onClick={turn}>{own ? <Video size={14} /> : <VideoOff size={14} />}</button>}
        {!large && <button type="button" title="Move to another corner" aria-label="Move to another corner" onClick={move}><Move size={14} /></button>}
        {!large && <button type="button" title="Close" aria-label="Close the faces" onClick={() => setClosed(true)}><X size={14} /></button>}
      </div>
      {room.people.map(({ tag, name, you, camera }) => {
        const peer = cameras.current?.peers.get(tag);
        const stream = you ? own : camera && !peer?.failed ? peer?.stream : null;
        return (
          <figure key={tag}>
            {stream ? <Face stream={stream} own={you} /> : camera && !you && peer?.failed ? <Stills tag={tag} /> : <span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
            <figcaption>{you ? 'You' : name}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}
