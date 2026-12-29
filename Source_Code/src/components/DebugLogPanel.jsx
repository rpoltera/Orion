import React, { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Trash } from 'lucide-react';

const REFRESH_EVERY = 3000;
const COLORS = [[/error/i, '#f87171'], [/warning|disconnected/i, '#fbbf24'], [/→ done/, '#34d399'], [/stream/i, '#60a5fa']];
const colorOf = line => (COLORS.find(([pattern]) => pattern.test(line)) || [null, 'var(--text-secondary)'])[1];
const button = { fontSize: 12, gap: 6 };

/** Settings > Debug: switch the log on, do what goes wrong, and watch it appear. */
export default function DebugLogPanel({ API }) {
  const [enabled, setEnabled] = useState(false);
  const [lines, setLines] = useState([]);
  const [problem, setProblem] = useState('');

  const refresh = useCallback(() => fetch(`${API}/debug/log`).then(r => r.json()).then(d => setLines(d.log || [])).catch(() => {}), [API]);
  useEffect(() => {
    fetch(`${API}/debug`).then(r => r.json()).then(d => setEnabled(!!d.enabled)).catch(() => {});
    refresh();
  }, [API, refresh]);
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(refresh, REFRESH_EVERY);
    return () => clearInterval(timer);
  }, [enabled, refresh]);

  const change = async (address, method) => {
    const answer = await fetch(`${API}${address}`, { method }).catch(() => null);
    const body = await answer?.json().catch(() => ({}));
    setProblem(answer?.ok ? '' : body?.error || 'Orion did not answer.');
    return answer?.ok ? body : null;
  };
  const toggle = async () => { const done = await change('/debug/toggle', 'POST'); if (done) setEnabled(!!done.enabled); };
  const clear = async () => { if (await change('/debug/log', 'DELETE')) setLines([]); };

  return (
    <div style={{ maxWidth: 720 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 24 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>Debug Logging</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>Shows what Orion did and what went wrong</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn btn-secondary" style={button} onClick={refresh}><RefreshCw size={13} /> Refresh</button>
          <a className="btn btn-secondary" style={button} href={`${API}/debug/log?format=txt`} download="orion-debug.txt"><Download size={13} /> Download Log</a>
          <button className="btn btn-secondary" style={{ ...button, color: '#ef4444' }} onClick={clear}><Trash size={13} /> Clear</button>
        </div>
      </div>

      <div className="settings-row" style={{ marginBottom: 24 }}>
        <div>
          <div className="settings-label">Enable Debug Logging</div>
          <div className="settings-desc">Users, sign-ins, settings, playback, and every error. Passwords and keys are left out. Turns off when Orion restarts.</div>
        </div>
        <button type="button" role="switch" aria-checked={enabled} aria-label="Enable Debug Logging" onClick={toggle}
          style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}>
          <span style={{ width: 44, height: 24, borderRadius: 12, background: enabled ? 'var(--accent)' : 'rgba(255,255,255,0.15)', position: 'relative', transition: 'background 0.2s', flexShrink: 0 }}>
            <span style={{ position: 'absolute', top: 2, left: enabled ? 22 : 2, width: 20, height: 20, borderRadius: '50%', background: 'white', transition: 'left 0.2s' }} />
          </span>
          <span style={{ fontSize: 13, color: enabled ? 'var(--accent)' : 'var(--text-muted)' }}>{enabled ? 'ON' : 'OFF'}</span>
        </button>
      </div>
      {problem && <div role="alert" style={{ color: '#f87171', fontSize: 13, marginBottom: 12 }}>{problem}</div>}

      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
        <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--border)', fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>LOG OUTPUT — {lines.length} entries, newest first</div>
        <div style={{ height: 380, overflowY: 'auto', padding: '10px 16px', fontFamily: 'monospace', fontSize: 11.5 }}>
          {lines.length === 0
            ? <div style={{ color: 'var(--text-muted)', padding: '20px 0', textAlign: 'center' }}>{enabled ? 'Nothing yet. Do the thing that goes wrong, in any tab.' : 'Turn on debug logging above, then do the thing that goes wrong.'}</div>
            : [...lines].reverse().map((line, i) => <div key={i} style={{ marginBottom: 3, color: colorOf(line), wordBreak: 'break-word' }}>{line}</div>)}
        </div>
      </div>
    </div>
  );
}
