import React from 'react';
import './NowBar.css';

/** How far the show on now is. */
export default function NowBar({ start, end, now = Date.now() }) {
  if (!start || !end) return null;
  const done = Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
  return <div className="orion-now-bar"><div style={{ width: `${done}%` }} /></div>;
}
