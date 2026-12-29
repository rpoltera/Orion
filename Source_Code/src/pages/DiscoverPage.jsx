import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import MediaCard from '../components/MediaCard';
import { LibraryHead } from '../components/Banner';
import { BrowseGrid, BrowseHead, BrowseTitles } from '../components/Browse';
import { IdleTrailerRotation } from '../components/TrailerPreviews';
import { showsOf } from '../utils/showsOf';

const TABS = [
  { id: 'trending', label: 'Recently Added' },
  { id: 'topRated', label: 'Top Rated' },
  { id: 'recommended', label: 'For You' },
  { id: 'genres', label: 'By Genre' },
];

const ON_A_PAGE = 60, IN_A_ROW = 20;
const highest = value => (a, b) => value(b) - value(a);
const rating = movie => parseFloat(movie.rating) || 0;
const added = movie => Date.parse(movie.addedAt) || 0;

export default function DiscoverPage({ onSelect }) {
  const { API, library } = useApp();
  const [picks, setPicks] = useState(null);
  const [tab, setTab] = useState('trending');

  useEffect(() => {
    const read = address => fetch(`${API}${address}`).then(response => (response.ok ? response.json() : {})).catch(() => ({}));
    Promise.all([read('/recommendations/movies'), read('/recommendations/tv')]).then(([movies, tv]) => setPicks({ movies: movies.items || [], tv: tv.items || [] }));
  }, [API]);
  const found = useMemo(() => {
    if (!picks || !library.movies) return null;
    const best = [...library.movies].sort(highest(rating));
    const byGenre = new Map();
    for (const movie of best) for (const genre of movie.genres || []) byGenre.set(genre, [...(byGenre.get(genre) || []), movie].slice(0, IN_A_ROW));
    const tv = showsOf(picks.tv, library.tvShows || []).map(show => ({ ...show, type: 'tvShows' }));
    return { movies: picks.movies, tv, trending: [...library.movies].sort(highest(added)).slice(0, ON_A_PAGE), topRated: best.slice(0, ON_A_PAGE),
      genres: [...byGenre].filter(([, items]) => items.length >= 5).sort(([a], [b]) => a.localeCompare(b)).map(([genre, items]) => ({ genre, items })) };
  }, [picks, library.movies, library.tvShows]);

  const titles = useMemo(() => {
    if (!found) return [];
    if (tab === 'recommended') return [...found.movies, ...found.tv];
    if (tab === 'genres') return found.genres.flatMap(({ items }) => items);
    return found[tab];
  }, [found, tab]);
  const card = item => <MediaCard landscape key={item.id} item={item} onClick={onSelect} />;

  return (
    <div className="page library-page orion-banner-page">
      <IdleTrailerRotation items={titles.length ? titles : library.movies || []} viewKey={`discover:${tab}`} hero onOpen={item => onSelect?.(item)} onPlay={movie => onSelect?.(movie, 'play')}
        head={<LibraryHead title="Discover" tabs={TABS} tab={tab} onTab={setTab} />} />
      {found && tab === 'recommended' && titles.length > 0 && [['Movies', found.movies], ['TV Shows', found.tv]].map(([name, items]) => items.length > 0 && (
        <React.Fragment key={name}><BrowseHead name={name} /><BrowseGrid>{items.map(card)}</BrowseGrid></React.Fragment>
      ))}
      {found && tab === 'genres' && titles.length > 0 && found.genres.map(({ genre, items }) => (
        <div key={genre} className="section-row">
          <div className="section-header"><div className="section-title">{genre}</div></div>
          <div className="cards-scroll">{items.map(card)}</div>
        </div>
      ))}
      {(!titles.length || tab === 'trending' || tab === 'topRated') && (
        <BrowseTitles items={titles} loading={!found} renderItem={card}
          empty={tab === 'recommended' ? 'Watch something first: the picks follow what you have watched.' : 'Nothing here yet.'} />
      )}
    </div>
  );
}
