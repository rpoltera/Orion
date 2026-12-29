import React, { useCallback, useEffect, useState } from 'react';
import { MonitorPlay, Radio, Square } from 'lucide-react';
import sendJson from '../utils/sendJson';
import Notice from './Notice';
import './WatchTimes.css';

const EVERY = 5000;
const clock = seconds => { const s = Math.floor(seconds); const rest = `${String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; return s >= 3600 ? `${Math.floor(s / 3600)}:${rest}` : rest; };
const ago = time => { const minutes = Math.round((Date.now() - time) / 60000); return minutes < 2 ? 'just now' : minutes < 60 ? `${minutes} minutes ago` : `${Math.round(minutes / 60)} hours ago`; };
const where = ({ device, address, user }) => [user || 'not signed in', device, address || 'away from home'].join(' · ');

/** Users > Now watching: what is playing, on which device, the data rate, and a button that ends it. */
export default function NowWatching() {
  const [state, setState] = useState(null);
  const [notice, setNotice] = useState({ text: '', failed: false });
  const closeNotice = useCallback(() => setNotice({ text: '', failed: false }), []);
  const send = useCallback(async (path = '', method = 'GET', done = '') => {
    try { setState(await sendJson(`/now-watching${path}`, method)); setNotice(now => (done ? { text: done, failed: false } : now.failed ? { text: '', failed: false } : now)); } catch (error) { setNotice({ text: error.message, failed: true }); }
  }, []);
  useEffect(() => { send(); const timer = setInterval(send, EVERY); return () => clearInterval(timer); }, [send]);

  if (!state) return <Notice notice={notice} onClose={closeNotice} />;
  return (
    <div className="watch-times">
      <Notice notice={notice} onClose={closeNotice} />
      <p className="watch-hint">{state.watching.length ? `${state.watching.length} playing now, ${state.mbps} Mbps in all.` : 'Nobody is watching right now.'}</p>
      {state.watching.map(entry => (
        <div className="watch-card" key={entry.id}>
          {entry.live ? <Radio size={18} /> : <MonitorPlay size={18} />}
          <div className="watch-words">
            <b>{entry.title}</b>
            <span>{[entry.detail, entry.duration > 0 && `${clock(entry.position)} of ${clock(entry.duration)}`, `${entry.mbps} Mbps`].filter(Boolean).join(' · ')}</span>
            <span>{where(entry)}</span>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => send(`/${encodeURIComponent(entry.id)}/stop`, 'POST', `Stopped on ${entry.device}.`)}><Square size={13} /> Stop</button>
        </div>
      ))}
      {state.lately.length > 0 && <h3>Signed in today</h3>}
      {state.lately.map(entry => <div className="watch-card" key={entry.id}><div className="watch-words"><b>{entry.user}</b><span>{[entry.device, entry.address || 'away from home', ago(entry.lastSeen)].join(' · ')}</span></div></div>)}
    </div>
  );
}
