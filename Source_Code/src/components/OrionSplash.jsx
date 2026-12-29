import React from 'react';
import './OrionSplash.css';

export default function OrionSplash({ status = 'Loading your library', leaving = false }) {
  return (
    <div className={`orion-splash${leaving ? ' is-leaving' : ''}`} role="status">
      <div className="orion-splash__art" style={{ backgroundImage: `url(${process.env.PUBLIC_URL}/orion-splash.jpg)` }} />
      <div className="orion-splash__veil" />
      <div className="orion-splash__name">ORION</div>
      <div className="orion-splash__bar"><i /></div>
      <div className="orion-splash__status">{status}</div>
    </div>
  );
}
