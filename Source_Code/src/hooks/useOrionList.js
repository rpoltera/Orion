import { useCallback, useEffect, useState } from 'react';
import sendJson from '../utils/sendJson';

const NOTHING = { text: '', failed: false };

/** Something Orion keeps, such as the requests, with the changes made to it: every change answers the whole new state. again: milliseconds between looks. */
export default function useOrionList(path, again = 30000) {
  const [state, setState] = useState(null);
  const [notice, setNotice] = useState(NOTHING);
  const [busy, setBusy] = useState(false);
  const closeNotice = useCallback(() => setNotice(NOTHING), []);
  useEffect(() => {
    const load = () => sendJson(path, 'GET').then(setState).catch(error => setNotice({ text: error.message, failed: true }));
    load();
    const timer = setInterval(load, again);
    return () => clearInterval(timer);
  }, [path, again]);
  /** Answers what Orion said, or null when it said no. */
  const change = useCallback(async (address, method, body, done = '') => {
    setBusy(true); setNotice(NOTHING);
    try { const answer = await sendJson(address, method, body); setState(answer); setNotice({ text: done, failed: false }); return answer; }
    catch (error) { setNotice({ text: error.message, failed: true }); return null; }
    finally { setBusy(false); }
  }, []);
  return { state, change, busy, notice, closeNotice };
}
