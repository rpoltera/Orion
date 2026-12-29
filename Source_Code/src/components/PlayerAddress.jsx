import React, { useCallback, useEffect, useState } from 'react';
import Notice from './Notice';
import sendJson from '../utils/sendJson';
import { here } from '../utils/site';

const usable = port => port === 0 || (Number.isInteger(port) && port >= 1024 && port <= 65535);

/** The address of the player, for admins: what to tell the users, and its port. */
export default function PlayerAddress() {
  const [saved, setSaved] = useState(null);
  const [port, setPort] = useState('');
  const [notice, setNotice] = useState({});
  const closeNotice = useCallback(() => setNotice({}), []);
  useEffect(() => {
    sendJson('/settings', 'GET').then(({ playerPort = 0 }) => { setSaved(playerPort); setPort(String(playerPort || '')); }).catch(() => {});
  }, []);
  if (saved === null) return null;

  const wanted = Number(port || 0);
  const address = `http://${window.location.hostname}:${saved}`;
  const save = async event => {
    event.preventDefault();
    try {
      await sendJson('/settings', 'PUT', { playerPort: wanted });
      setSaved(wanted);
      setNotice({ text: wanted ? 'Saved. The player has moved to its new address.' : 'Saved. The player shares the address of the server.' });
    } catch (error) { setNotice({ text: error.message, failed: true }); }
  };
  return (
    <form onSubmit={save} style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px 20px', marginBottom: 20 }}>
      <div style={{ fontWeight: 700, fontSize: 14 }}>Where your users watch</div>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '6px 0 12px' }}>
        {saved ? <>In a browser at <a href={address} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>{address}</a>. This address, the server, is for admins only. TVs and apps work with both.</>
          : 'At this address, together with the server. Give the player a port of its own to keep the server for admins only.'}
      </p>
      {saved > 0 && !here().isServer && <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>From outside your home, both are at the same address: users get the player there, admins everything.</p>}
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
        Port of the player
        <input type="number" min="1024" max="65535" value={port} placeholder="none" onChange={event => setPort(event.target.value)}
          style={{ width: 100, padding: '7px 10px', borderRadius: 'var(--radius)', border: '1px solid var(--border)', background: 'var(--bg-tertiary)', color: 'var(--text-primary)' }} />
        <button className="btn btn-primary btn-sm" disabled={wanted === saved || !usable(wanted)}>Save</button>
      </label>
      <Notice notice={notice} onClose={closeNotice} />
    </form>
  );
}
