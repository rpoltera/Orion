import { useCallback, useEffect, useMemo, useState } from 'react';
import { collectionFolders, loadCollectionItems } from '../utils/collectionFolders';

const NOTHING = { collection: null, items: [], loading: false };
const same = items => items;

/** Folders of collections, the collections in one, and the titles of one collection. prepare(items) makes cards of titles. */
export default function useCollectionBrowser({ API, collections, prepare = same }) {
  const [folderId, setFolderId] = useState(null);
  const [opened, setOpened] = useState(NOTHING);
  const [sample, setSample] = useState(NOTHING);            // a collection of the folder on screen, for the banner
  const folders = useMemo(() => collectionFolders(collections), [collections]);
  const folder = folders.find(({ id }) => id === folderId) || null;

  const open = useCallback(async collection => {
    setOpened({ collection, items: [], loading: true });
    const items = await loadCollectionItems(API, collection).catch(() => []);
    setOpened(now => (now.collection === collection ? { collection, items, loading: false } : now));
  }, [API]);
  const close = useCallback(() => setOpened(NOTHING), []);
  const reset = useCallback(() => { setOpened(NOTHING); setFolderId(null); }, []);

  useEffect(() => {
    setSample(NOTHING);
    if (!folder?.items.length) return undefined;
    let current = true;
    const collection = folder.items[Math.floor(Math.random() * folder.items.length)];
    loadCollectionItems(API, collection).then(items => { if (current) setSample({ collection, items, loading: false }); }).catch(() => {});
    return () => { current = false; };
  }, [API, folder]);

  const shown = opened.collection ? opened : sample;
  const items = useMemo(() => prepare(opened.items), [prepare, opened.items]);
  const featured = useMemo(() => prepare(shown.items), [prepare, shown.items]);
  return { folders, folder, openFolder: setFolderId, collection: opened.collection, items, loading: opened.loading, open, close, reset,
    /** For the banner: titles of the collection that is open, or of one in this folder. */
    featured, featuredName: shown.collection?.name || '', viewKey: shown.collection ? `collection:${shown.collection.id}` : '' };
}
