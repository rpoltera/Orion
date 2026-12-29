import { useCallback, useEffect, useRef, useState } from 'react';

const SECTION = 'orion_section_after_update';
const ASK_AT_MOST_EVERY = 60 * 1000, ASK_WHILE_OPEN = 5 * 60 * 1000;
const PAGE_CODE = /\/static\/js\/main\.[\w]+\.js/;

/** The page to open after an update brought a new version of Orion, once. */
export function sectionAfterUpdate() {
  const section = sessionStorage.getItem(SECTION);
  sessionStorage.removeItem(SECTION);
  return section;
}

const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');

/** Whether the server has another version than the one this page runs. */
async function isOutdated() {
  const running = [...document.scripts].map(({ src }) => src.match(PAGE_CODE)?.[0]).find(Boolean);
  if (!running) return false;
  const page = await fetch('/index.html', { cache: 'no-store' }).then(answer => (answer.ok ? answer.text() : ''));
  const newest = page.match(PAGE_CODE)?.[0];
  return Boolean(newest) && newest !== running;
}

/**
 * A page that stays open for days would stay old. It takes the new version when somebody moves to another page or comes back
 * to it, never while something plays. Somebody who stays on one page is told: gives { outdated, reload }.
 */
export default function useFreshVersion(section, busy) {
  const [outdated, setOutdated] = useState(false);
  const now = useRef({ section, busy, asked: Date.now() });
  Object.assign(now.current, { section, busy });

  const reload = useCallback(() => {
    sessionStorage.setItem(SECTION, now.current.section);
    window.location.reload();
  }, []);

  useEffect(() => {
    const look = async ({ staying = false } = {}) => {
      const state = now.current;
      if (state.busy || document.hidden || Date.now() - state.asked < ASK_AT_MOST_EVERY) return;
      state.asked = Date.now();
      try {
        if (!(await isOutdated())) return;
        if (staying || now.current.busy || typing()) setOutdated(true);
        else reload();
      } catch { /* the next time will ask again */ }
    };
    const back = () => look();
    look();
    document.addEventListener('visibilitychange', back);
    const timer = setInterval(() => look({ staying: true }), ASK_WHILE_OPEN);
    return () => { document.removeEventListener('visibilitychange', back); clearInterval(timer); };
  }, [section, reload]);

  return { outdated, reload };
}
