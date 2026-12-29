import React, { useMemo, useState } from 'react';
import { X, FolderOpen } from 'lucide-react';
import { readStreamList, readTextFile, toPlaylist } from '../utils/streamList';

const EXAMPLE = `Local News, http://example.com/news.m3u8
Weather, http://example.com/weather.m3u8, Local
http://example.com/another-stream.m3u8

or a spreadsheet saved as CSV:
name,url,group,logo`;
const SHOWN = 6;
const field = { width: '100%', padding: '9px 12px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13, outline: 'none', boxSizing: 'border-box' };
const many = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Many streams at once, pasted or from a text, CSV or M3U file. Shows what it found before anything is added. */
export default function StreamListPanel({ known = [], onAdd, onClose }) {
  const [text, setText] = useState('');
  const [group, setGroup] = useState('');
  const [busy, setBusy] = useState(false);
  const { kind, entries: all, skipped } = useMemo(() => readStreamList(text), [text]);
  const have = useMemo(() => new Set(known), [known]);
  const entries = all.filter(e => !have.has(e.url));
  const streams = entries.filter(e => !e.isPlaylist); const playlists = entries.filter(e => e.isPlaylist);
  const found = [streams.length && many(streams.length, 'stream'), playlists.length && many(playlists.length, 'playlist')].filter(Boolean).join(' and ');

  const pick = async e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) setText(await readTextFile(file)); };
  const add = async () => {
    setBusy(true);
    try {
      if (streams.length) await onAdd({ text: toPlaylist(text, group.trim()) });
      for (const playlist of playlists) await onAdd({ url: playlist.url });
      onClose();
    } finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Add your own streams" onClick={onClose} onKeyDown={e => e.key === 'Escape' && onClose()}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(680px, 100%)', maxHeight: '90vh', overflowY: 'auto', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: 24, display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: 18 }}>Add your own streams</h3>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={18} /></button>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>Paste a list, or choose a text, CSV or M3U file. One stream on each line. A link to a whole playlist (.m3u) works too.</p>
        <textarea autoFocus aria-label="Your list" value={text} onChange={e => setText(e.target.value)} placeholder={EXAMPLE} rows={9} spellCheck={false}
          style={{ ...field, fontFamily: 'monospace', fontSize: 12, resize: 'vertical' }} />
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
            <FolderOpen size={14} /> Choose a file
            <input type="file" accept=".txt,.csv,.tsv,.m3u,.m3u8,text/plain,text/csv" style={{ display: 'none' }} onChange={pick} />
          </label>
          {kind !== 'playlist' && <input aria-label="Group" value={group} onChange={e => setGroup(e.target.value)} placeholder="Group for streams without one (optional)" style={{ ...field, flex: 1, width: 'auto', minWidth: 200 }} />}
        </div>
        {text.trim() && (
          <div aria-live="polite" style={{ fontSize: 13, display: 'grid', gap: 4 }}>
            <strong>{found ? `Found ${found}` : all.length ? 'Everything in this list is already in Orion' : 'No stream addresses found yet'}</strong>
            {entries.slice(0, SHOWN).map((e, i) => (
              <div key={i} style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                <span style={{ color: 'var(--text-primary)' }}>{e.name}</span>{(e.group || group) && ` · ${e.group || group}`} · {e.isPlaylist ? 'playlist' : e.url}
              </div>
            ))}
            {entries.length > SHOWN && <div style={{ color: 'var(--text-muted)' }}>and {entries.length - SHOWN} more</div>}
            {found && all.length > entries.length && <div style={{ color: 'var(--text-muted)' }}>{many(all.length - entries.length, 'stream')} already in Orion will be left out</div>}
            {skipped.length > 0 && <div style={{ color: '#fbbf24' }}>{many(skipped.length, 'line')} without a stream address will be left out: line {skipped.slice(0, 8).join(', ')}{skipped.length > 8 ? '…' : ''}</div>}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary btn-sm" onClick={add} disabled={busy || !entries.length}>{busy ? 'Adding…' : found ? `Add ${found}` : 'Add'}</button>
        </div>
      </div>
    </div>
  );
}
