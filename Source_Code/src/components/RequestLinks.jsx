import React, { useEffect, useState } from 'react';
import Notice from './Notice';
import sendJson from '../utils/sendJson';

/** Settings > Radarr and Sonarr: where Orion passes requests on to. */

const FIELD = { padding: '9px 12px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13, width: '100%', maxWidth: 420 };
const HELP = { fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 0' };
const NAME = { display: 'block', fontSize: 13, fontWeight: 600, margin: '12px 0 5px' };
const GETTERS = [
  { type: 'movie', name: 'Radarr', gets: 'movies', example: 'http://192.168.1.20:7878' },
  { type: 'tv', name: 'Sonarr', gets: 'TV shows', example: 'http://192.168.1.20:8989' },
];
const SEASONS = [['all', 'Every season'], ['firstSeason', 'Only the first season'], ['lastSeason', 'Only the newest season']];
const NOTHING = { text: '', failed: false };

function Getter({ getter: { type, name, gets, example }, kept, busy, run, onSaved }) {
  const [typed, setTyped] = useState({});
  const [choices, setChoices] = useState(null);
  const now = { ...kept, key: '', ...typed };
  const set = (field, value) => setTyped(old => ({ ...old, [field]: value }));
  const connect = async () => {
    const found = await sendJson('/request-links/choices', 'POST', { type, address: now.address, key: now.key });
    setChoices(found);
    setTyped(old => ({ ...old, folder: found.folders.includes(now.folder) ? now.folder : found.folders[0] || '', quality: (found.qualities.find(({ id }) => id === now.quality) || found.qualities[0])?.id || 0 }));
  };
  const save = async wish => { await onSaved({ [type]: wish }); setTyped({}); setChoices(null); };
  return (
    <section>
      <h4 style={{ margin: 0, fontSize: 14 }}>{name} <small style={{ marginLeft: 6, color: kept.isReady ? '#10b981' : 'var(--text-muted)' }}>{kept.isReady ? 'Connected' : 'Not set up'}</small></h4>
      <p style={HELP}>Gets {gets}. The key is in {name} under Settings &gt; General.</p>
      <label><span style={NAME}>Address</span><input type="text" autoComplete="off" value={now.address} placeholder={example} onChange={event => set('address', event.target.value)} style={FIELD} /></label>
      <label><span style={NAME}>API key</span><input type="password" autoComplete="new-password" value={now.key} placeholder={kept.hasKey ? 'Saved' : ''} onChange={event => set('key', event.target.value)} style={FIELD} /></label>
      {choices ? <>
        <label><span style={NAME}>Folder</span><select value={now.folder} onChange={event => set('folder', event.target.value)} style={FIELD}>{choices.folders.map(folder => <option key={folder}>{folder}</option>)}</select></label>
        <label><span style={NAME}>Quality</span><select value={now.quality} onChange={event => set('quality', Number(event.target.value))} style={FIELD}>{choices.qualities.map(({ id, name: quality }) => <option key={id} value={id}>{quality}</option>)}</select></label>
        {type === 'tv' && <label><span style={NAME}>Seasons to get</span><select value={now.seasons} onChange={event => set('seasons', event.target.value)} style={FIELD}>{SEASONS.map(([id, words]) => <option key={id} value={id}>{words}</option>)}</select></label>}
      </> : kept.isReady && <p style={HELP}>Saves to {kept.folder}</p>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !now.address} onClick={() => run(connect, `${name} answered. Choose a folder and quality, then save.`)}>{kept.isReady ? 'Change folder or quality' : 'Connect'}</button>
        {choices && <button type="button" className="btn btn-primary btn-sm" disabled={busy || !now.folder || !now.quality} onClick={() => run(() => save(now), `${name} is set up.`)}>Save</button>}
        {kept.hasKey && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(() => save({ address: '' }), `${name} is disconnected.`)}>Disconnect</button>}
      </div>
    </section>
  );
}

export default function RequestLinks() {
  const [known, setKnown] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(NOTHING);
  useEffect(() => {
    sendJson('/request-links', 'GET').then(answer => { if (!answer.movie) throw new Error(); setKnown(answer); })
      .catch(() => setNotice({ text: 'This part of Orion is not running yet. It is after Orion’s next start.', failed: true }));
  }, []);
  if (!known) return <Notice notice={notice} onClose={() => setNotice(NOTHING)} />;
  const run = async (work, done) => {
    setBusy(true); setNotice(NOTHING);
    try { await work(); setNotice({ text: done, failed: false }); } catch (error) { setNotice({ text: error.message, failed: true }); } finally { setBusy(false); }
  };
  const save = async news => setKnown(await sendJson('/request-links', 'PUT', { ...known, ...news }));
  return (
    <div style={{ maxWidth: 680, display: 'grid', gap: 22 }}>
      <section>
        <h3 style={{ margin: 0, fontSize: 16 }}>Radarr and Sonarr</h3>
        <p style={HELP}>Say yes to a request and Orion passes it on to your own Radarr or Sonarr. Once the file is in your library, the request is done by itself.</p>
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', marginTop: 14 }}>
          <input type="checkbox" checked={known.atOnce} disabled={busy} onChange={event => { const atOnce = event.target.checked; void run(() => save({ atOnce }), atOnce ? 'Requests now go straight there.' : 'Requests wait for your answer.'); }} style={{ marginTop: 3 }} />
          <span><span style={{ fontSize: 14, fontWeight: 600 }}>Don’t wait for my answer</span><span style={{ ...HELP, display: 'block' }}>Everything people request is looked for right away, at most ten open titles for each person.</span></span>
        </label>
      </section>
      {GETTERS.map(getter => <Getter key={getter.type} getter={getter} kept={known[getter.type]} busy={busy} run={run} onSaved={save} />)}
      <Notice notice={notice} onClose={() => setNotice(NOTHING)} />
    </div>
  );
}
