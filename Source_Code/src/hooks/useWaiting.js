import { useEffect, useState } from 'react';
import sendJson from '../utils/sendJson';

const AGAIN = 60000;
const SOURCES = ['/requests', '/sign-in-safety'];

/** How many things wait for an admin: unanswered requests and sign-ins on new devices. */
export default function useWaiting(isOn, page) {
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (!isOn) { setWaiting(0); return undefined; }
    let gone = false;
    const load = async () => {
      const counts = await Promise.all(SOURCES.map(path => sendJson(path, 'GET').then(answer => answer.waiting || 0).catch(() => 0)));
      if (!gone) setWaiting(counts.reduce((sum, count) => sum + count, 0));
    };
    load();
    const timer = setInterval(load, AGAIN);
    return () => { gone = true; clearInterval(timer); };
  }, [isOn, page]);          // also after a visit to the page where they are answered
  return waiting;
}
