import React, { useEffect, useState } from 'react';
import OrionSplash from './OrionSplash';
import { learnSite } from '../utils/site';

const FIRST_WAIT = 4000;      // ms one check may take; a slow line gets longer each time
const LONGEST_WAIT = 20000;
const PAUSE = 700;            // ms between checks
const EXPLAIN_AFTER = 3;      // failed checks before the screen says what is wrong

/** Any answer from Orion counts, also "please sign in". Only silence and gateway errors do not. */
async function serverAnswers(wait) {
  const controller = new AbortController();      // AbortSignal.timeout is missing on TVs and older tablets
  const timer = setTimeout(() => controller.abort(), wait);
  try {
    const response = await fetch(`${window.location.origin}/api/health`, { signal: controller.signal, cache: 'no-store' });
    if (response.status >= 500) return false;
    learnSite(response);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Holds the app back until the server is there, so nothing starts with an empty library. */
export default function ServerGate({ children }) {
  const [ready, setReady] = useState(false);
  const [failures, setFailures] = useState(0);

  useEffect(() => {
    let timer;
    let cancelled = false;
    const check = async wait => {
      const answered = await serverAnswers(wait);
      if (cancelled) return;
      if (answered) { setReady(true); return; }
      setFailures(count => count + 1);
      timer = setTimeout(() => check(Math.min(wait * 1.5, LONGEST_WAIT)), PAUSE);
    };
    check(FIRST_WAIT);
    return () => { cancelled = true; clearTimeout(timer); };
  }, []);

  if (ready) return children;
  const status = failures < EXPLAIN_AFTER ? 'Connecting to your server' : 'Your server is not answering. Still trying…';
  return <OrionSplash status={status} />;
}
