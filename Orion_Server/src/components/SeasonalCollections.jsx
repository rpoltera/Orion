import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { defaultSeasonalArtwork, seasonalCollectionArtwork } from '../utils/seasonalCollectionArtwork';

function artworkUrl(value, api) {
  if (typeof value !== 'string') return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/api/')) return `${api.replace(/\/api\/?$/, '')}${value}`;
  if (value.startsWith('\\\\') || value.startsWith('//')) {
    return `${api}/localimage?path=${encodeURIComponent(value)}`;
  }
  return null;
}

function SeasonalTitleCard({ item, fallbackArtwork, api, onSelect }) {
  const [failedArtwork, setFailedArtwork] = useState([]);
  const isEpisode = item.type === 'tvShows';
  const title = (isEpisode && item.episodeTitle) || item.title || item.seriesTitle || 'Untitled';
  const series = isEpisode && (item.seriesTitle || item.showName);
  const artwork = [item.thumbnail, item.backdrop, item.poster]
    .map(value => artworkUrl(value, api))
    .concat(fallbackArtwork)
    .find(url => url && !failedArtwork.includes(url));

  return (
    <button type="button" className="media-card" onClick={() => onSelect?.(item)}
      style={{ padding: 0, color: 'inherit', textAlign: 'left', display: 'flex', flexDirection: 'column' }}>
      <span className="media-card-poster" style={{ display: 'block', aspectRatio: isEpisode ? '16/9' : '2/3' }}>
        {artwork && <img key={artwork} src={artwork} alt="" loading="lazy"
          onError={() => setFailedArtwork(failed => [...failed, artwork])} />}
      </span>
      <span className="media-card-info" title={title} style={{ width: '100%' }}>
        <span className="media-card-title" style={{ display: 'block' }}>{title}</span>
        {series && series !== title && <span className="media-card-meta">{series}</span>}
      </span>
    </button>
  );
}

function SeasonalCollectionRow({ collection, type, onSelect, onOpen }) {
  const { API, currentUser, library, playMedia } = useApp();
  const [items, setItems] = useState([]);
  const { id, count } = collection;
  const restricted = Boolean(currentUser?.maxRating);
  const accessibleMedia = library[type];
  const allowedIds = useMemo(() => restricted
    ? new Set((accessibleMedia || []).map(item => item.id))
    : null, [restricted, accessibleMedia]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API}/collections/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Could not load seasonal titles');
        return response.json();
      })
      .then(data => {
        if (!controller.signal.aborted) setItems(Array.isArray(data.items) ? data.items : []);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [API, id, count]);

  const visible = allowedIds ? items.filter(item => allowedIds.has(item.id)) : items;
  if (!visible.length) return null;

  const fallbackArtwork = seasonalCollectionArtwork(id) || defaultSeasonalArtwork;
  return (
    <section className="section-row">
      <div className="section-header">
        <h2 className="section-title">{collection.name}</h2>
        {!restricted && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpen(id)}>View collection</button>}
      </div>
      <div className="cards-scroll">
        {visible.map(item => (
          <SeasonalTitleCard key={item.id} item={{ ...item, type }} api={API}
            fallbackArtwork={fallbackArtwork} onSelect={onSelect || playMedia} />
        ))}
      </div>
    </section>
  );
}

export default function SeasonalCollections({ collections, onSelect, onOpen }) {
  return ['movies', 'tvShows'].flatMap(type => collections
    .filter(collection => collection.id.endsWith(`-${type}`))
    .map(collection => (
      <SeasonalCollectionRow key={collection.id} collection={collection} type={type} onSelect={onSelect} onOpen={onOpen} />
    )));
}
