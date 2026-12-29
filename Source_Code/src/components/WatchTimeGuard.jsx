import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import useWatchTime from '../hooks/useWatchTime';
import WatchScreen from './WatchScreen';
import './WatchTimes.css';

/** Ends the player when the watch time of this browser or user is over, and shows the screen the admin chose until it may play again. */
export default function WatchTimeGuard() {
  const { playerOpen, closePlayer, API } = useApp();
  const [screen, setScreen] = useState(null);
  const onClosed = useCallback(state => setScreen(state.screen || { title: 'Watch time', text: state.message, picture: '/watch-screens/night.jpg' }), []);
  const onOpen = useCallback(() => setScreen(null), []);
  // Nothing plays behind the screen, also what was still on its way when it came.
  useEffect(() => { if (screen && playerOpen) closePlayer(); }, [screen, playerOpen, closePlayer]);
  const warning = useWatchTime(playerOpen || Boolean(screen), API, onClosed, onOpen);

  if (screen) return (
    <div role="alertdialog" aria-label="Watch time" onKeyDown={event => event.key === 'Escape' && setScreen(null)}>
      <WatchScreen screen={screen}><div><button autoFocus className="btn btn-primary" onClick={() => setScreen(null)}>OK</button></div></WatchScreen>
    </div>
  );
  return warning ? <div className="watch-warning" role="status">🌙 {warning}</div> : null;
}
