import React, { useEffect, useState } from 'react';
import Notice from './Notice';
import sendJson from '../utils/sendJson';

/** Settings > Subtitles: the language Orion adds subtitles in, and where it gets them. */

const FIELD = { padding: '9px 12px', background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13, width: '100%', maxWidth: 420 };
const HELP = { fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 0' };
const WAYS = [
  { id: 'online', title: 'From OpenSubtitles', help: 'Made by people, for most movies and shows. Needs a free account at opensubtitles.com; you make the key there under API consumers. With your name and password you may download more each day.', fields: [
    ['onlineKey', 'API key', '', true], ['onlineName', 'User name (optional)', '', false], ['onlinePassword', 'Password (optional)', '', true]] },
  { id: 'heard', title: 'Written down from the sound', help: 'For what nobody has made subtitles for. Any speech server that works like OpenAI’s will do, also one in your own house. It takes a few minutes for a movie, so they are there the next time.', fields: [
    ['speechUrl', 'Address of the speech server', 'http://192.168.1.20:8000', false], ['speechModel', 'Model (optional)', 'whisper-1', false], ['speechKey', 'Key (optional)', '', true]] },
];
const NOTHING = { text: '', failed: false };

export default function SubtitleSettings() {
  const [known, setKnown] = useState(null);
  const [typed, setTyped] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(NOTHING);
  useEffect(() => { sendJson('/subtitle-settings', 'GET').then(setKnown).catch(error => setNotice({ text: error.message, failed: true })); }, []);
  if (!known) return <Notice notice={notice} onClose={() => setNotice(NOTHING)} />;
  const now = { ...known, ...typed };
  const type = (name, value) => setTyped(old => ({ ...old, [name]: value }));
  const run = async (work, done) => {
    setBusy(true); setNotice(NOTHING);
    try { await work(); setNotice({ text: done, failed: false }); } catch (error) { setNotice({ text: error.message, failed: true }); } finally { setBusy(false); }
  };
  const save = async more => { setKnown(await sendJson('/subtitle-settings', 'PUT', { ...now, ...more })); setTyped({}); };
  return (
    <div style={{ maxWidth: 680, display: 'grid', gap: 22 }}>
      <section>
        <h3 style={{ margin: 0, fontSize: 16 }}>Subtitles</h3>
        <p style={HELP}>Orion shows the subtitles that are in a movie or beside it (.srt). Choose a language, and it also gets them when a title has none, the moment somebody plays it. Your media folders stay as they are.</p>
        <label style={{ display: 'block', margin: '14px 0' }}>
          <span style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>Add missing subtitles in</span>
          <select value={now.language} onChange={event => type('language', event.target.value)} style={FIELD}>
            <option value="">Don’t add any</option>{known.languages.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
          </select>
        </label>
        {now.language && <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
          <input type="checkbox" checked={now.show} onChange={event => type('show', event.target.checked)} style={{ marginTop: 3 }} />
          <span><span style={{ fontSize: 14, fontWeight: 600 }}>Show them by themselves</span><span style={{ ...HELP, display: 'block' }}>For everybody, until somebody turns them off in the player. Otherwise they are only offered.</span></span>
        </label>}
      </section>
      {now.language && WAYS.map(({ id, title, help, fields }) => (
        <section key={id}>
          <h4 style={{ margin: 0, fontSize: 14 }}>{title}</h4>
          <p style={HELP}>{help}</p>
          {fields.map(([name, label, example, secret]) => (
            <label key={name} style={{ display: 'block', marginTop: 12 }}>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>{label}</span>
              <input type={secret ? 'password' : 'text'} autoComplete={secret ? 'new-password' : 'off'} value={now[name] || ''} placeholder={secret && known.saved.includes(name) ? 'Saved' : example} onChange={event => type(name, event.target.value)} style={FIELD} />
              {secret && known.saved.includes(name) && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} style={{ marginLeft: 8 }} onClick={() => run(() => save({ forget: [name] }), 'Removed.')}>Remove</button>}
            </label>
          ))}
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} style={{ marginTop: 12 }} onClick={() => run(async () => { await save(); await sendJson('/subtitle-settings/test', 'POST', { way: id }); }, 'It works.')}>Save and try it</button>
        </section>
      ))}
      <div><button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(save, 'Saved.')}>{busy ? 'One moment…' : 'Save'}</button></div>
      <Notice notice={notice} onClose={() => setNotice(NOTHING)} />
    </div>
  );
}
