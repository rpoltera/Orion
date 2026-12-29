const ONLINE_PATIENCE = 9000;
const REFUSED_FOR = 10 * 60 * 1000;      // a source that turned Orion away is left alone for this long
let refusedUntil = 0;

export const onlineRefused = () => Date.now() < refusedUntil;
export const noteRefusal = () => { refusedUntil = Date.now() + REFUSED_FOR; };

async function ask(address, signal) {
  const response = await fetch(address, { signal });
  return response.ok ? response.json() : null;
}

/** Scenes from random places in the movie, as a playlist. */
export async function movieScenes(api, movieId, signal) {
  return (await ask(`${api}/roku/scenes/${encodeURIComponent(movieId)}`, signal))?.url || null;
}

/** A trailer from outside, once the server really has it. find: resolves to its address, or null. */
export async function reachable(api, find, signal) {
  if (onlineRefused()) return null;
  const url = await find();
  if (!url) return null;
  const patience = new AbortController(), stop = () => patience.abort();
  const timer = setTimeout(stop, ONLINE_PATIENCE);
  signal?.addEventListener('abort', stop);
  try {
    if (await ask(`${new URL(url, new URL(api, window.location.href))}&prepare=1`, patience.signal)) return url;
  } catch { signal?.throwIfAborted(); } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
  noteRefusal();
  return null;
}

const onlineTrailer = (api, movieId, signal) =>
  reachable(api, async () => (await ask(`${api}/home-trailer/${encodeURIComponent(movieId)}`, signal))?.url, signal);

/** What plays for a movie on every page: its saved trailer, else one from outside, else scenes from the movie itself. */
export async function movieTrailer(api, movieId, signal) {
  const saved = await ask(`${api}/trailers/${encodeURIComponent(movieId)}`, signal);
  return saved?.trailers?.[0]?.url || await onlineTrailer(api, movieId, signal) || movieScenes(api, movieId, signal);
}
