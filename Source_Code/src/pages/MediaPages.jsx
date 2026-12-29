import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../contexts/AppContext';
import MediaCard from '../components/MediaCard';
import { LibraryHead } from '../components/Banner';
import { BrowseGrid, BrowseHead, BrowseTile, counted } from '../components/Browse';
import { pictureUrl } from '../utils/pictureUrl';
import LibraryBanner from '../components/LibraryBanner';
import { hasClip } from '../components/SilentClip';
import { musicVideoArtistKey } from '../utils/artistKey';
import { FolderOpen, Grid } from 'lucide-react';

const API = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? `${window.location.origin}/api` : `${window.location.origin}/api`;

// ─── Music Page ───────────────────────────────────────────────────────────────
export function MusicPage({ onSelect }) {
  const { library, scanFolders, loading, playMedia, isAdmin } = useApp();
  const tracks = library.music || [];
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [sortBy, setSortBy] = useState('title');

  const handleAddFolder = async () => {
    const result = await window.electron?.openFolderDialog();
    if (!result?.canceled && result?.filePaths?.length) {
      await scanFolders(result.filePaths, 'music');
    }
  };

  // A song in the banner comes with its music video, or another one by the same artist
  const videoFor = React.useMemo(() => {
    const byArtist = new Map();
    for (const video of (library.musicVideos || []).filter(hasClip)) {
      const artist = musicVideoArtistKey(video.artist);
      byArtist.set(artist, [...(byArtist.get(artist) || []), video]);
    }
    return track => { const videos = byArtist.get(musicVideoArtistKey(track.artist)) || []; return videos.find(({ title }) => title === track.title) || videos[0]; };
  }, [library.musicVideos]);

  // Build genre list
  const genres = React.useMemo(() => {
    const set = new Set();
    tracks.forEach(t => (t.genres || []).forEach(g => set.add(g)));
    return ['All', ...Array.from(set).sort()];
  }, [tracks]);

  const filtered = React.useMemo(() => {
    let items = selectedGenre === 'All' ? tracks : tracks.filter(t => (t.genres || []).includes(selectedGenre));
    return [...items].sort((a, b) => {
      if (sortBy === 'artist') return (a.artist || '').localeCompare(b.artist || '') || (a.title || '').localeCompare(b.title || '');
      if (sortBy === 'album')  return (a.album  || '').localeCompare(b.album  || '') || (a.title || '').localeCompare(b.title || '');
      if (sortBy === 'genre')  return ((a.genres||[])[0]||'').localeCompare((b.genres||[])[0]||'');
      if (sortBy === 'year')   return (b.year||0) - (a.year||0);
      return (a.title || '').replace(/^(the |a |an )/i,'').localeCompare((b.title || '').replace(/^(the |a |an )/i,''));
    });
  }, [tracks, selectedGenre, sortBy]);

  return (
    <div className="page orion-banner-page">
      <LibraryBanner name="Featured music" items={tracks} clipOf={videoFor}
        onPlay={track => playMedia({ ...track, type: 'music' }, filtered.map(t => ({ ...t, type: 'music' })))}
        head={(
          <LibraryHead title="Music" count={`${filtered.length.toLocaleString()} tracks${selectedGenre !== 'All' ? ` · ${selectedGenre}` : ''}`}>
            {isAdmin && <button className="btn btn-secondary btn-sm" onClick={handleAddFolder} disabled={loading.music}>
              <FolderOpen size={14} /> Add Folder
            </button>}
          </LibraryHead>
        )} />
      <div style={{ padding:'0 48px 24px' }}>
        {/* Sort + Genre row */}
        <div style={{ display:'flex', alignItems:'center', gap:16, flexWrap:'wrap' }}>
          <div style={{ display:'flex', gap:6 }}>
            {[['title','Title'],['artist','Artist'],['album','Album'],['genre','Genre'],['year','Year']].map(([val,label]) => (
              <button key={val} className={`filter-chip ${sortBy === val ? 'active' : ''}`} onClick={() => { setSortBy(val); if (val !== 'genre') setSelectedGenre('All'); }}>{label}</button>
            ))}
          </div>
          {sortBy === 'genre' && genres.length > 1 && <>
            <div style={{ width:1, height:20, background:'var(--border)' }} />
            <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
              {genres.map(g => (
                <button key={g} className={`filter-chip ${selectedGenre === g ? 'active' : ''}`} onClick={() => setSelectedGenre(g)}>{g}</button>
              ))}
            </div>
          </>}
        </div>
      </div>

      {tracks.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">🎵</div>
          <h3>No music yet</h3>
          <p>Add folders containing your music files.</p>
          {isAdmin && <button className="btn btn-primary" onClick={handleAddFolder}><FolderOpen size={16} /> Add Music Folder</button>}
        </div>
      ) : sortBy === 'album' ? (
        // ── Album grouped view ──────────────────────────────────────────────
        (() => {
          const albumMap = new Map();
          filtered.forEach(t => {
            const key = `${t.album || '(No Album)'}__${t.artist || ''}`;
            if (!albumMap.has(key)) albumMap.set(key, { album: t.album || '(No Album)', artist: t.artist, thumbnail: t.thumbnail, tracks: [] });
            albumMap.get(key).tracks.push({ ...t, type: 'music' });
          });
          const albums = [...albumMap.values()].sort((a,b) => (a.album||'').localeCompare(b.album||''));
          return (
            <div className="media-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
              {albums.map(alb => {
                const art = alb.tracks.find(t => t.thumbnail)?.thumbnail;
                const artUrl = art ? (art.startsWith('http') ? art : `${window.location.origin}${art}`) : null;
                return (
                  <div key={alb.album + alb.artist}
                    onClick={() => playMedia(alb.tracks[0], alb.tracks)}
                    style={{ cursor:'pointer', borderRadius:10, overflow:'hidden', background:'var(--bg-card)', border:'1px solid var(--border)', transition:'transform 0.15s, border-color 0.15s' }}
                    onMouseEnter={e => { e.currentTarget.style.transform='translateY(-4px)'; e.currentTarget.style.borderColor='var(--accent)'; }}
                    onMouseLeave={e => { e.currentTarget.style.transform='translateY(0)'; e.currentTarget.style.borderColor='var(--border)'; }}>
                    <div style={{ aspectRatio:'1', background:'#111', position:'relative', overflow:'hidden' }}>
                      {artUrl
                        ? <img src={artUrl} alt={alb.album} style={{ width:'100%', height:'100%', objectFit:'cover' }} loading="lazy" />
                        : <div style={{ width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center', fontSize:36, color:'rgba(255,255,255,0.15)' }}>💿</div>
                      }
                      <div style={{ position:'absolute', bottom:6, right:6, background:'rgba(0,0,0,0.7)', borderRadius:10, padding:'2px 7px', fontSize:10, color:'rgba(255,255,255,0.7)', fontWeight:600 }}>
                        {alb.tracks.length} {alb.tracks.length === 1 ? 'track' : 'tracks'}
                      </div>
                    </div>
                    <div style={{ padding:'8px 10px' }}>
                      <div style={{ fontWeight:700, fontSize:12, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{alb.album}</div>
                      {alb.artist && <div style={{ fontSize:11, color:'var(--text-muted)', marginTop:2, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{alb.artist}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()
      ) : (
        // ── Regular track grid ──────────────────────────────────────────────
        <div className="media-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
          {filtered.map(track => (
            <div key={track.id} onClick={() => playMedia({ ...track, type: 'music' }, filtered.map(t => ({ ...t, type: 'music' })))}
              style={{ cursor: 'pointer', borderRadius: 10, overflow: 'hidden',
                background: 'var(--bg-card)', border: '1px solid var(--border)',
                transition: 'transform 0.15s, border-color 0.15s' }}
              onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-4px)'; e.currentTarget.style.borderColor = 'var(--accent)'; }}
              onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.borderColor = 'var(--border)'; }}>
              <div style={{ aspectRatio: '1', background: '#111', position: 'relative', overflow: 'hidden' }}>
                {track.thumbnail
                  ? <img src={track.thumbnail.startsWith('http') ? track.thumbnail : `${window.location.origin}${track.thumbnail}`}
                      alt={track.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" />
                  : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 36, color: 'rgba(255,255,255,0.15)' }}>🎵</div>
                }
                <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0)', display: 'flex',
                  alignItems: 'center', justifyContent: 'center', transition: 'background 0.2s' }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(0,0,0,0.45)'; e.currentTarget.querySelector('div').style.opacity = '1'; }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'rgba(0,0,0,0)'; e.currentTarget.querySelector('div').style.opacity = '0'; }}>
                  <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'rgba(255,255,255,0.9)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0, transition: 'opacity 0.2s',
                    fontSize: 16, paddingLeft: 3 }}>▶</div>
                </div>
              </div>
              <div style={{ padding: '8px 10px' }}>
                <div style={{ fontWeight: 700, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.title}</div>
                {track.artist && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.artist}</div>}
                {track.album && <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: 0.7 }}>{track.album}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Music Videos Page ────────────────────────────────────────────────────────
export function MusicVideosPage({ onSelect }) {
  const { library, scanFolders, loading, playMedia, isAdmin } = useApp();
  const videos = library.musicVideos || [];
  const [view, setView] = useState('genres');
  const [selectedGenre, setSelectedGenre] = useState(null);
  const [selectedArtist, setSelectedArtist] = useState(null);
  const [sortMV, setSortMV] = useState('title');

  const handleAddFolder = async () => {
    const result = await window.electron?.openFolderDialog();
    if (!result?.canceled && result?.filePaths?.length) {
      await scanFolders(result.filePaths, 'musicVideos');
    }
  };

  const genreGroups = React.useMemo(() => {
    const groups = new Map();
    videos.forEach(video => {
      const genres = video.genres?.length ? video.genres : ['Uncategorized'];
      genres.forEach(genre => {
        if (!groups.has(genre)) groups.set(genre, []);
        groups.get(genre).push(video);
      });
    });
    return Array.from(groups.entries())
      .map(([name, items]) => ({ name, items }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [videos]);

  const genreVideos = React.useMemo(() => {
    if (!selectedGenre) return videos;
    return genreGroups.find(group => group.name === selectedGenre)?.items || [];
  }, [videos, genreGroups, selectedGenre]);

  const artistGroups = React.useMemo(() => {
    const groups = new Map();
    genreVideos.forEach(video => {
      const artist = video.artist?.trim() || 'Unknown Artist';
      const key = musicVideoArtistKey(artist);
      if (!groups.has(key)) groups.set(key, { key, items: [], names: new Map() });
      const group = groups.get(key);
      group.items.push(video);
      group.names.set(artist, (group.names.get(artist) || 0) + 1);
    });
    return Array.from(groups.values())
      .map(group => {
        const name = Array.from(group.names.entries())
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
        return {
          key: group.key,
          name,
          items: group.items,
          artistImage: group.items.find(item => item.artistImage)?.artistImage || null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [genreVideos]);

  const filtered = React.useMemo(() => {
    let items = selectedArtist
      ? genreVideos.filter(video => musicVideoArtistKey(video.artist) === selectedArtist)
      : genreVideos;
    return [...items].sort((a, b) => {
      if (sortMV === 'artist') return (a.artist || '').localeCompare(b.artist || '') || (a.title || '').localeCompare(b.title || '');
      if (sortMV === 'album')  return (a.album  || '').localeCompare(b.album  || '') || (a.title || '').localeCompare(b.title || '');
      if (sortMV === 'year')   return (b.year||0) - (a.year||0);
      return (a.title || '').replace(/^(the |a |an )/i,'').localeCompare((b.title || '').replace(/^(the |a |an )/i,''));
    });
  }, [genreVideos, selectedArtist, sortMV]);

  const openGenres = () => {
    setView('genres');
    setSelectedGenre(null);
    setSelectedArtist(null);
  };
  const openAllVideos = () => {
    setView('videos');
    setSelectedGenre(null);
    setSelectedArtist(null);
  };
  const selectGenre = genre => {
    setSelectedGenre(genre);
    setSelectedArtist(null);
    setView('artists');
  };
  const selectArtist = artist => {
    setSelectedArtist(artist);
    setView('videos');
  };

  const selectedArtistName = artistGroups.find(group => group.key === selectedArtist)?.name || selectedArtist;
  const contextLabel = selectedArtist
    ? `${selectedGenre ? `${selectedGenre} · ` : ''}${selectedArtistName}`
    : selectedGenre || 'All Videos';

  return (
    <div className="page orion-banner-page">
      <LibraryBanner name="Featured music video" items={videos}
        onPlay={video => playMedia({ ...video, type: 'musicVideos' }, filtered.map(other => ({ ...other, type: 'musicVideos' })))}
        head={(
          <LibraryHead title="Music Videos"
            count={view === 'genres' ? `${videos.length.toLocaleString()} videos` : `${filtered.length.toLocaleString()} videos · ${contextLabel}`}>
            {isAdmin && <button className="btn btn-secondary btn-sm" onClick={handleAddFolder} disabled={loading.musicVideos}>
              <FolderOpen size={14} /> Add Folder
            </button>}
          </LibraryHead>
        )} />
      <div style={{ padding:'0 48px 24px' }}>
        <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
          <div style={{ display:'flex', gap:6 }}>
            {[["genres", 'Genres', openGenres], ['artists', 'Artists', () => { setView('artists'); setSelectedArtist(null); }], ['videos', 'All Videos', openAllVideos]].map(([id, label, action]) => (
              <button key={id} className={`filter-chip ${view === id ? 'active' : ''}`} onClick={action}>{label}</button>
            ))}
          </div>
          {view === 'videos' && <>
            <div style={{ width:1, height:20, background:'var(--border)' }} />
            <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
              {[['title','Title'],['artist','Artist'],['album','Album'],['year','Year']].map(([val,label]) => (
                <button key={val} className={`filter-chip ${sortMV === val ? 'active' : ''}`} onClick={() => setSortMV(val)}>{label}</button>
              ))}
            </div>
          </>}
        </div>
      </div>

      {videos.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">🎞</div>
          <h3>No music videos yet</h3>
          <p>Add folders with your music video files.</p>
          {isAdmin && <button className="btn btn-primary" onClick={handleAddFolder}><FolderOpen size={16} /> Add Folder</button>}
        </div>
      ) : (
        <>
          {view === 'genres' && (
            <BrowseGrid>
              {genreGroups.map(group => <BrowseTile key={group.name} name={group.name} count={counted(group.items.length, 'video')}
                picture={group.items.find(item => item.thumbnail)?.thumbnail} onClick={() => selectGenre(group.name)} />)}
            </BrowseGrid>
          )}
          {view === 'artists' && (
            <>
              {selectedGenre && <BrowseHead name={selectedGenre} count={counted(artistGroups.length, 'artist')} back="All Genres" onBack={openGenres} />}
              <BrowseGrid>
                {artistGroups.map(group => <BrowseTile key={group.key} name={group.name} count={counted(group.items.length, 'video')}
                  picture={group.artistImage || group.items.find(item => item.thumbnail)?.thumbnail} onClick={() => selectArtist(group.key)} />)}
              </BrowseGrid>
            </>
          )}
          {view === 'videos' && (
            <>
              {(selectedGenre || selectedArtist) && <BrowseHead name={selectedArtistName || selectedGenre} count={counted(filtered.length, 'video')}
                back={selectedArtist ? 'Artists' : 'Genres'} onBack={() => (selectedArtist ? (setSelectedArtist(null), setView('artists')) : openGenres())} />}
              <div className="media-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
                {filtered.map(item => (
                  <MediaCard key={item.id} item={item} wide
                    onClick={() => playMedia({ ...item, type: 'musicVideos' }, filtered.map(video => ({ ...video, type: 'musicVideos' })))} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
