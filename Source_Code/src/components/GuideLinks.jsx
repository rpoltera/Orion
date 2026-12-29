import React, { useState } from 'react';
import Notice from './Notice';
import useOrionList from '../hooks/useOrionList';

const field = { flex: 1, minWidth: 220, padding: '9px 12px', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13 };
const muted = { fontSize: 12, color: 'var(--text-muted)' };
const stateOf = ({ at, problem, programs, channels }) => problem || (at ? `${programs.toLocaleString()} shows for ${channels.toLocaleString()} of your channels · ${new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : 'Getting it…');

/** For admins: the links the guide of the IPTV channels comes from. */
export default function GuideLinks() {
  const { state, change, busy, notice, closeNotice } = useOrionList('/iptv/guide/links', 5000);
  const [url, setUrl] = useState('');
  const add = async event => { event.preventDefault(); if (await change('/iptv/guide/links', 'POST', { url: url.trim() })) setUrl(''); };
  return (
    <div style={{ display: 'grid', gap: 10, margin: '0 48px 20px', padding: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
      <strong style={{ fontSize: 14 }}>Where the guide comes from</strong>
      <span style={muted}>Paste the guide link (XMLTV) your provider gives you. Channels are matched by their guide number or their name, twice a day.</span>
      {(state?.links || []).map(link => (
        <div key={link.url} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{link.url}</div>
            <div style={{ ...muted, ...(link.problem && { color: '#ef4444' }) }}>{stateOf(link)}</div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => change('/iptv/guide/links', 'DELETE', { url: link.url })}>Remove</button>
        </div>
      ))}
      <form onSubmit={add} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <input type="url" required aria-label="Guide link" placeholder="https://example.com/guide.xml.gz" value={url} onChange={event => setUrl(event.target.value)} style={field} />
        <button className="btn btn-primary btn-sm" disabled={busy}>Add</button>
        {state?.links.length > 0 && <button type="button" className="btn btn-secondary btn-sm" disabled={busy || state.busy} onClick={() => change('/iptv/guide/refresh', 'POST', {})}>{state.busy ? 'Getting it…' : 'Get it again now'}</button>}
      </form>
      <Notice notice={notice} onClose={closeNotice} />
    </div>
  );
}
