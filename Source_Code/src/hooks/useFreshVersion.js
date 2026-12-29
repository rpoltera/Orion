import { useEffect, useRef } from 'react';

const SECTION = 'orion_section_after_update';
const ASK_AT_MOST_EVERY = 60 * 1000;
const PAGE_CODE = /\/static\/js\/main\.[\w]+\.js/;

/** The page to open after an update brought a new version of Orion, once. */
export function sectionAfterUpdate() {
  const section = sessionStorage.getItem(SECTION);
  sessionStorage.removeItem(SECTION);
  return section;
}

const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');

/** A page that stays open for days would stay old. It takes the new version when somebody moves to another page or comes back to it, never while something plays. */
export default function useFreshVersion(section, busy) {
  const now = useRef({ section, busy, asked: Date.now() });
  Object.assign(now.current, { section, busy });
  useEffect(() => {
    const look = async () => {
      const state = now.current;
      const running = [...document.scripts].map(({ src }) => src.match(PAGE_CODE)?.[0]).find(Boolean);
      if (!running || state.busy || document.hidden || Date.now() - state.asked < ASK_AT_MOST_EVERY) return;
      state.asked = Date.now();
      try {
        const newest = (await fetch('/index.html', { cache: 'no-store' }).then(answer => (answer.ok ? answer.text() : ''))).match(PAGE_CODE)?.[0];
        if (!newest || newest === running || now.current.busy || typing()) return;
        sessionStorage.setItem(SECTION, now.current.section);
        window.location.reload();
      } catch { /* the next page will ask again */ }
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [section]);
}
