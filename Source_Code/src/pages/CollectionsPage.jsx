import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Zap } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import MediaCard from '../components/MediaCard';
import CollectionBrowser from '../components/CollectionBrowser';
import { LibraryHead } from '../components/Banner';
import { IdleTrailerRotation } from '../components/TrailerPreviews';
import { counted } from '../components/Browse';
import useCollectionBrowser from '../hooks/useCollectionBrowser';
import { showsOf } from '../utils/showsOf';

const BUILD_CHECKS = 8, CHECK_EVERY = 1500;

/** The collections of movies and shows together. */
export default function CollectionsPage({ onSelect }) {
  const { API, library, isAdmin } = useApp();
  const [collections, setCollections] = useState([]);
  const [building, setBuilding] = useState(false);

  const prepare = useCallback(items => [
    ...items.filter(item => item.type !== 'tvShows'),
    ...showsOf(items.filter(item => item.type === 'tvShows'), library.tvShows || []).map(show => ({ ...show, type: 'tvShows' })),
  ], [library.tvShows]);
  const browser = useCollectionBrowser({ API, collections, prepare });
  const { open } = browser;

  const refresh = useCallback(async () => {
    const answer = await fetch(`${API}/collections?slim=1`, { cache: 'no-store' }).then(response => response.json()).catch(() => ({}));
    const list = answer.collections || [];
    setCollections(list);
    return list;
  }, [API]);

  useEffect(() => {
    const wanted = sessionStorage.getItem('orion_selected_collection');
    sessionStorage.removeItem('orion_selected_collection');
    refresh().then(list => {
      const collection = list.find(({ id }) => id === wanted);
      if (collection) open(collection);
    });
  }, [refresh, open]);

  const build = async () => {
    setBuilding(true);
    await fetch(`${API}/autocollections/run`, { method: 'POST' }).catch(() => {});
    for (let check = 0; check < BUILD_CHECKS; check++) {
      await new Promise(done => setTimeout(done, CHECK_EVERY));
      await refresh();
    }
    setBuilding(false);
  };
  const remove = async collection => {
    if (!window.confirm(`Delete the collection "${collection.name}"? Its titles stay in the library.`)) return;
    const response = await fetch(`${API}/collections/${encodeURIComponent(collection.id)}`, { method: 'DELETE' });
    if (!response.ok) return;
    setCollections(list => list.filter(({ id }) => id !== collection.id));
    browser.close();
  };

  const everything = useMemo(() => [...(library.movies || []), ...(library.tvShows || [])], [library.movies, library.tvShows]);
  const featured = browser.featured.length ? browser.featured : everything;
  return (
    <div className="page library-page orion-banner-page">
      <IdleTrailerRotation items={featured} label={browser.featuredName} viewKey={browser.viewKey || 'collections'} hero onOpen={item => onSelect?.(item)} onPlay={movie => onSelect?.(movie, 'play')} head={(
        <LibraryHead title="Collections" count={counted(collections.length, 'collection')}>
          {isAdmin && <button type="button" className="btn btn-secondary btn-sm" onClick={build} disabled={building}><Zap size={14} /> {building ? 'Building…' : 'Build Auto Collections'}</button>}
        </LibraryHead>
      )} />
      <CollectionBrowser browser={browser} one="title" many="titles" onDelete={isAdmin ? remove : undefined}
        renderItem={item => <MediaCard landscape key={item.id || item.showName} item={item} onClick={() => onSelect?.(item)} />} />
    </div>
  );
}
