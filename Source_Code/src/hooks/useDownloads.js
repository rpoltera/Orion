import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import sendJson from '../utils/sendJson';
import { thisDevice } from '../utils/playerApps';

/**
 * Titles kept on this phone or computer. Only Orion's own apps can keep them: they fetch the files and play them without
 * Orion; which ones, for whom and how long is decided here, from what the server allows.
 */
const app = window.OrionApp;
const AGAIN = 60000, BUSY = 4000;
const NAMES = { android: 'Android', iphone: 'iPhone', windows: 'Windows computer', mac: 'Mac', linux: 'Linux computer' };
const store = { state: null, watchers: new Set(), timer: null, asking: false };
const tell = state => { store.state = state; store.watchers.forEach(watcher => watcher(state)); };
const onDevice = () => { try { return JSON.parse(app.downloads()).titles || null; } catch { return null; } };        // null: the app can't say yet
const isBusy = ({ titles }) => titles.some(title => title.isHere && title.state !== 'got' && title.state !== 'failed');

/** Brings the app and the server in line with each other. */
async function match(person, state) {
  const kept = onDevice();
  if (!kept) return state;
  const here = state.titles.filter(({ isHere }) => isHere), own = kept.filter(title => title.person === person), has = id => own.find(title => title.id === id);
  let now = state;
  for (const title of here) {
    const copy = has(title.id);
    if (title.state === 'ready' && (!copy || copy.state === 'failed')) {
      app.download(JSON.stringify({ id: title.id, person, title: title.title, sub: title.sub, size: title.size, until: title.until, url: `${window.location.origin}/api/downloads/${title.id}/file`, token: window.orionGetToken(), picture: title.picture ? new URL(title.picture, window.location.origin).href : '' }));
    } else if (title.state === 'ready' && copy.state === 'done') now = await sendJson(`/downloads/${title.id}`, 'PUT');
    else if (title.state === 'got' && !copy) now = await sendJson(`/downloads/${title.id}`, 'DELETE');                                     // removed while Orion was away
  }
  app.keepDownloads(JSON.stringify({ person, titles: now.titles.filter(({ isHere }) => isHere).map(({ id, until }) => ({ id, until })) }));
  return { ...now, titles: now.titles.map(title => { const copy = title.isHere && has(title.id); return copy && copy.state === 'loading' ? { ...title, state: 'loading', percent: copy.percent } : title; }) };
}

async function look(person) {
  if (store.asking) return;
  store.asking = true;
  clearTimeout(store.timer);
  try { tell(await match(person, await sendJson('/downloads', 'GET'))); } catch { /* an older server, or away: look again later */ }
  store.asking = false;
  if (store.watchers.size) store.timer = setTimeout(() => look(person), store.state && isBusy(store.state) ? BUSY : AGAIN);
}

export const canKeep = Boolean(app?.download);

/** { allowed, state: { rule, used, monthly, titles }, of(itemId), add(itemId), remove(id) } */
export default function useDownloads() {
  const { currentUser } = useApp(), person = currentUser?.id;
  const [state, setState] = useState(store.state);
  useEffect(() => {
    if (!canKeep || !person) return undefined;
    store.watchers.add(setState);
    void look(person);
    return () => { store.watchers.delete(setState); if (!store.watchers.size) clearTimeout(store.timer); };
  }, [person]);
  const add = useCallback(async id => { await sendJson('/downloads', 'POST', { id, deviceName: NAMES[thisDevice()] || 'App' }); await look(person); }, [person]);
  const remove = useCallback(async id => { await sendJson(`/downloads/${id}`, 'DELETE'); await look(person); }, [person]);
  return { allowed: canKeep && Boolean(state?.rule.on), state, of: item => state?.titles.find(title => title.isHere && title.item === String(item)), add, remove };
}
