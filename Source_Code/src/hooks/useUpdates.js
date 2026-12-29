import { useCallback, useEffect, useState } from 'react';
import sendJson from '../utils/sendJson';

const AGAIN = 6 * 3600e3;

/** What this Orion knows about newer versions. isOn: only administrators may ask. */
export default function useUpdates(isOn = true) {
  const [news, setNews] = useState(null);
  const [failure, setFailure] = useState('');
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (!isOn) { setNews(null); return undefined; }
    const load = () => sendJson('/updates', 'GET').then(setNews).catch(error => setFailure(error.message));
    load();
    const timer = setInterval(load, AGAIN);
    return () => clearInterval(timer);
  }, [isOn]);
  const check = useCallback(async () => {
    setChecking(true); setFailure('');
    try { setNews(await sendJson('/updates/check')); } catch (error) { setFailure(error.message); }
    setChecking(false);
  }, []);
  return { news, failure, checking, check };
}
