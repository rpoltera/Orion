import SeasonalCollections from '../components/SeasonalCollections';
import { normalizeHomeLayout } from '../utils/homeLayout';
import HomeHero from '../components/HomeHero';
import React, { useState, useEffect } from 'react';
import { useApp } from '../contexts/AppContext';
import MediaCard from '../components/MediaCard';
import { useTitleMenu } from '../components/TitleMenu';
import { BrowseTile, counted } from '../components/Browse';
import { collectionPicture } from '../utils/collectionPicture';
import { pictureUrl } from '../utils/pictureUrl';
import useWatchlist from '../hooks/useWatchlist';
import { groupEpisodesToShows } from '../utils/helpers';
import { showsOf } from '../utils/showsOf';
const API = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? `${window.location.origin}/api` : `${window.location.origin}/api`;
import { Play, Info, ChevronLeft, ChevronRight } from 'lucide-react';

function ShowCard({ show, onSelect }) {
  return <div className="media-card-row-item"><MediaCard landscape item={{ ...show, type: 'tvShows' }} onClick={() => onSelect?.(show)} /></div>;
}

/** Continue Watching has names of its own for the two kinds. */
const titled = item => ({ ...item, type: item.type === 'movie' ? 'movies' : 'tvShows' });

const onePerAlbum = songs => [...new Map(songs.map(song => [song.album ? `${song.albumArtist || song.artist}|${song.album}` : song.id, song])).values()];

export default function HomePage({ onSelect }) {
  const { library, setActiveSection, playMedia, API, isAdmin } = useApp();
  const titleMenu = useTitleMenu();
  const [collections, setCollections] = useState([]);
  const [continueWatching, setContinueWatching] = useState([]);
  const { items: watchlist, refresh: refreshWatchlist } = useWatchlist();
  useEffect(() => { refreshWatchlist(); }, [refreshWatchlist]);      // something may have been added on a TV
  const [recentMovies2, setRecentMovies2] = useState([]);
  const [recommendations, setRecommendations] = useState({ movies: [], tv: [] });
  const { settings } = useApp();
  const libSettings = settings?.libSettings || {};

  const DEFAULT_SECTIONS = [
    { id: 'continueWatching',       label: '⏯ Continue Watching',        visible: true },
    { id: 'recentMovies',           label: '🎬 Recent Movies',            visible: true },
    { id: 'tvSeries',               label: '📺 TV Series',                visible: true },
    { id: 'collections',            label: '📚 Collections',              visible: true },
    { id: 'music',                  label: '🎵 Music',                    visible: true },
    { id: 'musicVideos',            label: '🎞 Music Videos',             visible: true },
    { id: 'recentlyReleasedMovies', label: '🆕 Recently Released Movies', visible: true },
    { id: 'newEpisodes',            label: '📡 Recently Added Episodes',  visible: true },
    { id: 'recommendedMovies',      label: '⭐ Recommended Movies',       visible: true },
    { id: 'recommendedShows',       label: '📺 Recommended Shows',        visible: true },
  ];

  const [homeLayout, setHomeLayout] = React.useState(DEFAULT_SECTIONS);

  React.useEffect(() => {
    fetch(`${API}/config`).then(r => r.json()).then(d => {
      if (d.homeLayout?.length) setHomeLayout(d.homeLayout);
    }).catch(() => {});
  }, []);

  const effectiveHomeLayout = normalizeHomeLayout(homeLayout);
  const [featuredHolidays, setFeaturedHolidays] = useState([]);

  const showCollections = libSettings.showCollections !== false &&
    effectiveHomeLayout.some(section => section.id === 'collections' && section.visible);

  useEffect(() => {
    if (!showCollections) return;
    const controller = new AbortController();
    fetch(`${API}/collections?slim=1`, { signal: controller.signal })
      .then(response => response.json())
      .then(data => setCollections(Array.isArray(data.collections) ? data.collections.filter(collection => collection.type !== 'holiday') : []))
      .catch(() => {});
    return () => controller.abort();
  }, [API, showCollections]);

  const showFeatured = effectiveHomeLayout.some(section => section.id === 'holidayCollections' && section.visible);

  useEffect(() => {
    if (!showFeatured) return;
    const controller = new AbortController();
    const refresh = () => {
      fetch(`${API}/autocollections/holidays/featured`, { signal: controller.signal })
        .then(response => response.json())
        .then(data => setFeaturedHolidays(Array.isArray(data.collections) ? data.collections : []))
        .catch(() => {});
    };
    refresh();
    const interval = setInterval(refresh, 60000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [API, showFeatured]);

  const openCollection = (id) => {
    sessionStorage.setItem('orion_selected_collection', id);
    setActiveSection('collections');
  };

  const recentMovies = React.useMemo(() => {
    const added = movie => Date.parse(movie.addedAt) || 0;
    return [...(library.movies || [])].sort((a, b) => added(b) - added(a)).slice(0, 14);
  }, [library.movies]);
  const recentMusic       = onePerAlbum(library.music || []).slice(0, 14);
  const recentMusicVideos = library.musicVideos?.slice(0, 14) || [];

  // Group TV episodes into shows for display
  const allShows = groupEpisodesToShows(library.tvShows || []);
  const recentShows = allShows.slice(0, 12);

  // Fetch continue watching — only when page is visible
  useEffect(() => {
    const fetchCW = () => {
      if (document.hidden) return;
      fetch(`${API}/continue-watching`)
        .then(r => r.json())
        .then(d => setContinueWatching(d.items || []))
        .catch(() => {});
    };
    fetchCW();
    const interval = setInterval(fetchCW, 60000); // 30s -> 60s
    return () => clearInterval(interval);
  }, [API]);

  const recentTV = React.useMemo(() => {
    if (libSettings.showRecentlyReleasedTV === false) return [];
    const cutoff = Date.now() - 90 * 86400000;
    const newestByShow = new Map();
    for (const episode of library.tvShows || []) {
      const showName = episode.seriesTitle || episode.showName;
      const added = Date.parse(episode.addedAt);
      if (!showName || !(added >= cutoff)) continue;
      const previous = newestByShow.get(showName);
      if (!previous || added > previous.added) newestByShow.set(showName, { episode, added });
    }
    return [...newestByShow.values()].sort((a, b) => b.added - a.added).slice(0, 14).map(entry => entry.episode);
  }, [library.tvShows, libSettings.showRecentlyReleasedTV]);

  // Fetch recently released and recommendations
  useEffect(() => {
    if (libSettings.showRecentlyReleasedMovies !== false) {
      fetch(`${API}/recently-released/movies?months=${libSettings.recentlyReleasedDays === 30 ? 1 : libSettings.recentlyReleasedDays === 60 ? 2 : libSettings.recentlyReleasedDays === 90 ? 3 : libSettings.recentlyReleasedDays === 180 ? 6 : libSettings.recentlyReleasedDays === 365 ? 12 : 6}`)
        .then(r => r.json()).then(d => setRecentMovies2(d.items || [])).catch(() => {});
    }
    if (libSettings.showRecommendations !== false) {
      Promise.all([
        fetch(`${API}/recommendations/movies`).then(r => r.json()),
        fetch(`${API}/recommendations/tv`).then(r => r.json()),
      ]).then(([movies, tv]) => setRecommendations({ movies: movies.items || [], tv: tv.items || [] }))
        .catch(() => {});
    }
  }, [API, libSettings.showRecentlyReleasedMovies, libSettings.recentlyReleasedDays, libSettings.showRecommendations]);

  // Handler: shows open the TVShows page with that show selected
  // We pass the show object up — App.jsx will route to TV Shows page
  const handleShowSelect = show => onSelect?.({ ...showsOf([show], library.tvShows || [])[0], type: 'tvShows' });

  return (
    <div style={{ paddingTop: 0, position:'relative', zIndex:0 }}>
      <HomeHero onSelect={onSelect} />

      {/* Dynamic ordered sections */}
      {effectiveHomeLayout.filter(s => s.visible !== false).map(section => {
        switch(section.id) {
          case 'continueWatching':
            return libSettings.showContinueWatching !== false && continueWatching.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Continue Watching</div></div>
                <div className="cards-scroll">
                  {continueWatching.map(item => {
                    const percent = item.progressPct ?? item.resumePct ?? 0;
                    const src = pictureUrl(item.backdrop || item.thumbnail);
                    return (
                      <div key={item.id} className="cw-card" {...titleMenu({ title: item.title, onPlay: () => playMedia(titled(item)), onOpen: () => onSelect?.(titled(item)) })}>
                        <button type="button" className="cw-card__open" aria-label={item.title} title={`${item.title} - ${percent}% watched`} onClick={() => onSelect?.(titled(item))} />
                        {src ? <img src={src} alt="" loading="lazy" /> : null}
                        <button type="button" className="cover-play" title="Play" aria-label={`Play ${item.title}`} onClick={() => playMedia(titled(item))}><Play size={15} fill="currentColor" /></button>
                        <span className="cw-card__title">{item.title}{item.seasonNum ? ` · S${item.seasonNum}${item.episodeNum ? `E${item.episodeNum}` : ''}` : ''}</span>
                        <span className="cw-card__progress"><i style={{ width: `${percent}%` }} /></span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null;

          case 'watchlist':
            return watchlist.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Watchlist</div></div>
                <div className="cards-scroll">
                  {watchlist.map(item => (item.type === 'tvShows'
                    ? <ShowCard key={item.id} show={item} onSelect={handleShowSelect} />
                    : <MediaCard key={item.id} item={item} onClick={onSelect} landscape />))}
                </div>
              </div>
            ) : null;

          case 'holidayCollections':
            return <SeasonalCollections key={section.id} collections={featuredHolidays}
              onSelect={onSelect} onOpen={openCollection} />;

          case 'recentMovies':
            return libSettings.showRecentMovies !== false && recentMovies.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Recent Movies</div><span className="section-link" onClick={() => { sessionStorage.setItem('orion_movies_sort', 'Recently Added'); setActiveSection('movies'); }}>See All →</span></div>
                <div className="cards-scroll">{recentMovies.map(item => <MediaCard key={item.id} item={item} onClick={onSelect} />)}</div>
              </div>
            ) : null;

          case 'tvSeries':
            return libSettings.showTVSeries !== false && recentShows.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">TV Series</div><span className="section-link" onClick={() => setActiveSection('tvshows')}>See All ({allShows.length} series) →</span></div>
                <div className="cards-scroll">{recentShows.map(show => <ShowCard key={show.id} show={show} onSelect={handleShowSelect} />)}</div>
              </div>
            ) : null;

          case 'collections':
            return libSettings.showCollections !== false && collections.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Collections</div><span className="section-link" onClick={() => setActiveSection('collections')}>See All ({collections.length}) →</span></div>
                <div className="cards-scroll">
                  {collections.slice(0, 12).map(collection => (
                    <BrowseTile key={collection.id} name={collection.name} picture={collectionPicture(collection)}
                      count={counted(collection.showCount || collection.mediaIds?.length, 'title')} onClick={() => openCollection(collection.id)} />
                  ))}
                </div>
              </div>
            ) : null;

          case 'music':
            return libSettings.showMusic !== false && recentMusic.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Music</div><span className="section-link" onClick={() => setActiveSection('music')}>See All →</span></div>
                <div className="cards-scroll">{recentMusic.map(item => <MediaCard key={item.id} item={item} onClick={onSelect} />)}</div>
              </div>
            ) : null;

          case 'musicVideos':
            return libSettings.showMusicVideos !== false && recentMusicVideos.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Music Videos</div><span className="section-link" onClick={() => setActiveSection('musicvideos')}>See All →</span></div>
                <div className="cards-scroll">{recentMusicVideos.map(item => <MediaCard key={item.id} item={item} onClick={onSelect} />)}</div>
              </div>
            ) : null;

          case 'recentlyReleasedMovies':
            return libSettings.showRecentlyReleasedMovies !== false && recentMovies2.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Recently Released Movies</div><span className="section-link" onClick={() => setActiveSection('discover')}>Discover →</span></div>
                <div className="cards-scroll">{recentMovies2.map(item => <MediaCard key={item.id} item={item} onClick={onSelect} />)}</div>
              </div>
            ) : null;

          case 'newEpisodes':
            return libSettings.showRecentlyReleasedTV !== false && recentTV.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Recently Added Episodes</div><span className="section-link" onClick={() => setActiveSection('discover')}>Discover →</span></div>
                <div className="cards-scroll">
                  {recentTV.map(ep => <ShowCard key={ep.id} show={{ showName: ep.seriesTitle || ep.showName, thumbnail: ep.thumbnail, backdrop: ep.backdrop, year: ep.year, rating: ep.rating, episodes: [] }} onSelect={handleShowSelect} />)}
                </div>
              </div>
            ) : null;

          case 'recommendedMovies':
            return libSettings.showRecommendations !== false && recommendations.movies.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Recommended Movies</div><span className="section-link" onClick={() => setActiveSection('discover')}>Discover →</span></div>
                <div className="cards-scroll">{recommendations.movies.slice(0, 14).map(item => <MediaCard key={item.id} item={item} onClick={onSelect} />)}</div>
              </div>
            ) : null;

          case 'recommendedShows':
            return libSettings.showRecommendations !== false && recommendations.tv.length > 0 ? (
              <div key={section.id} className="section-row">
                <div className="section-header"><div className="section-title">Recommended Shows</div><span className="section-link" onClick={() => setActiveSection('discover')}>Discover →</span></div>
                <div className="cards-scroll">
                  {recommendations.tv.slice(0, 14).map(ep => {
                    const showName = ep.seriesTitle || ep.showName;
                    return <ShowCard key={ep.id} show={{ showName, thumbnail: ep.thumbnail, backdrop: ep.backdrop, year: ep.year, rating: ep.rating, episodes: [] }} onSelect={handleShowSelect} />;
                  })}
                </div>
              </div>
            ) : null;

          default: return null;
        }
      })}

      {/* Empty state */}
      {recentMovies.length === 0 && recentShows.length === 0 && recentMusic.length === 0 && (
        <div className="empty-state" style={{ minHeight: 300 }}>
          <div className="empty-state-icon">🎬</div>
          <h3>{isAdmin ? 'Your library is empty' : 'Nothing is shared with you yet'}</h3>
          {isAdmin ? <>
            <p>Go to <strong>Library</strong> to add your media folders.</p>
            <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => setActiveSection('media-library')}>Set Up Library</button>
          </> : <p>Ask the owner of this Orion.</p>}
        </div>
      )}
      <div style={{ height: 48 }} />
    </div>
  );
}

