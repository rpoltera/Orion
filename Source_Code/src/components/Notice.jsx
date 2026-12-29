import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

const GOES_AFTER = 6000;      // ms; a failure stays until it is closed or the next action

/** The answer to the last action, pinned to the bottom of the screen so it is in view wherever the button was. */
export default function Notice({ notice, onClose }) {
  const { text, failed } = notice;
  useEffect(() => {
    if (!text || failed) return undefined;
    const timer = setTimeout(onClose, GOES_AFTER);
    return () => clearTimeout(timer);
  }, [text, failed, onClose]);

  if (!text) return null;
  // Straight into the body: inside a page that slides in, 'fixed' would mean fixed to that page.
  return createPortal((
    <div role={failed ? 'alert' : 'status'} style={{
      position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 1000, width: 'max-content', maxWidth: 'min(520px, calc(100vw - 32px))',
      display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px', borderRadius: 10, fontSize: 14, fontWeight: 600, color: 'white',
      background: failed ? '#b91c1c' : '#047857', boxShadow: '0 8px 30px rgba(0,0,0,0.5)',
    }}>
      <span>{text}</span>
      <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', color: 'white', fontSize: 18, lineHeight: 1, cursor: 'pointer', padding: 4 }}>×</button>
    </div>
  ), document.body);
}
