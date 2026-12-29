import React, { useState } from 'react';
import { Play, Trash2 } from 'lucide-react';
import useDownloads from '../hooks/useDownloads';

const SAYS = { waiting: () => 'Waiting', preparing: ({ percent }) => `Orion is getting it ready, ${percent}%`, ready: () => 'Starting the download', loading: ({ percent }) => `Downloading, ${percent}%`, failed: ({ problem }) => problem || 'It did not work' };
const day = time => new Date(time).toLocaleDateString([], { day: 'numeric', month: 'long' });
const size = bytes => (bytes ? ` · ${(bytes / 1e9).toFixed(1)} GB` : '');

/** Downloads: what this person has on this device and on their others. */
export default function DownloadsPage() {
  const { allowed, state, remove } = useDownloads();
  const [problem, setProblem] = useState('');
  const drop = id => { setProblem(''); remove(id).catch(error => setProblem(error.message)); };
  return (
    <div className="page" style={{ padding: 28, maxWidth: 820 }}>
      <h1 style={{ marginTop: 0 }}>Downloads</h1>
      {!state ? <p>One moment…</p> : !allowed ? <p>Downloads are not switched on for you. Ask the person who runs Orion.</p> : (
        <>
          <p style={{ color: 'var(--text-muted)' }}>{`${state.used} of ${state.rule.most} titles on your devices, ${state.monthly} of ${state.rule.monthly} downloaded in 30 days. A title stays for two weeks after this device last saw Orion.`}</p>
          {state.titles.some(({ state: now, isHere }) => isHere && now === 'got') && <button type="button" className="btn btn-primary" onClick={() => window.OrionApp.openDownloads()} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 18 }}><Play size={16} /> Watch them</button>}
          {problem && <p role="alert" style={{ color: '#fca5a5' }}>{problem}</p>}
          {!state.titles.length && <p>Nothing yet. Open a movie or an episode and choose Download.</p>}
          {state.titles.map(title => (
            <div key={title.id} style={{ display: 'flex', gap: 14, alignItems: 'center', padding: '12px 0', borderTop: '1px solid var(--border)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{title.title}</b> <span style={{ color: 'var(--text-muted)' }}>{title.sub}</span>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{title.state === 'got' || !title.isHere ? `${title.state === 'got' ? 'On' : 'On its way to'} ${title.isHere ? 'this device' : `your ${title.deviceName}`}${title.state === 'got' ? ` until ${day(title.until)}` : ''}${size(title.size)}` : SAYS[title.state](title)}</div>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" aria-label={`Remove ${title.title} ${title.sub}`} onClick={() => drop(title.id)}><Trash2 size={14} /></button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
