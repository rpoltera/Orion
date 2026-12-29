import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';

/** The signed-in viewer's watchlist, the same one the TVs show. One copy for all buttons and shelves on the page. */
const empty = { keys: [], items: [] };
const store = { list: empty, asked: false, watchers: new Set() };

const publish = list => { store.list = list; store.watchers.forEach(tell => tell(list)); };
const refresh = API => fetch(`${API}/watchlist`).then(answer => (answer.ok ? answer.json() : empty)).then(publish).catch(() => {});

export const showKey = name => `show:${name}`;

export default function useWatchlist() {
  const { API } = useApp();
  const [list, setList] = useState(store.list);

  useEffect(() => {
    store.watchers.add(setList);
    if (!store.asked) { store.asked = true; refresh(API); } else setList(store.list);
    return () => { store.watchers.delete(setList); };
  }, [API]);

  const toggle = useCallback(async key => {
    const wanted = !store.list.keys.includes(key);
    publish({ ...store.list, keys: wanted ? [key, ...store.list.keys] : store.list.keys.filter(other => other !== key) });
    await fetch(`${API}/watchlist`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, wanted }) }).catch(() => {});
    await refresh(API);
  }, [API]);

  return { items: list.items, has: key => list.keys.includes(key), toggle, refresh: useCallback(() => refresh(API), [API]) };
}
