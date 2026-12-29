import React, { useEffect, useState } from 'react';

const CARD = { background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: 20, marginBottom: 16, maxWidth: 720, boxSizing: 'border-box' };
const INPUT = { width: '100%', padding: '8px 12px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13, outline: 'none', boxSizing: 'border-box' };
const FIELDS = [
  { key: 'name', label: 'Name', hint: 'What it is called in the menu.', placeholder: 'AI Assistant' },
  { key: 'url', label: 'Address', hint: 'The assistant server on your network. Leave empty to hide the assistant.', placeholder: 'http://192.168.0.x:8090' },
  { key: 'key', label: 'Key', hint: 'Kept on the Orion server and never shown again.', type: 'password' },
];

/** Settings > AI: the voice assistant people can talk to from Orion's menu. */
export default function AssistantSettings({ API }) {
  const [settings, setSettings] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    fetch(`${API}/assistant/config`).then(answer => answer.json())
      .then(found => setSettings({ name: found.name || '', url: found.url || '', key: '', hasKey: found.hasKey }))
      .catch(() => setMessage('Could not load the assistant settings.'));
  }, [API]);

  const save = async () => {
    const { name, url, key } = settings;
    const answer = await fetch(`${API}/assistant/config`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, url, ...(key && { key }) }),
    }).then(async reply => ({ ok: reply.ok, ...(await reply.json()) })).catch(() => ({ ok: false, error: 'Orion did not answer.' }));
    setMessage(answer.ok ? 'Saved.' : answer.error);
    if (!answer.ok) return;
    setSettings(now => ({ ...now, key: '', hasKey: answer.hasKey }));
    window.dispatchEvent(new Event('orion-assistant'));
  };

  return (
    <div style={CARD}>
      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 16 }}>🎙️ Voice Assistant</div>
      {settings && FIELDS.map(({ key, label, hint, placeholder, type = 'text' }) => (
        <div key={key} style={{ marginBottom: 12 }}>
          <label htmlFor={`assistant-${key}`} style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6, display: 'block' }}>{label}</label>
          <input id={`assistant-${key}`} type={type} style={INPUT} value={settings[key]} autoComplete="off"
            placeholder={key === 'key' && settings.hasKey ? 'Saved. Type a new one to change it.' : placeholder}
            onChange={event => { const { value } = event.target; setSettings(now => ({ ...now, [key]: value })); setMessage(''); }} />
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 5 }}>{hint}</div>
        </div>
      ))}
      {settings && <button onClick={save} style={{ padding: '8px 16px', borderRadius: 'var(--radius)', border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, background: 'var(--accent)', color: 'white' }}>Save</button>}
      {message && <span role="status" style={{ marginLeft: 12, fontSize: 13, color: 'var(--text-secondary)' }}>{message}</span>}
    </div>
  );
}
