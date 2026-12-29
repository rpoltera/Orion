import { lazy } from 'react';

const TRIED = 'orion_page_reloaded';
const AGAIN_AFTER = 60 * 1000;

/** A page of the old version asks for a file that an update took away: the whole page is loaded again, once. */
function startOver(problem) {
  if (Date.now() - Number(sessionStorage.getItem(TRIED) || 0) < AGAIN_AFTER) throw problem;
  sessionStorage.setItem(TRIED, String(Date.now()));
  window.location.reload();
  return new Promise(() => {});
}

/** A page whose code is fetched when it is first opened. preload() fetches it before that. name: for a file with several pages. */
export default function lazyPage(load, name = 'default') {
  const page = lazy(() => load().then(file => ({ default: file[name] })).catch(startOver));
  page.preload = () => load().catch(() => {});
  return page;
}

/** Fetches pages one after the other once the browser has nothing better to do. */
export function preloadPages(pages, wait = 4000) {
  let stopped = false;
  const timer = setTimeout(async () => { for (const page of pages) if (!stopped) await page.preload(); }, wait);
  return () => { stopped = true; clearTimeout(timer); };
}
