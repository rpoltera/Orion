import { useEffect, useState } from 'react';

const ASK_EVERY = 30000;
const WARN_AT = [10, 5, 1];

/** While something plays, or while it may not: asks Orion. Answers a warning to show; calls onClosed with Orion's answer when the time is over, onOpen while it is not. */
export default function useWatchTime(asking, api, onClosed, onOpen) {
  const [warning, setWarning] = useState('');
  useEffect(() => {
    if (!asking || !api) return undefined;
    let alive = true, hide; const told = new Set();
    const ask = async () => {
      try {
        const state = await fetch(`${api}/watch-time`).then(answer => (answer.ok ? answer.json() : null));
        if (!alive || !state) return;
        if (!state.open) { onClosed(state); return; }
        onOpen();
        const mark = state.minutesLeft && [...WARN_AT].reverse().find(minutes => state.minutesLeft <= minutes);
        if (!mark || told.has(mark)) return;
        told.add(mark); setWarning(state.message); clearTimeout(hide); hide = setTimeout(() => setWarning(''), 8000);
      } catch { /* no answer says nothing about the time */ }
    };
    ask();
    const timer = setInterval(ask, ASK_EVERY);
    return () => { alive = false; clearInterval(timer); clearTimeout(hide); setWarning(''); };
  }, [asking, api, onClosed, onOpen]);
  return warning;
}
