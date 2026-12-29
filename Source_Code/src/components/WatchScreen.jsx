import React from 'react';
import './WatchScreen.css';

/** What is shown when the watch time is over. small: as a preview on the settings page. */
export default function WatchScreen({ screen, small = false, children }) {
  return (
    <div className={`watch-screen${small ? ' is-small' : ''}`} style={{ backgroundImage: `url("${screen.picture}")` }}>
      <div className="watch-screen-words">
        {screen.title && <h2>{screen.title}</h2>}
        {screen.text && <p>{screen.text}</p>}
        {screen.again && <small>{screen.again}</small>}
        {children}
      </div>
    </div>
  );
}
