import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic } from 'lucide-react';
import { useAssistant } from '../hooks/useAssistant';

// Same-origin proxy — the hub key lives on the server, never in the browser.
const ORION = `${window.location.origin}/api`;
const API = `${ORION}/assistant`;

// Stable per-device conversation id (room thread), like the Roku/webOS device_id.
function conversationId() {
  try {
    let id = localStorage.getItem('orion_assistant_cid');
    if (!id) {
      id = 'orion-web-' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('orion_assistant_cid', id);
    }
    return id;
  } catch (_) {
    return 'orion-web';
  }
}

const READY = 'Press the mic button on your remote and speak';

// webOS does not expose the raw microphone to third-party apps, but the Magic
// Remote's voice button transcribes speech into the focused text field (LG does
// the speech-to-text). So we keep the input focused, let the remote fill it,
// then POST the text to the same-origin proxy, show the reply, and play the
// spoken reply. Typing + Enter works too (keyboard / pointer fallback).
export default function AssistantPage() {
  const { name } = useAssistant(ORION);
  const [status, setStatus] = useState(READY);
  const [heard, setHeard] = useState('');
  const [reply, setReply] = useState('');
  const busyRef = useRef(false);
  const inputRef = useRef(null);
  const audioRef = useRef(null);
  const debounceRef = useRef(null);
  const cidRef = useRef(conversationId());

  const focusInput = useCallback(() => {
    const el = inputRef.current;
    if (el) el.focus();
  }, []);

  useEffect(() => {
    focusInput();
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [focusInput]);

  const speak = useCallback(async (text) => {
    if (!text) return;
    try {
      const r = await fetch(`${API}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      });
      if (!r.ok) return;
      const blob = await r.blob();
      const el = audioRef.current;
      if (el) {
        el.src = URL.createObjectURL(blob);
        el.play().catch(() => {});
      }
    } catch (_) { /* speech is best-effort; the text reply is already shown */ }
  }, []);

  const ask = useCallback(async (text) => {
    const q = (text || '').trim();
    if (!q || busyRef.current) return;
    busyRef.current = true;
    setHeard(q);
    setReply('');
    setStatus('Thinking...');
    try {
      const r = await fetch(`${API}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: q, conversation_id: cidRef.current })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setStatus(data && data.error ? data.error : `The assistant had a problem (${r.status})`);
        return;
      }
      const answer = ((data && data.reply) || '').trim() || 'Okay.';
      setReply(answer);
      setStatus(READY);
      speak(answer);
    } catch (_) {
      setStatus('Could not reach the assistant. Check its address in Settings > AI.');
    } finally {
      busyRef.current = false;
      focusInput();
    }
  }, [speak, focusInput]);

  // The Magic Remote fills the input in one burst; send once it settles.
  const onInput = useCallback((e) => {
    const el = e.target;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!el.value.trim()) return;
    debounceRef.current = setTimeout(() => {
      const t = el.value.trim();
      el.value = '';
      ask(t);
    }, 900);
  }, [ask]);

  const onKeyDown = useCallback((e) => {
    if (e.key === 'Enter' || e.keyCode === 13) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      const t = e.target.value.trim();
      e.target.value = '';
      if (t) ask(t);
    }
  }, [ask]);

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', textAlign: 'center', padding: '0 8%', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 18 }}>
        <Mic size={40} color="var(--accent)" />
        <h1 style={{ fontSize: 48, fontWeight: 900, margin: 0, letterSpacing: 1, color: 'var(--text-primary)' }}>
          {name}
        </h1>
      </div>
      <div style={{ fontSize: 20, color: 'var(--text-muted)', marginBottom: 24, minHeight: 28 }}>{status}</div>
      <input
        ref={inputRef}
        className="assistant-input"
        type="text"
        autoComplete="off"
        aria-label={`Talk to ${name}`}
        placeholder="Press the mic button on your remote and speak -- or type and press Enter"
        onInput={onInput}
        onKeyDown={onKeyDown}
        onBlur={focusInput}
        style={{ width: '70%', maxWidth: 900, fontSize: 22, padding: '16px 20px', borderRadius: 12,
          border: '2px solid var(--border)', background: 'var(--bg-tertiary)', color: 'var(--text-primary)',
          textAlign: 'center', outline: 'none' }}
      />
      {heard && <div style={{ fontSize: 20, color: 'var(--accent)', marginTop: 28 }}>"{heard}"</div>}
      {reply && (
        <div style={{ fontSize: 28, color: 'var(--text-primary)', marginTop: 16, maxWidth: '82%', lineHeight: 1.4 }}>
          {reply}
        </div>
      )}
      <audio ref={audioRef} />
    </div>
  );
}
