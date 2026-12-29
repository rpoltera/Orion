import React, { useState, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { useApp } from '../contexts/AppContext';
import CollectionBrowser from '../components/CollectionBrowser';
import NetworkBrowser from '../components/NetworkBrowser';
import { BrowseHead, BrowseTitles, counted } from '../components/Browse';
import useCollectionBrowser from '../hooks/useCollectionBrowser';
import { loadCollectionItems } from '../utils/collectionFolders';
import MediaCard from '../components/MediaCard';
import { LIBRARY_TABS } from '../utils/libraryTabs';
import { LibraryHead } from '../components/Banner';
import { IdleTrailerRotation } from '../components/TrailerPreviews';
import ScrollableGrid from '../components/ScrollableGrid';
import GenreCategoryGrid from '../components/GenreCategoryGrid';
import { FolderOpen, Grid, List } from 'lucide-react';


// ── Flat Grid — all movies in one continuous grid ────────────────
function FlatGrid({ items, renderItem, getKey }) {
  // Build a ref map so AlphaNav can scroll to first item of each letter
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
    <div>
      <div className="landscape-card-grid library-grid">
        {items.map((item, i) => {
          const k = (getKey(item) || '').toUpperCase().replace(/^(THE |A |AN )/, '');
          const letter = k[0] && /[A-Z]/.test(k[0]) ? k[0] : '#';
          const isFirst = firstOfLetter[letter] === i;
          return (
            <div key={item.id || i} id={isFirst ? `alpha-${letter}` : undefined}>
              {renderItem(item)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Alphabet Quick-Nav ────────────────────────────────────────────────────────
function AlphaNav({ items, allItems, getKey, onJump }) {
  const chars = ['#', ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ')];

  // Availability based on full list
  const available = new Set((allItems || items).map(i => {
    const k = (getKey(i) || '').toUpperCase().replace(/^(THE |A |AN )/, '');
    return k[0] && /[A-Z]/.test(k[0]) ? k[0] : '#';
  }));

  // Index of first item per letter in full list
  const firstIndexOf = React.useMemo(() => {
    const map = {};
    (allItems || items).forEach((item, i) => {
      const k = (getKey(item) || '').toUpperCase().replace(/^(THE |A |AN )/, '');
      const letter = k[0] && /[A-Z]/.test(k[0]) ? k[0] : '#';
      if (!(letter in map)) map[letter] = i;
    });
    return map;
  }, [allItems, items, getKey]);

  const scrollTo = (char) => {
    const idx = firstIndexOf[char];
    if (idx === undefined) return;
    // Load all items so the target element exists in DOM
    onJump && onJump(idx);
    // Wait for React to render then scroll
    const doScroll = () => {
      const el = document.getElementById(`alpha-${char}`);
      const scroller = document.querySelector('.main-content');
      if (el && scroller) {
        const rect = el.getBoundingClientRect();
        const scrollerRect = scroller.getBoundingClientRect();
        scroller.scrollTo({ top: scroller.scrollTop + rect.top - scrollerRect.top - 20, behavior: 'smooth' });
      }
    };
    // Two attempts — one fast, one after longer render time
    setTimeout(doScroll, 80);
    setTimeout(doScroll, 300);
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

const titleKey = movie => (movie.title || '').replace(/^(the |a |an )/i, '').toLowerCase();
const byTitle = (a, b) => titleKey(a).localeCompare(titleKey(b));
const highestFirst = value => (a, b) => value(b) - value(a) || byTitle(a, b);

// One order for each button above the movies.
const MOVIE_ORDERS = {
  'All':            byTitle,
  'Recently Added': highestFirst(movie => Date.parse(movie.addedAt) || 0),
  'A-Z':            byTitle,
  'By Year':        highestFirst(movie => Number(movie.year) || 0),
  'By Rating':      highestFirst(movie => parseFloat(movie.rating) || 0),
};
const SORT_FILTERS = Object.keys(MOVIE_ORDERS);

// Home's "See All" beside Recent Movies asks for its own order once.
function takeRequestedOrder() {
  const wanted = sessionStorage.getItem('orion_movies_sort');
  sessionStorage.removeItem('orion_movies_sort');
  return MOVIE_ORDERS[wanted] ? wanted : 'All';
}

export default function MoviesPage({ onSelect }) {
  const { library, scanFolders, loading, API, scanStatus, isAdmin } = useApp();
  const [tab, setTab]           = useState('library');
  const [streamingService, setStreamingService] = useState(null);
  const [networkMovies, setNetworkMovies] = useState([]);
  const [networkLoading, setNetworkLoading] = useState(false);

  const openNetwork = async (group) => {
    setStreamingService(group.label);
    if (!group.fromDB || !group.colIds?.length) { setNetworkMovies(group.movies || []); return; }
    setNetworkLoading(true);
    setNetworkMovies([]);
    setNetworkMovies(await loadCollectionItems(API, { sourceCollectionIds: group.colIds }).catch(() => []));
    setNetworkLoading(false);
  };
  const closeNetwork = () => { setStreamingService(null); setNetworkMovies([]); };

  // Detect streaming service for a movie item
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



  const getServicesForItem = (item) => {
    const all = [...(item?.watchProviders||[]), ...(item?.studios||[])].filter(Boolean);
    const matched = [];
    for (const svc of STREAMING_SVCS) {
      for (const name of svc.names) {
        if (all.some(s => s?.toLowerCase().includes(name.toLowerCase()))) {
          matched.push(svc.label);
          break;
        }
      }
    }
    return matched;
  };

  // Build streaming groups from movies — a movie can appear in multiple groups
  const streamingGroups = useMemo(() => {
    const groups = {};
    (library.movies||[]).forEach(m => {
      const svcs = getServicesForItem(m);
      svcs.forEach(svcLabel => {
        if (!groups[svcLabel]) groups[svcLabel] = { label: svcLabel, movies: [], svc: STREAMING_SVCS.find(s=>s.label===svcLabel) };
        groups[svcLabel].movies.push(m);
      });
    });
    return Object.values(groups).sort((a,b) => b.movies.length - a.movies.length);
  }, [library.movies]);
  const [sortFilter, setSortFilter] = useState(takeRequestedOrder);
  const [viewMode, setViewMode] = useState('grid');
  const [selectedGenre, setSelectedGenre] = useState(null);
  const [selectedRating, setSelectedRating] = useState(null);
  const [collections, setCollections] = useState([]);
  const [genres, setGenres]           = useState([]);

  const [allCols, setAllCols] = useState([]);

  useEffect(() => {
    if (!API) return;
    fetch(`${API}/collections?mediaType=movies&slim=1`)
      .then(r => r.json())
      .then(d => { setAllCols(d.collections || []); })
      .catch(() => {});
  }, [API]);

  useEffect(() => {
    if (!allCols.length) return;
    // Collections come from the server's database. Do not hide them while
    // the paged movie library is still loading in the browser.
    const movieCols = allCols.filter(c => c.mediaType === 'movies' || c.mediaType === 'mixed' || !c.mediaType);
    const generatedCollections = movieCols.filter(c => c.type !== 'auto-genre');
    const genreCols = movieCols.filter(c => c.type === 'auto-genre');
    setCollections(generatedCollections.length > 0 ? generatedCollections : genreCols);
    const genreFiltered = genreCols.filter(c => !c.name.includes('/') && !c.name.includes('|') && (c.mediaIds||[]).length >= 5);
    const genreDeduped = Object.values(genreFiltered.reduce((acc, c) => {
      if (!acc[c.name] || c.mediaIds.length > acc[c.name].mediaIds.length) acc[c.name] = c;
      return acc;
    }, {}));
    setGenres(genreDeduped.sort((a,b) => b.mediaIds.length - a.mediaIds.length));
  }, [allCols]);

  const browser = useCollectionBrowser({ API, collections });

  // Provider normalization map
  const CANONICAL = { 'Plex Channel':'Plex','Amazon Prime Video':'Prime Video','Amazon Prime Video with Ads':'Prime Video','Amazon Prime Video Free with Ads':'Prime Video','Disney Plus':'Disney+','DisneyNOW':'Disney+','Disney Channel':'Disney+','HBO Max':'Max','HBO':'Max','Peacock Premium':'Peacock','Peacock Premium Plus':'Peacock','Tubi TV':'Tubi','Paramount Plus':'Paramount+','Discovery Plus':'Discovery+','Discovery +':'Discovery+','Netflix basic with Ads':'Netflix','Britbox Apple TV Channel':'BritBox','AMC+':'AMC','Midnight Pulp Amazon Channel':'Prime Video','Dove Amazon Channel':'Prime Video','HBO Max Amazon Channel':'Max','Best tv ever Amazon Channel':'Prime Video' };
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

  // Combine streamingGroups (watchProviders) + network DB collections with normalization
  const allNetworkGroups = useMemo(() => {
    const combined = {};
    streamingGroups.forEach(g => {
      const key = normProv(g.label);
      if (!combined[key]) combined[key] = { label: key, movies: [], svc: g.svc, colIds: [], fromDB: false, mediaIdSet: new Set() };
      combined[key].movies.push(...(g.movies || []));
    });
    const networkCols = allCols.filter(c => (c.type === 'network' || c.type === 'streaming') && (c.mediaType === 'movies' || c.mediaType === 'mixed' || !c.mediaType));
    networkCols.forEach(col => {
      const key = normProv(col.name);
      if (!combined[key]) {
        const svc = STREAMING_SVCS.find(s => s.names.some(n => key.toLowerCase().includes(n.toLowerCase())));
        combined[key] = { label: key, movies: [], svc, colIds: [], fromDB: true, mediaIdSet: new Set() };
      }
      combined[key].colIds.push({ id: col.id, count: col.count || 0 });
      combined[key].fromDB = true;
    });
    return Object.values(combined).map(g => {
      const sortedColIds = g.colIds.sort((a,b)=>(b.count||0)-(a.count||0));
      return {
        ...g,
        colIds: sortedColIds.map(c=>c.id),
        count: Math.max(g.movies.length, sortedColIds[0]?.count || 0),
      };
    }).sort((a, b) => b.count - a.count);
  }, [streamingGroups, allCols]);

  const handleAddFolder = async () => {
    if (window.electron?.openFolderDialog) {
      const result = await window.electron.openFolderDialog();
      if (!result?.canceled && result?.filePaths?.length) {
        await scanFolders(result.filePaths, 'movies');
      }
    } else {
      const path = window.prompt('Enter folder path:');
      if (path) await scanFolders([path], 'movies');
    }
  };

  // Filtered movie list for Library tab
  const filteredMovies = useMemo(() => {
    let list = [...(library.movies || [])];
    if (selectedGenre) {
      const ids = new Set(selectedGenre.mediaIds || []);
      list = list.filter(m => ids.has(m.id));
    }
    if (selectedRating) {
      list = list.filter(m => (m.contentRating || '').toUpperCase() === selectedRating);
    }
    return list.sort(MOVIE_ORDERS[sortFilter]);
  }, [library.movies, selectedGenre, selectedRating, sortFilter]);

  const genreMovies = useMemo(() => {
    if (!selectedGenre) return [];
    const ids = new Set(selectedGenre.mediaIds || []);
    return (library.movies || []).filter(movie => ids.has(movie.id))
      .sort((a, b) => (b.rating || 0) - (a.rating || 0));
  }, [library.movies, selectedGenre]);

  // What the banner plays: the titles on the page, or those behind it where the page only leads to them.
  const banner = [
    { on: tab === 'categories' && selectedGenre, items: genreMovies, label: selectedGenre?.name },
    { on: tab === 'networks' && streamingService && networkMovies.length, items: networkMovies, label: streamingService },
    { on: tab === 'collections' && browser.featured.length, items: browser.featured, label: browser.featuredName },
    { on: tab === 'library', items: filteredMovies },
  ].find(({ on }) => on) || { items: library.movies || [] };

  const [visibleCount, setVisibleCount] = React.useState(200);

  const visibleMovies = useMemo(() => {
    return filteredMovies.slice(0, visibleCount);
  }, [filteredMovies, visibleCount]);

  React.useEffect(() => { setVisibleCount(200); }, [filteredMovies]);

  // Infinite scroll — load 100 more movies when user nears bottom
  React.useEffect(() => {
    const scroller = document.querySelector('.main-content');
    if (!scroller) return;
    const onScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = scroller;
      if (scrollTop + clientHeight >= scrollHeight - 800) {
        setVisibleCount(c => Math.min(c + 100, filteredMovies.length));
      }
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [filteredMovies.length]);

  const gridRef = React.useRef(null);

  return (
    <>
    <div className="page library-page orion-banner-page">
      <IdleTrailerRotation items={banner.items} label={banner.label} mediaType="movies" onOpen={movie => onSelect?.(movie, banner.items)} onPlay={movie => onSelect?.(movie, 'play')} viewKey={`${tab}:${banner.label || ''}`} hero head={(
        <LibraryHead title="Movies" count={`${(library.movies || []).length.toLocaleString()} titles`} tabs={LIBRARY_TABS} tab={tab}
          onTab={id => { setTab(id); browser.reset(); setSelectedGenre(null); closeNetwork(); }}>
          {isAdmin && <button className="btn btn-secondary btn-sm" onClick={handleAddFolder} disabled={loading.movies}>
            <FolderOpen size={14} /> Add Folder
          </button>}
          <button className="btn btn-secondary btn-sm" onClick={() => setViewMode(v => v==='grid'?'list':'grid')}
            aria-label={viewMode==='grid' ? 'Show as a list' : 'Show as a grid'}>
            {viewMode==='grid'?<List size={14}/>:<Grid size={14}/>}
          </button>
        </LibraryHead>
      )} />

      {/* ── LIBRARY TAB ── */}
      {tab === 'library' && (
        <>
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
            {SORT_FILTERS.map(f => (
              <button key={f} className={`filter-chip ${sortFilter===f?'active':''}`} onClick={() => setSortFilter(f)}>{f}</button>
            ))}
          </div>

          {/* Content Rating Filter */}
          <div className="filter-bar" style={{ marginTop: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: 1, textTransform: 'uppercase', alignSelf: 'center', marginRight: 4 }}>Rating:</span>
            {[null, 'G', 'PG', 'PG-13', 'R', 'NC-17', 'TV-G', 'TV-PG', 'TV-14', 'TV-MA'].map(r => {
              const ratingColors = { 'G': '#10b981', 'PG': '#3b82f6', 'PG-13': '#f59e0b', 'R': '#ef4444', 'NC-17': '#7c3aed', 'TV-G': '#10b981', 'TV-PG': '#3b82f6', 'TV-14': '#f59e0b', 'TV-MA': '#ef4444' };
              const color = r ? ratingColors[r] || 'var(--accent)' : null;
              const active = selectedRating === r;
              return (
                <button key={r||'all'} onClick={() => setSelectedRating(r)}
                  style={{ padding: '3px 10px', borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                    border: `1px solid ${active ? (color||'var(--accent)') : 'var(--border)'}`,
                    background: active ? (color ? color+'22' : 'var(--accent)22') : 'transparent',
                    color: active ? (color||'var(--accent)') : 'var(--text-muted)' }}>
                  {r || 'All'}
                </button>
              );
            })}
          </div>



          {filteredMovies.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">🎬</div>
              <h3>No movies yet</h3>
              <p>{isAdmin ? 'Click "Add Folder" to scan a directory for movie files.' : 'No movies are shared with you yet.'}</p>
              {isAdmin && <button className="btn btn-primary" onClick={handleAddFolder}><FolderOpen size={16} /> Add Movie Folder</button>}
            </div>
          ) : (
            <>
              <FlatGrid items={visibleMovies} getKey={m => m.title}
                renderItem={movie => <MediaCard landscape item={movie} onClick={() => onSelect?.(movie, filteredMovies)} />} />
              {visibleCount < filteredMovies.length && (
                <div style={{ textAlign:'center', padding:'24px 0', color:'var(--text-muted)', fontSize:13 }}>
                  Showing {visibleMovies.length} of {filteredMovies.length} movies — scroll down to load more
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'collections' && (
        <CollectionBrowser browser={browser} one="movie" many="movies"
          renderItem={movie => <MediaCard landscape key={movie.id} item={movie} onClick={() => onSelect?.(movie, browser.items)} />} />
      )}

      {tab === 'networks' && (
        <NetworkBrowser groups={allNetworkGroups} opened={streamingService} items={networkMovies} loading={networkLoading} one="movie" many="movies" isAdmin={isAdmin}
          onOpen={openNetwork} onClose={closeNetwork}
          renderItem={movie => <MediaCard landscape key={movie.id} item={movie} onClick={() => onSelect?.(movie, networkMovies)} />} />
      )}

      {tab === 'categories' && (selectedGenre ? (
        <>
          <BrowseHead name={selectedGenre.name} count={counted(genreMovies.length, 'movie')} back="Categories" onBack={() => setSelectedGenre(null)} />
          <BrowseTitles items={genreMovies} renderItem={movie => <MediaCard landscape key={movie.id} item={movie} onClick={() => onSelect?.(movie, genreMovies)} />} />
        </>
      ) : <GenreCategoryGrid genres={genres} mediaType="movies" one="movie" many="movies" isAdmin={isAdmin} onSelect={setSelectedGenre} />)}
    </div>
    {tab === 'library' && MOVIE_ORDERS[sortFilter] === byTitle && <AlphaNav items={visibleMovies} allItems={filteredMovies} getKey={m => m.title}
      onJump={idx => setVisibleCount(prev => Math.max(prev, idx + 200))} />}
    </>
  );
}
