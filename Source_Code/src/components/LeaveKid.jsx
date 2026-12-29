import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import sendJson from '../utils/sendJson';

/** "Switch user" for everybody. On a kid's profile it first asks the PIN from Bedtimes & limits, if there is one. */
export default function LeaveKid({ onLeave, ...button }) {
  const [asking, setAsking] = useState(false);
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState('');
  const press = async () => {
    try { if ((await sendJson('/watch-time', 'GET')).pin) { setPin(''); setWrong(''); setAsking(true); return; } } catch { /* an older server knows no PIN */ }
    onLeave();
  };
  const check = async event => {
    event.preventDefault();
    try { await sendJson('/watch-time/pin', 'POST', { pin }); setAsking(false); onLeave(); } catch (error) { setPin(''); setWrong(error.message); }
  };
  return <>
    <button type="button" {...button} onClick={press} title="Switch user">⇄</button>
    {asking && createPortal(
      <div className="watch-over" role="dialog" aria-label="PIN">
        <form className="watch-pin" onSubmit={check}>
          <p>Enter the PIN to leave this profile.</p>
          <input className="search-input" type="password" inputMode="numeric" autoComplete="off" autoFocus aria-label="PIN" value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, '').slice(0, 8))} />
          {wrong && <p role="alert">{wrong}</p>}
          <p className="watch-pin-buttons"><button className="btn btn-primary btn-sm" disabled={pin.length < 4}>OK</button><button type="button" className="btn btn-secondary btn-sm" onClick={() => setAsking(false)}>Cancel</button></p>
        </form>
      </div>, document.body)}
  </>;
}
