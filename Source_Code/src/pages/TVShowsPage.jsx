import useBack from '../hooks/useBack';
import WatchlistButton from '../components/WatchlistButton';
import { showKey } from '../hooks/useWatchlist';
import React, { useCallback, useState, useEffect, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useApp } from '../contexts/AppContext';
import Suggested from '../components/Suggested';
import TrailerMute from '../components/TrailerMute';
import usePageVisible from '../hooks/usePageVisible';
import useShowTrailer from '../hooks/useShowTrailer';
import { FixTrailer } from '../edition';
import CollectionBrowser from '../components/CollectionBrowser';
import NetworkBrowser from '../components/NetworkBrowser';
import { BrowseHead, BrowseTitles, counted } from '../components/Browse';
import useCollectionBrowser from '../hooks/useCollectionBrowser';
import { showsOf } from '../utils/showsOf';
import { loadCollectionItems } from '../utils/collectionFolders';
import GenreCategoryGrid from '../components/GenreCategoryGrid';
import { FolderOpen, Play, ChevronLeft, Shuffle, Star } from 'lucide-react';
import MediaCard from '../components/MediaCard';
import { useShuffleShow } from '../hooks/usePlayTitle';
import EpisodeList from '../components/EpisodeList';
import { LIBRARY_TABS } from '../utils/libraryTabs';
import { BannerStage, LibraryHead, useArtColor } from '../components/Banner';
import { IdleTrailerRotation, TrailerVideo, trailerMediaUrl } from '../components/TrailerPreviews';
import ScrollableGrid from '../components/ScrollableGrid';

const BASE = window.location.origin;
const EMPTY_SHOWS = [];
const resolveImg = (url) => {
  if (!url) return null;
  if (url.startsWith('http')) return url;
  if (url.startsWith('/api')) return BASE + url;
  return null;
};

// ── Group raw episodes into show objects ──────────────────────────────────────
function groupByShow(episodes) {
  const shows = {};
  for (const ep of (episodes || [])) {
    // Fast path: use pre-computed seriesTitle if available
    let showName = ep.seriesTitle || null;
    if (!showName && ep.filePath) {
      const parts = ep.filePath.replace(/\\/g, '/').split('/');
      for (let i = parts.length - 2; i >= 0; i--) {
        const part = parts[i];
        if (!part.match(/^(season|s\d|disc|disk|extras?|specials?|bonus)/i) && part.length > 2) {
          showName = part.replace(/[._]/g, ' ').replace(/\s*\(?(19|20)\d{2}\)?\s*$/, '').replace(/\s+/g, ' ').trim();
          break;
        }
      }
    }
    if (!showName) showName = ep.title || 'Unknown Show';
    if (!shows[showName]) {
      shows[showName] = { id: `show_${showName}`, showName, episodes: [], thumbnail: null, backdrop: null, overview: null, rating: null, year: null, cast: [], genres: [] };
    }
    shows[showName].episodes.push(ep);
    if (!shows[showName].thumbnail && ep.thumbnail) {
      shows[showName].thumbnail = ep.thumbnail;
      shows[showName].backdrop  = ep.backdrop;
      shows[showName].overview  = ep.overview;
      shows[showName].year      = ep.year;
      shows[showName].cast      = ep.cast || [];
      shows[showName].genres    = ep.genres || [];
    }
    if (ep.rating && parseFloat(ep.rating) > parseFloat(shows[showName].rating || 0)) {
      shows[showName].rating = ep.rating;
    }
  }
  return Object.values(shows).sort((a, b) => a.showName.localeCompare(b.showName));
}

// Group episodes by season number
function groupBySeasons(episodes) {
  const seasons = {};
  for (const ep of episodes) {
    // Use server-parsed seasonNum if available (most reliable)
    let num = ep.seasonNum;
    if (!num) {
      const fp = (ep.filePath || ep.fileName || '').replace(/\\/g, '/');
      const parts = fp.split('/');
      const parentFolder = parts.length >= 2 ? parts[parts.length - 2] : '';
      const seasonFolderMatch =
        parentFolder.match(/^[Ss]eason\s*(\d{1,3})$/) ||
        parentFolder.match(/^[Ss](\d{1,3})$/);
      const fileMatch = fp.match(/[Ss](\d{1,3})[Ee]\d/);
      num = seasonFolderMatch ? parseInt(seasonFolderMatch[1]) : fileMatch ? parseInt(fileMatch[1]) : 1;
    }
    const key = num;
    if (!seasons[key]) seasons[key] = [];
    seasons[key].push(ep);
  }
  return Object.entries(seasons)
    .sort(([a], [b]) => parseInt(a) - parseInt(b))
    .map(([num, eps]) => ({
      num: parseInt(num),
      label: `Season ${num}`,
      episodes: eps.sort((a, b) => {
        const ea = parseInt((a.filePath || a.fileName || '').match(/[Ee](\d+)/)?.[1] || 99);
        const eb = parseInt((b.filePath || b.fileName || '').match(/[Ee](\d+)/)?.[1] || 99);
        return ea - eb;
      }),
      thumbnail: eps.find(e => e.thumbnail)?.thumbnail || null,
    }));
}

// ── Episode row component ─────────────────────────────────────────────────────
// ── Show Detail view ──────────────────────────────────────────────────────────
function ShowDetail({ show, onBack, onSelect, onOpen, prevShow, nextShow, onPrev, onNext }) {
  const { fetchLibrary, covered, library } = useApp();
  const [showData, setShowData] = React.useState(show);

  React.useEffect(() => {
    if (!showData.seasons || showData.seasons.length === 0) {
      fetch(`${BASE}/api/library/tvShows/byShow/${encodeURIComponent(show.showName)}`)
        .then(r => r.json())
        .then(d => {
          const eps = d.items || [];
          if (!eps.length) return;
          const seasonMap = {};
          eps.forEach(ep => {
            const sNum = ep.seasonNum || 1;
            if (!seasonMap[sNum]) seasonMap[sNum] = { num: sNum, episodeCount: 0, thumbnail: null };
            seasonMap[sNum].episodeCount++;
            if (!seasonMap[sNum].thumbnail && ep.thumbnail) seasonMap[sNum].thumbnail = ep.thumbnail;
          });
          const seasons = Object.values(seasonMap).sort((a, b) => a.num - b.num);
          setShowData(prev => ({ ...prev, seasons, episodeCount: eps.length }));
        }).catch(() => {});
    }
  }, [show.showName]);

  const seasons = React.useMemo(() => {
    if (showData.seasons?.length > 0) return showData.seasons.map(s => ({ num: s.num, label: `Season ${s.num}`, episodeCount: s.episodeCount, thumbnail: s.thumbnail || null }));
    return [];
  }, [showData.seasons]);

  const [seasonEpisodes, setSeasonEpisodes] = React.useState({});
  const [activeSeason, setActiveSeason] = useState(null);
  // A show is not useful without its episodes.  Keep Seasons open when a
  // detail page first opens, rather than making the user discover a collapsed
  // drawer at the bottom of the screen.
  const [activeTab, setActiveTab] = useState('episodes');
  const [tvData, setTvData] = useState(null);
  const [cast, setCast] = useState(showData.cast || []);
  const [showEdit, setShowEdit] = useState(false);
  const [showCoverEditor, setShowCoverEditor] = useState(false);
  const [coverAddress, setCoverAddress] = useState('');
  const [savingCover, setSavingCover] = useState(false);
  const [metadataStatus, setMetadataStatus] = useState('');
  const [showFixMatch, setShowFixMatch] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const API = `${BASE}/api`;

  const saveCoverArt = async (event) => {
    event.preventDefault();
    if (!coverAddress.trim() || savingCover) return;
    setSavingCover(true);
    setMetadataStatus('Saving cover art…');
    try {
      const response = await fetch(`${API}/library/tvShows/cover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ showName: show.showName, imageUrl: coverAddress.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result.coverArt) throw new Error(result.error || 'Could not save cover art.');
      setShowData(prev => ({ ...prev, thumbnail: result.coverArt, coverArt: result.coverArt }));
      setShowCoverEditor(false);
      setMetadataStatus('Cover art saved.');
      await fetchLibrary('tvShows');
    } catch (error) {
      setMetadataStatus(error.message);
    } finally {
      setSavingCover(false);
    }
  };

  const episodesInOrder = [...(seasonEpisodes[activeSeason] || [])].sort((a, b) => (a.episode || 0) - (b.episode || 0));

  const loadSeasonEpisodes = (seasonNum) => {
    if (seasonEpisodes[seasonNum]) return;
    fetch(`${BASE}/api/library/tvShows/byShow/${encodeURIComponent(show.showName)}?season=${seasonNum}`)
      .then(r => r.json())
      .then(d => {
        const eps = (d.items || []).filter(ep => (ep.seasonNum || 1) === seasonNum);
        setSeasonEpisodes(prev => ({ ...prev, [seasonNum]: eps }));
      }).catch(() => {});
  };

  // TVmaze cast
  React.useEffect(() => {
    const name = encodeURIComponent(show.showName || '');
    fetch(`https://api.tvmaze.com/singlesearch/shows?q=${name}&embed[]=cast`)
      .then(r => r.json()).then(d => {
        setTvData(d);
        if (d._embedded?.cast?.length > 0) {
          setCast(d._embedded.cast.slice(0, 16).map(c => ({
            name: c.person?.name,
            character: c.character?.name,
            image: c.person?.image?.medium || null,
          })).filter(c => c.name));
        }
      }).catch(() => {});
  }, [show.showName]);

  const pageVisible = usePageVisible();
  const [chosenTrailer, setChosenTrailer] = useState(null);
  const trailer = useShowTrailer(API, show);
  const trailerFailed = () => {
    if (trailer.url === chosenTrailer) setMetadataStatus('Trailer saved, but Orion could not play it.');
    trailer.failed();
  };

  const posterUrl = resolveImg(showData.thumbnail);
  const backdropUrl = resolveImg(showData.backdrop);
  const artColor = useArtColor(backdropUrl || posterUrl);
  const [clearLogoOk, setClearLogoOk] = React.useState(true);
  const clearLogoUrl = `${BASE}/api/clearlogo-show/${encodeURIComponent(showData.showName)}`;
  const metaBadges = [show.contentRating, 'HD'].filter(Boolean);

  const queueMetadataRefresh = async (tmdbId) => {
    setRefreshing(true);
    setMetadataStatus('Requesting metadata refresh…');
    try {
      const response = await fetch(`${API}/library/tvShows/refreshShow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ showName: show.showName, tmdbId }),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      setMetadataStatus('Metadata refresh queued.');
      await fetchLibrary('tvShows');
    } catch (error) {
      setMetadataStatus('Metadata refresh: ' + error.message);
    } finally { setRefreshing(false); }
  };

  const handleRefresh = () => {
    setShowEdit(false);
    queueMetadataRefresh();
  };

  const [scanning, setScanning] = useState(false);
  const handleScanFolder = async () => {
    setScanning(true); setShowEdit(false);
    try {
      await fetch(`${API}/library/tvShows/scanFolder`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ showName: show.showName }) });
      await fetchLibrary('tvShows');
    } finally { setScanning(false); }
  };

  const handleSearch = async () => {
    if (!searchQ.trim()) return;
    setSearching(true);
    try {
      const r = await fetch(`${API}/tmdb/search?q=${encodeURIComponent(searchQ)}&type=tv`);
      const d = await r.json();
      const mapped = (d.results || []).map(item => ({
        id: item.id,
        name: item.name || item.title,
        year: (item.first_air_date || item.release_date || '').slice(0, 4),
        poster: item.poster_path ? `https://image.tmdb.org/t/p/w92${item.poster_path}` : null,
        overview: item.overview || '',
      }));
      setSearchResults(mapped);
    } finally { setSearching(false); }
  };

  const handleFixMatch = (tmdbId) => {
    setShowFixMatch(false);
    setSearchResults([]);
    queueMetadataRefresh(tmdbId);
  };

  const [showFixTrailer, setShowFixTrailer] = useState(false);
  const shuffleShow = useShuffleShow();

  const handleDeleteShow = async () => {
    if (!window.confirm(`Remove "${show.showName}" from library?`)) return;
    setShowEdit(false);
    await fetch(`${API}/library/tvShows/deleteShow`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ showName: show.showName }) });
    await fetchLibrary();
    onBack();
  };

  return (
    <div style={{ height: '100vh', position: 'relative', overflow: 'hidden' }}>

      {/* HERO */}
      <div className="orion-title-stage" style={artColor}>
        <BannerStage artwork={[backdropUrl, posterUrl].filter(Boolean)}>
          {trailer.url && (
            <TrailerVideo key={trailer.url} url={trailerMediaUrl(API, trailer.url)} paused={Boolean(covered) || !pageVisible} muteButton={false}
              onEnded={trailer.ended} onError={trailerFailed} />
          )}
        </BannerStage>

        {/* Two-column content */}
        <div style={{ position: 'absolute', top: 72, left: 0, right: 0,
          padding: '16px 48px 60px 24px', display: 'flex', gap: 32,
          alignItems: 'flex-start', overflowY: 'auto',
          maxHeight: 'calc(100vh - 116px)', zIndex: 5 }}>

          {/* Poster */}
          {posterUrl && !backdropUrl && (
            <div style={{ flexShrink: 0, width: 200, position: 'sticky', top: 0 }}>
              <img src={posterUrl} alt={showData.showName}
                style={{ width: '100%', borderRadius: 12, boxShadow: '0 8px 32px rgba(0,0,0,0.8)',
                  display: 'block', border: '1px solid rgba(255,255,255,0.1)' }} />
            </div>
          )}

          {/* Info */}
          <div className="orion-title-words">

            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              {metaBadges.map(b => (
                <span key={b} style={{ padding: '2px 8px', borderRadius: 4, fontSize: 11, fontWeight: 700,
                  background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)',
                  color: 'rgba(255,255,255,0.9)', letterSpacing: 0.5 }}>{b}</span>
              ))}
            </div>

            {clearLogoOk ? (
              <img src={clearLogoUrl} alt={showData.showName} onError={() => setClearLogoOk(false)}
                style={{ maxWidth: 320, maxHeight: 100, objectFit: 'contain', display: 'block',
                  marginBottom: 10, filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.9))' }} />
            ) : (
              <h1 style={{ fontSize: 40, fontWeight: 900, lineHeight: 1.0, margin: '0 0 8px',
                color: 'white', textShadow: '0 2px 20px rgba(0,0,0,0.9)',
                fontFamily: 'var(--font-display)', letterSpacing: -0.5 }}>
                {showData.showName}
              </h1>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12, flexWrap: 'wrap',
              fontSize: 12, color: 'rgba(255,255,255,0.7)' }}>
              {showData.year && <span>{showData.year}</span>}
              {seasons.length > 0 && <><span style={{ opacity: 0.4 }}>•</span><span>{seasons.length} Season{seasons.length !== 1 ? 's' : ''}</span></>}
              {(showData.genres || []).length > 0 && <><span style={{ opacity: 0.4 }}>•</span><span>{showData.genres.slice(0, 3).join(', ')}</span></>}
              {showData.tvStatus && <><span style={{ opacity: 0.4 }}>•</span><span style={{ color: showData.tvStatus === 'Ended' ? '#f87171' : '#34d399' }}>{showData.tvStatus}</span></>}
            </div>

            {showData.tagline && (
              <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.5)', fontStyle: 'italic', margin: '0 0 10px' }}>
                {showData.tagline}
              </p>
            )}

            {showData.overview && (
              <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.85)', lineHeight: 1.7,
                maxWidth: 560, margin: '0 0 16px', textShadow: '0 1px 6px rgba(0,0,0,0.9)' }}>
                {showData.overview}
              </p>
            )}

            {(showData.network || tvData?.network?.name) && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.4)',
                  letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 2 }}>Network</div>
                <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.9)', fontWeight: 600 }}>
                  {showData.network || tvData?.network?.name}
                </div>
              </div>
            )}

            {showData.rating && parseFloat(showData.rating) > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <div style={{ width: 52, height: 52, borderRadius: '50%', position: 'relative',
                  background: `conic-gradient(#21d07a ${Math.round(parseFloat(showData.rating) * 10)}%, rgba(255,255,255,0.15) 0)`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'rgba(0,0,0,0.85)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 11, fontWeight: 900, color: 'white' }}>
                    {Math.round(parseFloat(showData.rating) * 10)}%
                  </div>
                </div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.7)', lineHeight: 1.3 }}>
                  User<br />Score
                </div>
              </div>
            )}

            {cast.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.4)',
                  letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 10 }}>Cast</div>
                <div style={{ display: 'flex', gap: 12, maxWidth: '45vw', overflowX: 'auto', paddingBottom: 6 }}>
                  {cast.slice(0, 8).map((c, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center',
                      gap: 4, flexShrink: 0, width: 52 }}>
                      {c.image
                        ? <img src={c.image} alt={c.name} style={{ width: 46, height: 46, borderRadius: '50%',
                            objectFit: 'cover', border: '2px solid rgba(255,255,255,0.2)' }} />
                        : <div style={{ width: 46, height: 46, borderRadius: '50%',
                            background: 'rgba(255,255,255,0.1)', border: '2px solid rgba(255,255,255,0.2)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>👤</div>
                      }
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: 9, fontWeight: 700, color: 'rgba(255,255,255,0.9)', lineHeight: 1.2, wordBreak: 'break-word' }}>{c.name}</div>
                        {c.character && <div style={{ fontSize: 8, color: 'rgba(255,255,255,0.4)', marginTop: 1, lineHeight: 1.2, fontStyle: 'italic' }}>{c.character}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Action buttons */}
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <button onClick={async () => {
                  const firstSeason = [...seasons].sort((a, b) => a.num - b.num)[0];
                  if (!firstSeason) return;
                  const sNum = firstSeason.num;
                  if (seasonEpisodes[sNum]?.length) {
                    const ep = [...seasonEpisodes[sNum]].sort((a, b) => (a.episode || 0) - (b.episode || 0))[0];
                    if (ep) onSelect(ep, 'play');
                  } else {
                    const d = await fetch(`${BASE}/api/library/tvShows/byShow/${encodeURIComponent(show.showName)}?season=${sNum}`).then(r => r.json());
                    const eps = (d.items || []).sort((a, b) => (a.episode || 0) - (b.episode || 0));
                    if (eps[0]) onSelect(eps[0], 'play');
                  }
                }}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '11px 28px',
                  background: 'white', border: 'none', borderRadius: 6, cursor: 'pointer',
                  fontSize: 15, fontWeight: 700, color: '#000' }}>
                <Play size={18} fill="black" /> PLAY
              </button>
              <button className="btn btn-secondary" onClick={() => shuffleShow(show)}><Shuffle size={16} /> Shuffle</button>
              <WatchlistButton listKey={showKey(show.showName)} />
              {trailer.url && <TrailerMute />}

            </div>

          </div>{/* end right column */}
        </div>{/* end two-column */}
      </div>{/* end hero */}

      <div style={{ position: 'absolute', top: 24, left: 24, right: 24, zIndex: 30,
        display: 'flex', alignItems: 'center', gap: 10, pointerEvents: 'none' }}>
        <button onClick={onBack}
          style={{ pointerEvents: 'auto',
            background: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,255,255,0.2)',
            color: 'white', padding: '7px 14px', borderRadius: 20, cursor: 'pointer',
            fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, backdropFilter: 'blur(8px)' }}>
          <ChevronLeft size={15} /> All Shows
        </button>
        <div style={{ position: 'relative', pointerEvents: 'auto' }}>
          <button type="button" aria-label="Edit metadata" title="Edit metadata"
            aria-expanded={showEdit} onClick={() => {
              setShowFixMatch(false);
              setShowFixTrailer(false);
              setShowCoverEditor(false);
              setShowEdit(value => !value);
            }}
            style={{ width: 36, height: 36, borderRadius: '50%', display: 'grid', placeItems: 'center',
              background: showEdit ? '#35346c' : 'rgba(0,0,0,0.55)',
              border: '1px solid rgba(255,255,255,0.24)', color: 'white', cursor: 'pointer' }}>✏️</button>
          {showEdit && (
            <div style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, pointerEvents: 'auto', background: '#1a1a2e',
              border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, padding: 6,
              width: 200, boxShadow: '0 8px 32px rgba(0,0,0,0.8)' }}>
              <button onClick={handleRefresh} disabled={refreshing}
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '9px 12px',
                  background: 'none', border: 'none', color: refreshing ? '#10b981' : 'rgba(255,255,255,0.85)',
                  cursor: 'pointer', fontSize: 13, borderRadius: 6 }}
                onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
                onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                ⟳ {refreshing ? 'Refreshing…' : 'Refresh Metadata'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => {
                setShowEdit(false);
                setCoverAddress('');
                setShowCoverEditor(true);
              }}>
                Change Cover Art
              </button>
              <button onClick={handleScanFolder} disabled={scanning}
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '9px 12px',
                  background: 'none', border: 'none', color: scanning ? '#10b981' : 'rgba(255,255,255,0.85)',
                  cursor: 'pointer', fontSize: 13, borderRadius: 6 }}
                onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
                onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                📂 {scanning ? 'Scanning…' : 'Scan Folder'}
              </button>
              <button onClick={() => { setShowEdit(false); setShowFixMatch(true); setSearchQ(showData.showName || ''); setSearchResults([]); setShowFixTrailer(false); }}
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '9px 12px',
                  background: 'none', border: 'none', color: 'rgba(255,255,255,0.85)',
                  cursor: 'pointer', fontSize: 13, borderRadius: 6 }}
                onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
                onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                🔍 Fix Match
              </button>
              {FixTrailer && (<button onClick={() => { setShowEdit(false); setShowFixTrailer(true); setShowFixMatch(false); }}
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '9px 12px',
                  background: 'none', border: 'none', color: 'rgba(255,255,255,0.85)',
                  cursor: 'pointer', fontSize: 13, borderRadius: 6 }}
                onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
                onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                🎬 Fix Trailer
              </button>)}
              <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '4px 8px' }} />
              <button onClick={handleDeleteShow}
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '9px 12px',
                  background: 'none', border: 'none', color: '#f87171',
                  cursor: 'pointer', fontSize: 13, borderRadius: 6 }}
                onMouseEnter={e => e.currentTarget.style.background = 'rgba(248,113,113,0.1)'}
                onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                🗑️ Remove from Library
              </button>
            </div>
          )}
        </div>
        {metadataStatus && <span role="status" style={{ color: 'white', background: '#1a1a2e',
          borderRadius: 6, padding: '6px 10px', fontSize: 12 }}>{metadataStatus}</span>}
        {(showFixMatch || showFixTrailer || showCoverEditor) && (
          <div style={{ position: 'absolute', top: 'calc(100% + 8px)', left: 0,
            width: 'min(100%, 460px)', maxHeight: 'calc(100dvh - 88px)', overflowY: 'auto', pointerEvents: 'auto' }}>
            {showCoverEditor && (
              <form onSubmit={saveCoverArt} style={{ display: 'grid', gap: 10, padding: 18,
                background: '#151527', border: '1px solid var(--border)', borderRadius: 10 }}>
                <label htmlFor="tv-cover-address">Cover image address from themoviedb.org</label>
                <input id="tv-cover-address" type="url" className="search-input" value={coverAddress}
                  onChange={event => setCoverAddress(event.target.value)} required
                  placeholder="https://image.tmdb.org/t/p/original/…" />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="submit" className="btn btn-primary" disabled={savingCover}>Save cover</button>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowCoverEditor(false)}>Cancel</button>
                </div>
              </form>
            )}
            {showFixMatch && (
              <div style={{ background: '#151527', borderRadius: 10,
                border: '1px solid rgba(99,102,241,0.3)', padding: 18 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.45)', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 12 }}>
                  Fix Match — Search TMDB
                </div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                  <input value={searchQ} onChange={e => setSearchQ(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSearch()}
                    placeholder="Search TMDB..."
                    style={{ flex: 1, minWidth: 0, padding: '8px 12px', background: 'rgba(255,255,255,0.07)',
                      border: '1px solid rgba(255,255,255,0.15)', borderRadius: 6, color: 'white', fontSize: 13, outline: 'none' }} />
                  <button onClick={handleSearch} disabled={searching}
                    style={{ padding: '8px 16px', background: 'var(--accent)', color: 'white', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
                    {searching ? '…' : 'Search'}
                  </button>
                  <button onClick={() => setShowFixMatch(false)}
                    style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.5)',
                      border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}>
                    Cancel
                  </button>
                </div>
                {searchResults.map(r => (
                  <div key={r.id} onClick={() => handleFixMatch(r.id)}
                    style={{ display: 'flex', gap: 12, padding: '8px 10px', borderRadius: 8, cursor: 'pointer',
                      marginBottom: 6, background: 'rgba(255,255,255,0.05)', alignItems: 'flex-start' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.1)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.05)'}>
                    {r.poster
                      ? <img src={r.poster} alt="" style={{ width: 46, height: 69, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }} />
                      : <div style={{ width: 46, height: 69, background: 'rgba(255,255,255,0.08)', borderRadius: 4, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>📺</div>
                    }
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, color: 'white' }}>{r.name || r.title}</div>
                      <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', marginBottom: 4 }}>{r.year} · TMDB #{r.id}</div>
                      {r.overview && <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{r.overview}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {FixTrailer && showFixTrailer && (
              <FixTrailer showName={show.showName} onStatus={setMetadataStatus} onCancel={() => setShowFixTrailer(false)}
                onSaved={url => {
                  setChosenTrailer(url);
                  trailer.choose(url);
                  setShowFixTrailer(false);
                }} />
            )}
          </div>
        )}
      </div>

      {/* Arrows */}
      {prevShow && (
        <button className="title-arrow" onClick={onPrev}
          style={{ position: 'absolute', top: '40%', left: 8, transform: 'translateY(-50%)', zIndex: 20,
            width: 44, height: 44, borderRadius: '50%', background: 'rgba(0,0,0,0.7)',
            border: '1px solid rgba(255,255,255,0.15)', color: 'white', cursor: 'pointer',
            fontSize: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(8px)' }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(99,102,241,0.8)'}
          onMouseLeave={e => e.currentTarget.style.background = 'rgba(0,0,0,0.7)'}>‹</button>
      )}
      {nextShow && (
        <button className="title-arrow" onClick={onNext}
          style={{ position: 'absolute', top: '40%', right: 8, transform: 'translateY(-50%)', zIndex: 20,
            width: 44, height: 44, borderRadius: '50%', background: 'rgba(0,0,0,0.7)',
            border: '1px solid rgba(255,255,255,0.15)', color: 'white', cursor: 'pointer',
            fontSize: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(8px)' }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(99,102,241,0.8)'}
          onMouseLeave={e => e.currentTarget.style.background = 'rgba(0,0,0,0.7)'}>›</button>
      )}

      {/* Bottom tab bar */}
      <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 10,
        background: activeTab ? 'rgba(10,10,20,0.92)' : 'transparent',
        backdropFilter: activeTab ? 'blur(12px)' : 'none',
        borderTop: activeTab ? '1px solid rgba(255,255,255,0.08)' : '1px solid transparent' }}>
        <div style={{ display: 'flex', justifyContent: 'space-around' }}>
          {[{ id: 'episodes', label: 'SEASONS' }, { id: 'suggested', label: 'SUGGESTED' }].map(t => (
            <button key={t.id} onClick={() => setActiveTab(activeTab === t.id ? null : t.id)}
              style={{ flex: 1, padding: '14px 0', background: 'none', border: 'none',
                cursor: 'pointer', fontSize: 11, fontWeight: 700, letterSpacing: 1.2,
                color: activeTab === t.id ? 'white' : 'rgba(255,255,255,0.25)',
                borderTop: activeTab === t.id ? '2px solid white' : '2px solid transparent',
                transition: 'color 0.15s, border-color 0.15s', textTransform: 'uppercase' }}>
              {t.label}
            </button>
          ))}
        </div>
        {activeTab && (
          <div style={{ maxHeight: '55vh', overflowY: 'auto', padding: '20px 48px 24px' }}
            onClick={() => setShowEdit(false)}>
            {activeTab === 'suggested' && <Suggested title={showData} library={library.tvShows || EMPTY_SHOWS} onOpen={onOpen} />}
            {activeTab === 'episodes' && (
              <div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px,1fr))', gap: 16 }}>
                  {seasons.map(s => (
                    <div key={s.num}
                      onClick={() => { setActiveSeason(activeSeason === s.num ? null : s.num); loadSeasonEpisodes(s.num); }}
                      style={{ cursor: 'pointer', borderRadius: 10, overflow: 'hidden',
                        border: activeSeason === s.num ? '2px solid var(--accent)' : '2px solid transparent',
                        background: 'rgba(255,255,255,0.05)' }}>
                      {s.thumbnail && <img src={resolveImg(s.thumbnail)} alt="" style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover' }} />}
                      <div style={{ padding: '8px 10px' }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: 'white' }}>Season {s.num}</div>
                        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>{s.episodeCount} ep</div>
                      </div>
                    </div>
                  ))}
                </div>
                {activeSeason !== null && (
                  <EpisodeList key={activeSeason} show={show.showName} season={activeSeason} episodes={episodesInOrder}
                    onOpen={episode => onSelect(episode, episodesInOrder)} onPlay={episode => onSelect(episode, 'play')} />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Shows Grid ────────────────────────────────────────────────────────────────
function ShowCard({ show, onClick }) {
  const item = {
    ...show, type: 'tvShows', title: show.showName,
    thumbnail: show.thumbnail, rating: show.rating, year: show.year,
    watchProviders: show.watchProviders, networks: show.networks,
    network: show.network, tvStatus: show.tvStatus,
    contentRating: show.contentRating, genres: show.genres,
  };

  return (
    <div data-alpha={show.showName}>
      <MediaCard landscape item={item} onClick={() => onClick(show)} />
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

// ── Alpha Grouped Grid ────────────────────────────────────────────────────────
function AlphaGroupedGrid({ items, getKey, renderItem }) {
  const firstOfLetter = React.useMemo(() => {
    const map = {};
    items.forEach((item, i) => {
      const k = (getKey(item) || '').toUpperCase().replace(/^(THE |A |AN )/, '');
      const letter = k[0] && /[A-Z]/.test(k[0]) ? k[0] : '#';
      if (!(letter in map)) map[letter] = i;
    });
    return map;
  }, [items, getKey]);

  return (
    <div className="landscape-card-grid library-grid">
      {items.map((item, i) => {
        const k = (getKey(item) || '').toUpperCase().replace(/^(THE |A |AN )/, '');
        const letter = k[0] && /[A-Z]/.test(k[0]) ? k[0] : '#';
        const isFirst = firstOfLetter[letter] === i;
        return (
          <div key={item.id || getKey(item)} id={isFirst ? `alpha-${letter}` : undefined}>
            {renderItem(item)}
          </div>
        );
      })}
    </div>
  );
}

// ── Alphabet Quick-Nav ────────────────────────────────────────────────────────
function AlphaNav({ items, getKey }) {
  const chars = ['#', ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ')];

  const available = new Set(items.map(i => {
    const k = (getKey(i) || '').toUpperCase().replace(/^(THE |A |AN )/, '');
    return k[0] && /[A-Z]/.test(k[0]) ? k[0] : '#';
  }));

  const scrollTo = (char) => {
    const el = document.getElementById(`alpha-${char}`);
    const scroller = document.querySelector('.main-content');
    if (!el || !scroller) return;
    const rect = el.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    scroller.scrollTo({ top: scroller.scrollTop + rect.top - scrollerRect.top - 20, behavior: 'smooth' });
  };

  return ReactDOM.createPortal(
    <div className="alpha-nav" style={{ position:'fixed', right:0, top:170, bottom:0, width:30,
      display:'flex', flexDirection:'column', justifyContent:'space-evenly',
      background:'rgba(0,0,0,0.7)', backdropFilter:'blur(8px)',
      zIndex:9999, userSelect:'none' }}>
      {chars.map(c => (
        <div key={c} onClick={() => available.has(c) && scrollTo(c)}
          style={{ textAlign:'center', fontSize:11, fontWeight:800, lineHeight:1,
            color: available.has(c) ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.15)',
            cursor: available.has(c) ? 'pointer' : 'default', padding:'1px 0' }}
          onMouseEnter={e => { if (available.has(c)) { e.currentTarget.style.color='#f59e0b'; e.currentTarget.style.fontSize='14px'; }}}
          onMouseLeave={e => { e.currentTarget.style.color=available.has(c)?'rgba(255,255,255,0.9)':'rgba(255,255,255,0.15)'; e.currentTarget.style.fontSize='11px'; }}>
          {c}
        </div>
      ))}
    </div>,
    document.body
  );
}

export function TVShowsPage({ onSelect, initialShow = null, onInitialShowConsumed }) {
  const { library, libraryCounts, scanFolders, loading, API, fetchLibrary, scanStatus, isAdmin } = useApp();
  const [selectedShow, setSelectedShow] = useState(null);
  useBack(Boolean(selectedShow), () => setSelectedShow(null));

  // When navigated here from search, open the show immediately
  useEffect(() => {
    if (initialShow) {
      setSelectedShow(initialShow);
      onInitialShowConsumed?.();
    }
  }, [initialShow]);
  const [tab, setTab]     = useState('library');
  const [genre, setGenre] = useState(null);
  const [genres, setGenres] = useState([]);
  const [streamingService, setStreamingService] = useState(null);
  const [networkShows, setNetworkShows] = useState([]);
  const [networkLoading, setNetworkLoading] = useState(false);

  const toShows = useCallback(episodes => showsOf(episodes, library.tvShows || []), [library.tvShows]);
  const openNetwork = async (group) => {
    setStreamingService(group.label);
    if (!group.fromDB || !group.colIds?.length) { setNetworkShows(group.shows || []); return; }
    setNetworkLoading(true);
    setNetworkShows([]);
    setNetworkShows(toShows(await loadCollectionItems(API, { sourceCollectionIds: group.colIds }).catch(() => [])));
    setNetworkLoading(false);
  };
  const closeNetwork = () => { setStreamingService(null); setNetworkShows([]); };

  // Each entry: names = keywords to match anywhere in the network/provider string
  // partial:true means match as substring (e.g. "Disney" catches "Disney Channel", "Disney XD", "Disney Jr")
  const STREAMING_SVCS = [
    { names:['netflix'],                               label:'Netflix',        bg:'#141414', color:'#fff' },
    { names:['disney'],                                label:'Disney+',        bg:'#0d2f7e', color:'#fff' },
    { names:['max','hbo'],                             label:'Max',            bg:'#002BE7', color:'#fff' },
    { names:['hulu'],                                  label:'Hulu',           bg:'#1CE783', color:'#000' },
    { names:['prime video','amazon prime','amazon'],   label:'Prime Video',    bg:'#00A8E1', color:'#fff' },
    { names:['apple tv'],                              label:'Apple TV+',      bg:'#1c1c1e', color:'#fff' },
    { names:['peacock'],                               label:'Peacock',        bg:'#000',    color:'#fff' },
    { names:['paramount'],                             label:'Paramount+',     bg:'#0064FF', color:'#fff' },
    { names:['tubi'],                                  label:'Tubi',           bg:'#FA5714', color:'#fff' },
    { names:['crunchyroll'],                           label:'Crunchyroll',    bg:'#F47521', color:'#fff' },
    { names:['shudder'],                               label:'Shudder',        bg:'#0F0F0F', color:'#00FF94' },
    { names:['mubi'],                                  label:'MUBI',           bg:'#1F2936', color:'#fff' },
    { names:['starz'],                                 label:'Starz',          bg:'#000',    color:'#fff' },
    { names:['showtime'],                              label:'Showtime',       bg:'#CC0000', color:'#fff' },
    { names:['amc'],                                   label:'AMC',            bg:'#000',    color:'#fff' },
    { names:['plex'],                                  label:'Plex',           bg:'#E5A00D', color:'#000' },
    { names:['roku'],                                  label:'Roku',           bg:'#6C1D45', color:'#fff' },
    { names:['fubo'],                                  label:'fuboTV',         bg:'#FA4616', color:'#fff' },
    { names:['espn'],                                  label:'ESPN+',          bg:'#CC0000', color:'#fff' },
    { names:[' abc','abc ','abc,','(abc)'],             label:'ABC',            bg:'#000',    color:'#fff' },
    { names:['nbc'],                                   label:'NBC',            bg:'#fff',    color:'#000' },
    { names:['cbs'],                                   label:'CBS',            bg:'#fff',    color:'#000' },
    { names:['fox'],                                   label:'Fox',            bg:'#000',    color:'#fff' },
    { names:['the cw','cw network'],                   label:'The CW',         bg:'#228B22', color:'#fff' },
    { names:[' fx','fx ','fx,','fxx'],                 label:'FX',             bg:'#000',    color:'#fff' },
    { names:['usa network'],                           label:'USA Network',    bg:'#001489', color:'#fff' },
    { names:['syfy'],                                  label:'Syfy',           bg:'#1b1b3a', color:'#fff' },
    { names:['adult swim'],                            label:'Adult Swim',     bg:'#000',    color:'#fff' },
    { names:['comedy central'],                        label:'Comedy Central', bg:'#fff',    color:'#000' },
    { names:['cartoon network'],                       label:'Cartoon Network',bg:'#fff',    color:'#000' },
    { names:['nickelodeon','nick jr','nick at nite'],  label:'Nickelodeon',    bg:'#FF6D00', color:'#fff' },
    { names:['lifetime'],                              label:'Lifetime',       bg:'#8B0000', color:'#fff' },
    { names:['hallmark'],                              label:'Hallmark',       bg:'#4a1c5c', color:'#fff' },
    { names:['discovery'],                             label:'Discovery',      bg:'#005A9C', color:'#fff' },
    { names:['history'],                               label:'History',        bg:'#333',    color:'#fff' },
    { names:['national geographic','nat geo'],         label:'Nat Geo',        bg:'#FFCC00', color:'#000' },
    { names:['food network'],                          label:'Food Network',   bg:'#FF6600', color:'#fff' },
    { names:['hgtv'],                                  label:'HGTV',           bg:'#006400', color:'#fff' },
    { names:['tlc'],                                   label:'TLC',            bg:'#1E90FF', color:'#fff' },
    { names:['bravo'],                                 label:'Bravo',          bg:'#8B008B', color:'#fff' },
    { names:['vh1'],                                   label:'VH1',            bg:'#FF69B4', color:'#fff' },
    { names:['mtv'],                                   label:'MTV',            bg:'#000',    color:'#fff' },
    { names:['tnt'],                                   label:'TNT',            bg:'#003F7F', color:'#fff' },
    { names:['tbs'],                                   label:'TBS',            bg:'#003F7F', color:'#fff' },
    { names:['truetv','trutv'],                        label:'truTV',          bg:'#FF4500', color:'#fff' },
    { names:['bbc'],                                   label:'BBC',            bg:'#BB1919', color:'#fff' },
    { names:['itv'],                                   label:'ITV',            bg:'#005F8F', color:'#fff' },
    { names:['channel 4'],                             label:'Channel 4',      bg:'#2E1A47', color:'#fff' },
    { names:['sky'],                                   label:'Sky',            bg:'#0072CE', color:'#fff' },
    { names:['funimation'],                            label:'Funimation',     bg:'#400080', color:'#fff' },
  ];



  const getServiceForShow = (item) => {
    // Collect all network/provider strings for this item
    const all = [
      ...(item?.watchProviders || []),
      ...(item?.networks || []),
      item?.network,
      item?.studio,
    ].filter(Boolean).map(s => s.toLowerCase());

    for (const svc of STREAMING_SVCS) {
      for (const keyword of svc.names) {
        const kw = keyword.toLowerCase().trim();
        if (all.some(s => s.includes(kw))) return svc.label;
      }
    }
    return null;
  };

  const streamingGroups = useMemo(() => {
    const groups = {};
    (library.tvShows||[]).forEach(show => {
      const svc = getServiceForShow(show);
      if (!svc) return;
      if (!groups[svc]) groups[svc] = { label: svc, shows: [], svc: STREAMING_SVCS.find(s=>s.label===svc) };
      if (!groups[svc].shows.find(s => s.showName === show.showName)) groups[svc].shows.push(show);
    });
    return Object.values(groups).sort((a,b) => b.shows.length - a.shows.length);
  }, [library.tvShows]);
  const [tvCollections, setTvCollections] = useState([]);

  useEffect(() => {
    if (!API) return;
    fetch(`${API}/collections?mediaType=tvShows&slim=1`)
      .then(r => r.json())
      .then(d => {
        const cols = d.collections || [];
        const genreFiltered = cols.filter(c => c.type === 'auto-genre' && !c.name.includes('/') && !c.name.includes('|') && c.mediaIds.length >= 3);
        const genreDeduped = Object.values(genreFiltered.reduce((acc, c) => {
          if (!acc[c.name] || c.mediaIds.length > acc[c.name].mediaIds.length) acc[c.name] = c;
          return acc;
        }, {}));
        setGenres(genreDeduped.sort((a,b) => b.mediaIds.length - a.mediaIds.length));
        const tvCols = cols.filter(c => c.mediaType === 'tvShows' || c.mediaType === 'mixed' || !c.mediaType);
        // Do not wait for legacy franchise/network entries. The builder also
        // creates real decade, year, rating, and franchise collections.
        const generatedCollections = tvCols.filter(c => c.type !== 'auto-genre');
        setTvCollections(generatedCollections.length > 0 ? generatedCollections : tvCols.filter(c => c.type === 'auto-genre'));
      }).catch(() => {});
  }, [API]);
  const browser = useCollectionBrowser({ API, collections: tvCollections, prepare: toShows });
  // Provider normalization — merge variants into canonical names
  const CANONICAL = { 'Plex Channel':'Plex','Amazon Prime Video':'Prime Video','Amazon Prime Video with Ads':'Prime Video','Amazon Prime Video Free with Ads':'Prime Video','Disney Plus':'Disney+','DisneyNOW':'Disney+','Disney Channel':'Disney+','HBO Max':'Max','HBO':'Max','Peacock Premium':'Peacock','Peacock Premium Plus':'Peacock','Tubi TV':'Tubi','Paramount Plus':'Paramount+','Paramount+ with Showtime':'Paramount+','Discovery Plus':'Discovery+','Discovery +':'Discovery+','Discovery+ Amazon Channel':'Discovery+','Netflix basic with Ads':'Netflix','Britbox Apple TV Channel':'BritBox','AMC+':'AMC','Midnight Pulp Amazon Channel':'Prime Video','Dove Amazon Channel':'Prime Video','HBO Max Amazon Channel':'Max','Shout! Factory Amazon Channel':'Shout! Factory TV','Best tv ever Amazon Channel':'Prime Video' };
  const normProv = (n) => {
    if (!n) return n;
    const exact = CANONICAL[n]; if (exact) return exact;
    const lower = n.toLowerCase();
    if (lower.includes(' amazon channel')) return normProv(n.replace(/ amazon channel/i,'').trim());
    if (lower.includes(' apple tv channel')) return normProv(n.replace(/ apple tv channel/i,'').trim());
    if (lower.includes(' roku premium channel')) return normProv(n.replace(/ roku premium channel/i,'').trim());
    if (lower.includes(' roku channel') && n !== 'The Roku Channel') return normProv(n.replace(/ roku channel/i,'').trim());
    return n;
  };

  // Combine streamingGroups (from watchProviders) + network AND streaming DB collections with normalization
  const allNetworkGroups = useMemo(() => {
    const combined = {};
    streamingGroups.forEach(g => {
      const key = normProv(g.label);
      if (!combined[key]) combined[key] = { label: key, shows: [], svc: g.svc, allMediaIds: new Set(), colIds: [], fromDB: false };
      combined[key].shows.push(...g.shows);
    });
    tvCollections.filter(c => c.type === 'network' || c.type === 'streaming').forEach(col => {
      const key = normProv(col.name);
      if (!combined[key]) {
        const svc = STREAMING_SVCS.find(s => s.names.some(n => key.toLowerCase().includes(n.toLowerCase())));
        combined[key] = { label: key, shows: [], svc, allMediaIds: new Set(), colIds: [], fromDB: true };
      }
      if (normProv(col.name) === key) {
        combined[key].colIds.push(col.id);
        (col.mediaIds || []).forEach(id => combined[key].allMediaIds.add(id));
        // Track per-collection showCounts to pick the right one
        combined[key]._showCounts = combined[key]._showCounts || [];
        combined[key]._showCounts.push(col.showCount || 0);
        combined[key].fromDB = true;
      }
    });
    return Object.values(combined).map(g => ({
      ...g,
      colIds: [...new Set(g.colIds)],
      // For TV: use max showCount across merged collections (avoids double-counting)
      count: g.shows.length || (g._showCounts?.length ? Math.max(...g._showCounts) : g.allMediaIds.size),
    })).sort((a, b) => b.count - a.count);
  }, [streamingGroups, tvCollections]);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');

  // Server now returns pre-grouped shows directly — no client-side grouping needed
  const allShowsRaw = useMemo(() => library.tvShows || [], [library.tvShows]);
  const shows = allShowsRaw;

  const handleAddFolder = async () => {
    const result = await window.electron?.openFolderDialog();
    if (!result?.canceled && result?.filePaths?.length) {
      await scanFolders(result.filePaths, 'tvShows');
    }
  };

  const FILTERS = ['All', 'A-Z', 'By Rating'];
  const filtered = useMemo(() => [...shows]
    .filter(s => !search || s.showName.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      if (filter === 'A-Z')       return a.showName.localeCompare(b.showName);
      if (filter === 'By Rating') return (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0);
      return 0;
    }), [shows, search, filter]);
  const genreShows = useMemo(() => {
    const wanted = String(genre?.name || '').toLowerCase();
    return genre ? shows.filter(show => (show.genres || []).some(value => String(value).toLowerCase() === wanted)) : EMPTY_SHOWS;
  }, [shows, genre]);

  // What the banner plays: the shows on the page, or those behind it where the page only leads to them.
  const banner = [
    { on: tab === 'categories' && genre, items: genreShows, label: genre?.name },
    { on: tab === 'networks' && streamingService && networkShows.length, items: networkShows, label: streamingService },
    { on: tab === 'collections' && browser.featured.length, items: browser.featured, label: browser.featuredName },
    { on: tab === 'library', items: filtered },
  ].find(({ on }) => on) || { items: shows };

  const [tvVisible, setTvVisible] = React.useState(200);
  const gridRef = React.useRef(null);
  const visibleFiltered = useMemo(() => filtered.slice(0, tvVisible), [filtered, tvVisible]);
  React.useEffect(() => { setTvVisible(200); }, [filtered]);

  if (selectedShow) {
    const currentIdx = banner.items.findIndex(s => s.showName === selectedShow.showName);
    const prevShow = banner.items[currentIdx - 1] || null;
    const nextShow = currentIdx >= 0 ? banner.items[currentIdx + 1] || null : null;
    return (
      <ShowDetail
        key={selectedShow.showName}
        show={selectedShow}
        onBack={() => setSelectedShow(null)}
        onSelect={onSelect}
        prevShow={prevShow}
        nextShow={nextShow}
        onOpen={setSelectedShow}
        onPrev={() => setSelectedShow(prevShow)}
        onNext={() => setSelectedShow(nextShow)}
      />
    );
  }

  const showCard = show => <ShowCard key={show.id || show.showName} show={show} onClick={setSelectedShow} />;
  return (
    <>
    <div className="page library-page" style={{ position:'relative', zIndex:0 }}>
      <IdleTrailerRotation items={banner.items} label={banner.label} mediaType="tvShows" onOpen={setSelectedShow} viewKey={`${tab}:${banner.label || ''}`} hero head={(
        <LibraryHead title="TV Shows" tabs={LIBRARY_TABS} tab={tab}
          count={`${(libraryCounts?.tvShows || shows.length).toLocaleString()} series · ${(libraryCounts?.tvShows_episodes || shows.reduce((s,sh)=>s+(sh.episodeCount||0),0)).toLocaleString()} episodes`}
          onTab={id => { setTab(id); setGenre(null); browser.reset(); closeNetwork(); }} />
      )} />

      {/* LIBRARY */}
      {tab === 'library' && (<>
        {scanStatus && (
          <div style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 16px',
            background:'rgba(99,102,241,0.15)', border:'1px solid rgba(99,102,241,0.3)',
            borderRadius:8, marginBottom:12, fontSize:13, color:'rgba(255,255,255,0.85)' }}>
            <div style={{ width:16, height:16, border:'2px solid var(--accent)',
              borderTopColor:'transparent', borderRadius:'50%',
              animation:'spin 0.8s linear infinite', flexShrink:0 }} />
            <span>{scanStatus.message}</span>
          </div>
        )}
        <div className="filter-bar">
          {FILTERS.map(f => <button key={f} className={`filter-chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>{f}</button>)}
        </div>

        {shows.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">📺</div>
            <h3>No TV shows yet</h3>
            <p>{isAdmin ? 'Add folders containing your TV show files.' : 'No TV shows are shared with you yet.'}</p>
            {isAdmin && <button className="btn btn-primary" onClick={handleAddFolder}><FolderOpen size={16} /> Add TV Folder</button>}
          </div>
        ) : (
          <AlphaGroupedGrid items={filtered} getKey={s => s.showName}
            renderItem={show => <ShowCard show={show} onClick={setSelectedShow} />} />
        )}
      </>)}

      {tab === 'collections' && <CollectionBrowser browser={browser} one="show" many="shows" renderItem={showCard} />}

      {tab === 'networks' && (
        <NetworkBrowser groups={allNetworkGroups} opened={streamingService} items={networkShows} loading={networkLoading} one="show" many="shows" isAdmin={isAdmin}
          onOpen={openNetwork} onClose={closeNetwork} renderItem={showCard} />
      )}

      {tab === 'categories' && (genre ? (
        <>
          <BrowseHead name={genre.name} count={counted(genreShows.length, 'show')} back="Categories" onBack={() => setGenre(null)} />
          <BrowseTitles items={genreShows} renderItem={showCard} />
        </>
      ) : <GenreCategoryGrid genres={genres} mediaType="tvShows" one="show" many="shows" isAdmin={isAdmin} onSelect={setGenre} />)}
    </div>
    {tab === 'library' && <AlphaNav items={filtered} getKey={s => s.showName} />}
    </>
  );
}

export default TVShowsPage;
