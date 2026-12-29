import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Toast, useToast } from './StreamForgeParts';

function CollectionPreview({ call, channelId }) {
  const [data, setData] = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [showAll, setShowAll] = React.useState(false);

  React.useEffect(() => {
    if (!channelId) return;
    setLoading(true);
    call('GET', `/api/sf/channels/${channelId}/collection-items`)
      .then(d => { setData(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [channelId, call]);

  if (loading) return <div style={{fontSize:11,color:'var(--text-muted)',padding:'4px 0'}}>Loading…</div>;
  if (!data || !data.count) return <div style={{fontSize:11,color:'var(--text-muted)',padding:'4px 0'}}>0 items</div>;

  const display = showAll ? data.items : data.items.slice(0, 15);
  return (
    <div>
      <div style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',marginBottom:4}}>{data.count} ITEMS IN COLLECTION</div>
      <div style={{maxHeight:showAll?300:140,overflowY:'auto',display:'flex',flexDirection:'column',gap:2}}>
        {display.map((m,i) => (
          <div key={m.id||i} style={{fontSize:11,color:'var(--text-secondary)',padding:'2px 0',borderBottom:'1px solid rgba(255,255,255,0.04)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
            {m.title}{m.season!=null?` S${String(m.season).padStart(2,'0')}E${String(m.episode||0).padStart(2,'0')}`:''}
            {m.episodeTitle?' — '+m.episodeTitle:''}
          </div>
        ))}
      </div>
      {data.count > 15 && (
        <button onClick={()=>setShowAll(v=>!v)} style={{marginTop:6,background:'none',border:'none',color:'var(--accent)',cursor:'pointer',fontSize:11,padding:0}}>
          {showAll ? '▲ Show less' : `▼ Show all ${data.count} items`}
        </button>
      )}
    </div>
  );
}

/** Channel Builder: fills one channel. mode: 'queue' (a list), 'series' (one show), 'library' or 'collection' (networks and genres). onSaved() after a change. */
export default function PlayoutEditor({ call: ask, channel, mode, onSaved }) {
  const channelId = channel.id;
  // The editor keeps what is picked in it, so the page around it only hears that something was saved.
  const call = useCallback(async (method, address, ...rest) => {
    const answer = await askRef.current(method, address, ...rest);
    if (method === 'PUT') savedRef.current();
    return answer;
  }, []);
  const askRef = useRef(ask), savedRef = useRef(onSaved);
  useEffect(() => { askRef.current = ask; savedRef.current = onSaved; });
  const [queue,setQueue]         = useState([]);
  const [mediaItems,setMediaItems] = useState([]);
  const [saving,setSaving]       = useState(false);
  const [mediaSearch,setMediaSearch] = useState('');
  const [mediaType,setMediaType] = useState('episode'); // episode | movie
  const [toast,notify]           = useToast();
  const [libraryInfo,setLibraryInfo] = useState(null);
  const [savingLibrary,setSavingLibrary] = useState(null);
  const [libraries,setLibraries]   = useState([]);
  const [genres,setGenres]         = useState([]);
  const [networks,setNetworks]      = useState([]);
  const [collectionTab,setCollectionTab] = useState('network'); // 'network' | 'genre'
  const [genreInfo,setGenreInfo]   = useState(null); // single legacy
  const [genreLoops,setGenreLoops]   = useState([]); // new multi-collection
  const [genreSearch,setGenreSearch] = useState('');
  const [savingGenre,setSavingGenre] = useState(false);

  // Series mode
  const [seriesSearch,setSeriesSearch] = useState('');
  const seriesSearchTimeout = useRef(null);
  const [selectedShow,setSelectedShow] = useState(null);
  const [seriesInfo,setSeriesInfo]     = useState(null);
  const [savingSeries,setSavingSeries] = useState(false);

  const [shows,setShows] = useState([]); // server-side grouped show list
  const [showsLoading,setShowsLoading] = useState(false);

  useEffect(()=>{
    Promise.all([
      call('GET','/api/sf/libraries'),
      call('GET','/api/sf/media/genres').catch(()=>[]),
    ]).then(([libs,gns])=>{
      setLibraries(libs||[]);
      setGenres(gns?.genres||[]); setNetworks(gns?.networks||[]);
    }).catch(()=>{});
    // Shows are loaded on-demand via search
  },[call]);

  useEffect(()=>{
    // Only once for a channel: what is being picked here must not be thrown away.
    call('GET',`/api/sf/channels/${channelId}/playout`).then(q=>setQueue(q||[])).catch(()=>{});
    const ch = channel;
    if (ch.seriesSchedule?.episodes?.length && ch.seriesSchedule.showTitle) setSeriesInfo(ch.seriesSchedule);
    if (ch.libraryLoop) setLibraryInfo(ch.libraryLoop);
    if (ch.genreLoops?.length || ch.genreLoop) { const loops = ch.genreLoops?.length ? ch.genreLoops : [ch.genreLoop]; setGenreLoops(loops); setGenreInfo(loops[0]||null); }
  },[channelId, call]);

  const save=async()=>{
    if(!channelId)return;
    setSaving(true);
    try{ await call('PUT',`/api/sf/channels/${channelId}/playout`,queue); notify('✅ Playout saved'); }
    catch(e){ notify(e.message,true); }
    setSaving(false);
  };

  const addItem=(m)=>{ setQueue(q=>[...q,{mediaId:m.id,title:m.episodeTitle||m.title}]); };
  const remove=(i)=>setQueue(q=>q.filter((_,j)=>j!==i));
  // fix-15: load media for the active tab only, searching server-side.
  // Loading the whole library and filtering in the browser meant the
  // Episodes tab was always empty (the fetch asked for movies) and every
  // visit shipped thousands of records.
  const [mediaLoading,setMediaLoading] = useState(false);
  useEffect(()=>{
    let cancelled = false;
    const t = setTimeout(()=>{
      setMediaLoading(true);
      const qs = new URLSearchParams({ type: mediaType, limit: '200' });
      if (mediaSearch.trim()) qs.set('q', mediaSearch.trim());
      call('GET','/api/sf/media?'+qs.toString())
        .then(d=>{ if(!cancelled) setMediaItems(d.items||d||[]); })
        .catch(()=>{ if(!cancelled) setMediaItems([]); })
        .finally(()=>{ if(!cancelled) setMediaLoading(false); });
    }, mediaSearch ? 300 : 0);
    return ()=>{ cancelled = true; clearTimeout(t); };
  },[mediaType, mediaSearch, call]);

  const move=(i,dir)=>setQueue(q=>{const n=[...q];const j=i+dir;if(j<0||j>=n.length)return q;[n[i],n[j]]=[n[j],n[i]];return n;});

  // Filter media — exclude live streams entirely from playout builder
  // Server returns exactly the requested type, already search-filtered.
  const displayItems = mediaItems;

  const filteredShows = shows; // shows already filtered server-side

  const selectShow=(show)=>{
    // Server already returns sorted episodes; just normalize season keys to numbers
    const sorted={};
    Object.entries(show.seasons).forEach(([s,eps])=>{
      sorted[Number(s)]=eps; // already sorted by server
    });
    setSelectedShow({...show,seasons:sorted});
  };

  const saveSeriesSchedule=async()=>{
    if(!channelId||!selectedShow)return;
    setSavingSeries(true);
    try{
      const seasonNums=Object.keys(selectedShow.seasons).map(Number).sort((a,b)=>a-b);
      const episodes=[];
      // Server-side format: episodes already have mediaId, season, episode, duration
      seasonNums.forEach(s=>selectedShow.seasons[s].forEach(ep=>{
        episodes.push({ mediaId:ep.mediaId, season:s, episode:ep.episode||0, title:ep.title||'', duration:ep.duration||1800 });
      }));
      const schedule={showTitle:selectedShow.title,episodes,rotationMode:'season_per_day'};
      await call('PUT',`/api/sf/channels/${channelId}`,{seriesSchedule:schedule});
      notify(`✅ Saved — ${seasonNums.length} seasons, ${episodes.length} episodes`);
      setSeriesInfo(schedule);
    }catch(e){notify(e.message,true);}
    setSavingSeries(false);
  };

  const clearSeries=async()=>{
    if(!window.confirm('Remove series schedule?'))return;
    try{ await call('PUT',`/api/sf/channels/${channelId}`,{seriesSchedule:null}); setSeriesInfo(null);setSelectedShow(null);notify('✅ Cleared'); }
    catch(e){notify(e.message,true);}
  };

  const sm={padding:'8px 12px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-primary)',fontSize:12,outline:'none'};

  return (
    <div>
      <Toast {...toast}/>

      {mode==='queue'&&(
        <div style={{display:'flex',justifyContent:'flex-end',marginBottom:12}}>
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>{saving?'Saving…':'Save the list'}</button>
        </div>
      )}

      {/* ── Series Mode ── */}
      {mode==='series'&&(
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:20}}>
          {/* Left: show picker */}
          <div>
            <div style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,marginBottom:8}}>PICK A TV SHOW</div>
            {seriesInfo&&(
              <div style={{marginBottom:12,padding:'12px 14px',background:'rgba(99,102,241,0.1)',border:'1px solid rgba(99,102,241,0.3)',borderRadius:'var(--radius)',display:'flex',alignItems:'center',gap:10}}>
                <div style={{flex:1}}>
                  <div style={{fontWeight:700,fontSize:13}}>📺 {seriesInfo.showTitle}</div>
                  <div style={{fontSize:11,color:'var(--text-muted)',marginTop:2}}>{[...new Set(seriesInfo.episodes.map(e=>e.season))].length} seasons · {seriesInfo.episodes.length} total episodes</div>
                </div>
                <button onClick={clearSeries} style={{padding:'5px 10px',background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.25)',borderRadius:'var(--radius)',color:'#ef4444',fontSize:11,cursor:'pointer'}}>Clear</button>
              </div>
            )}
            <input value={seriesSearch}
              onChange={e=>{
                const v=e.target.value; setSeriesSearch(v); setSelectedShow(null);
                clearTimeout(seriesSearchTimeout.current);
                if(v.length<2){ setShows([]); return; }
                setShowsLoading(true);
                seriesSearchTimeout.current=setTimeout(()=>{
                  call('GET',`/api/sf/media/shows?q=${encodeURIComponent(v)}`)
                    .then(s=>{ setShows(s||[]); setShowsLoading(false); })
                    .catch(()=>setShowsLoading(false));
                },300);
              }}
              placeholder="Type to search your TV shows…"
              style={{...sm,width:'100%',marginBottom:8,boxSizing:'border-box'}}/>
            <div style={{display:'flex',flexDirection:'column',gap:3,maxHeight:420,overflowY:'auto'}}>
              {showsLoading&&<div style={{padding:24,textAlign:'center',color:'var(--text-muted)',fontSize:13}}>Searching…</div>}
              {!showsLoading&&seriesSearch.length<2&&<div style={{padding:24,textAlign:'center',color:'var(--text-muted)',fontSize:13}}>Start typing a show name above</div>}
              {!showsLoading&&seriesSearch.length>=2&&filteredShows.length===0&&<div style={{padding:24,textAlign:'center',color:'var(--text-muted)',fontSize:13}}>No shows found matching "{seriesSearch}"</div>}
              {filteredShows.slice(0,100).map(show=>{
                const sel=selectedShow?.title===show.title;
                const sc=Object.keys(show.seasons).length;
                return(
                  <div key={show.title} onClick={()=>selectShow(show)}
                    style={{padding:'10px 14px',background:sel?'rgba(99,102,241,0.15)':'var(--bg-card)',border:`1px solid ${sel?'rgba(99,102,241,0.5)':'var(--border)'}`,borderRadius:'var(--radius)',cursor:'pointer'}}>
                    <div style={{fontWeight:sel?700:500,fontSize:13,color:sel?'var(--accent)':'var(--text-primary)'}}>{show.title}</div>
                    <div style={{fontSize:11,color:'var(--text-muted)',marginTop:2}}>{show.seasonCount} season{show.seasonCount!==1?'s':''} · {show.totalEpisodes} episodes</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: season breakdown */}
          <div>
            <div style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,marginBottom:8}}>SEASON ROTATION PREVIEW</div>
            {!selectedShow&&(
              <div style={{padding:32,textAlign:'center',color:'var(--text-muted)',fontSize:13,border:'1px dashed var(--border)',borderRadius:'var(--radius)'}}>
                <div style={{fontSize:28,marginBottom:8}}>📅</div>
                Select a show — each season plays for one full day, episodes in order, then rotates to the next season
              </div>
            )}
            {selectedShow&&(
              <>
                <div style={{display:'flex',flexDirection:'column',gap:4,maxHeight:360,overflowY:'auto',marginBottom:12}}>
                  {Object.keys(selectedShow.seasons).map(Number).sort((a,b)=>a-b).map((s,i)=>{
                    const eps=selectedShow.seasons[s];
                    const mins=Math.round(eps.reduce((t,e)=>t+(e.duration||1800),0)/60);
                    const h=Math.floor(mins/60),m=mins%60;
                    return(
                      <div key={s} style={{padding:'10px 14px',background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius)'}}>
                        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                          <span style={{fontWeight:600,fontSize:13}}>Day {i+1} → Season {s}</span>
                          <span style={{fontSize:11,color:'var(--accent)',fontWeight:600}}>{eps.length} eps</span>
                        </div>
                        <div style={{fontSize:11,color:'var(--text-muted)',marginTop:3,display:'flex',gap:12}}>
                          <span>E{String(eps[0].episode||1).padStart(2,'0')}–E{String(eps[eps.length-1].episode||eps.length).padStart(2,'0')}</span>
                          <span>~{h?`${h}h `:''}{ m?`${m}m`:''} total · loops if shorter than 24h</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button onClick={saveSeriesSchedule} disabled={savingSeries}
                  style={{width:'100%',padding:'11px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer',fontSize:14}}>
                  {savingSeries?'Saving…':`✓ Save Series Schedule  (${Object.keys(selectedShow.seasons).length} days)`}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Library Loop Mode ── */}
      {mode==='library'&&(
        <div style={{maxWidth:500}}>
          {libraryInfo&&(
            <div style={{marginBottom:16,padding:'12px 16px',background:'rgba(99,102,241,0.1)',border:'1px solid rgba(99,102,241,0.3)',borderRadius:'var(--radius)',display:'flex',alignItems:'center',gap:12}}>
              <div style={{flex:1}}>
                <div style={{fontWeight:700,fontSize:13}}>📚 {libraries.find(l=>l.id===libraryInfo.libraryId)?.name||libraryInfo.libraryId}</div>
                <div style={{fontSize:11,color:'var(--text-muted)',marginTop:2}}>{libraryInfo.shuffle?'Playing in shuffle order':'Playing in order'} · loops continuously</div>
              </div>
              <button onClick={async()=>{ if(!window.confirm('Remove library loop?'))return; await call('PUT',`/api/sf/channels/${channelId}`,{libraryLoop:null}); setLibraryInfo(null); }}
                style={{padding:'5px 10px',background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.25)',borderRadius:'var(--radius)',color:'#ef4444',fontSize:11,cursor:'pointer'}}>Clear</button>
            </div>
          )}
          <div style={{marginBottom:16,padding:'12px 14px',background:'rgba(255,255,255,0.04)',borderRadius:'var(--radius)',fontSize:12,color:'var(--text-muted)'}}>
            All items in the selected library play in a continuous loop on this channel. Perfect for music videos, movies, or any library you want as a dedicated channel.
          </div>
          <div style={{marginBottom:12}}>
            <div style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,marginBottom:8}}>SELECT LIBRARY</div>
            {libraries.length===0&&<div style={{padding:16,color:'var(--text-muted)',fontSize:12,textAlign:'center'}}>Loading libraries…</div>}
            <div style={{display:'flex',flexDirection:'column',gap:6}}>
              {libraries.filter(l=>l.type==='orion'||l.itemCount>0).map(lib=>{
                const sel = libraryInfo?.libraryId===lib.id;
                return(
                  <div key={lib.id}
                    style={{display:'flex',alignItems:'center',gap:12,padding:'12px 16px',background:sel?'rgba(99,102,241,0.15)':'var(--bg-card)',border:`1px solid ${sel?'rgba(99,102,241,0.5)':'var(--border)'}`,borderRadius:'var(--radius)'}}>
                    <span style={{fontSize:20}}>📚</span>
                    <div style={{flex:1}}>
                      <div style={{fontWeight:sel?700:500,fontSize:13,color:sel?'var(--accent)':'var(--text-primary)'}}>{lib.name}</div>
                      <div style={{fontSize:11,color:'var(--text-muted)',marginTop:2}}>{lib.itemCount||'?'} items · loops continuously in order</div>
                    </div>
                    {sel
                      ? <span style={{color:'#10b981',fontWeight:700,fontSize:12,padding:'4px 10px',background:'rgba(16,185,129,0.1)',borderRadius:'var(--radius)'}}>✓ Active</span>
                      : <button onClick={async()=>{
                          setSavingLibrary(lib.id);
                          try{
                            const loop={libraryId:lib.id,shuffle:false};
                            await call('PUT',`/api/sf/channels/${channelId}`,{libraryLoop:loop,seriesSchedule:null,liveStreamId:null});
                            setLibraryInfo(loop);
                            notify(`✅ Channel set to loop ${lib.name}`);
                          }catch(e){ notify('Failed: '+e.message, true); }
                          setSavingLibrary(null);
                        }}
                        disabled={savingLibrary===lib.id}
                        style={{padding:'7px 16px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer',fontSize:12,flexShrink:0}}>
                        {savingLibrary===lib.id?'Saving…':'Set Library'}
                      </button>
                    }
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── Collection / Network / Genre Mode ── */}
      {mode==='collection'&&(
        <div style={{maxWidth:640}}>
          {genreInfo&&(
            <div style={{marginBottom:14,padding:'12px 16px',background:'rgba(99,102,241,0.1)',border:'1px solid rgba(99,102,241,0.3)',borderRadius:'var(--radius)'}}>
              <div style={{display:'flex',alignItems:'center',gap:12,marginBottom:8}}>
                <div style={{flex:1}}>
                  <div style={{fontWeight:700,fontSize:13}}>🎭 {genreLoops.length} Collection{genreLoops.length!==1?'s':''} Active</div>
                  <div style={{fontSize:11,color:'var(--text-muted)',marginTop:2}}>{genreLoops.map(l=>l.genre).join(', ')} · loops in order</div>
                </div>
                <button onClick={async()=>{ if(!window.confirm('Remove all collections?'))return; await call('PUT',`/api/sf/channels/${channelId}`,{genreLoop:null,genreLoops:[]}); setGenreInfo(null); setGenreLoops([]); }}
                  style={{padding:'5px 10px',background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.25)',borderRadius:'var(--radius)',color:'#ef4444',fontSize:11,cursor:'pointer'}}>Clear</button>
              </div>
              <CollectionPreview call={call} channelId={channelId}/>
            </div>
          )}
          {/* Tab switcher */}
          <div style={{display:'flex',gap:4,marginBottom:12,borderRadius:'var(--radius)',overflow:'hidden',border:'1px solid var(--border)',width:'fit-content'}}>
            <button onClick={()=>setCollectionTab('network')} style={{padding:'7px 18px',background:collectionTab==='network'?'var(--accent)':'var(--bg-card)',color:collectionTab==='network'?'white':'var(--text-secondary)',border:'none',cursor:'pointer',fontSize:12,fontWeight:600}}>📡 Networks</button>
            <button onClick={()=>setCollectionTab('genre')} style={{padding:'7px 18px',background:collectionTab==='genre'?'var(--accent)':'var(--bg-card)',color:collectionTab==='genre'?'white':'var(--text-secondary)',border:'none',borderLeft:'1px solid var(--border)',cursor:'pointer',fontSize:12,fontWeight:600}}>🎭 Genres</button>
          </div>
          <input value={genreSearch} onChange={e=>setGenreSearch(e.target.value)}
            placeholder={collectionTab==='network'?'Search networks…':'Search genres…'}
            style={{...sm,width:'100%',marginBottom:10,boxSizing:'border-box'}}/>
          {/* Pending list with save button */}
          {genreLoops.length>0&&(
            <div style={{marginBottom:10,padding:'10px 14px',background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius)'}}>
              <div style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',marginBottom:6}}>SELECTED ({genreLoops.length})</div>
              <div style={{display:'flex',flexWrap:'wrap',gap:6,marginBottom:8}}>
                {genreLoops.map((l,i)=>(
                  <span key={i} style={{display:'flex',alignItems:'center',gap:4,padding:'3px 8px',background:'rgba(99,102,241,0.15)',border:'1px solid rgba(99,102,241,0.4)',borderRadius:12,fontSize:11,fontWeight:600,color:'var(--accent)'}}>
                    {l.genre} <span style={{fontSize:9,opacity:.7}}>({l.mediaType==='episode'?'TV':l.mediaType==='movie'?'Movies':'All'})</span>
                    <button onClick={()=>setGenreLoops(genreLoops.filter((_,j)=>j!==i))} style={{background:'none',border:'none',color:'#ef4444',cursor:'pointer',padding:0,fontSize:12,lineHeight:1}}>×</button>
                  </span>
                ))}
              </div>
              <button disabled={savingGenre} onClick={async()=>{
                setSavingGenre(true);
                try{
                  await call('PUT',`/api/sf/channels/${channelId}`,{genreLoops,genreLoop:genreLoops[0],libraryLoop:null,seriesSchedule:null,liveStreamId:null});
                  setGenreInfo(genreLoops[0]);
                  // Populate queue with all matching items so user can see what's in the collection
                  try {
                    const results = await Promise.all(genreLoops.map(l =>
                      call('GET', `/api/sf/media/by-network?network=${encodeURIComponent(l.genre)}`).catch(()=>[])
                    ));
                    const combined = results.flat();
                    const seen = new Set();
                    const unique = combined.filter(m=>{ if(seen.has(m.id))return false; seen.add(m.id); return true; });
                    const sorted = unique.sort((a,b)=>((a.season||0)*1000+(a.episode||0))-((b.season||0)*1000+(b.episode||0)));
                    setQueue(sorted.map(m=>({mediaId:m.id,title:(m.seriesTitle||m.title)+(m.season!=null?` S${String(m.season).padStart(2,'0')}E${String(m.episode||0).padStart(2,'0')}`:'')})));
                  } catch(qe) { console.warn('queue populate failed', qe); }
                  notify(`✅ Saved ${genreLoops.length} collection${genreLoops.length!==1?'s':''}`);
                }catch(e){notify('Failed: '+e.message,true);}
                setSavingGenre(false);
              }} style={{padding:'7px 20px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer',fontSize:13}}>
                {savingGenre?'Saving…':'💾 Save Collections'}
              </button>
            </div>
          )}
          <div style={{display:'flex',flexDirection:'column',gap:4,maxHeight:430,overflowY:'auto'}}>
            {(() => {
              const list = collectionTab==='network' ? networks : genres;
              const matchType = collectionTab==='network' ? 'network' : 'genre';
              const icon = collectionTab==='network' ? '📡' : '🎭';
              const filtered = list.filter(g=>!genreSearch||g.toLowerCase().includes(genreSearch.toLowerCase()));
              if (filtered.length===0) return <div style={{padding:20,textAlign:'center',color:'var(--text-muted)',fontSize:12}}>{list.length===0?`No ${collectionTab}s found — ensure your library has NFO metadata`:`No matches for "${genreSearch}"`}</div>;
              return filtered.map(g=>{
                const active = genreLoops.some(l=>l.genre===g && l.matchType===matchType);
                return(
                  <div key={g} style={{display:'flex',alignItems:'center',gap:12,padding:'10px 14px',background:active?'rgba(99,102,241,0.15)':'var(--bg-card)',border:`1px solid ${active?'rgba(99,102,241,0.5)':'var(--border)'}`,borderRadius:'var(--radius)'}}>
                    <span style={{fontSize:15}}>{icon}</span>
                    <span style={{flex:1,fontSize:13,fontWeight:active?700:400,color:active?'var(--accent)':'var(--text-primary)'}}>{g}</span>
                    {active
                      ? <button onClick={()=>setGenreLoops(genreLoops.filter(l=>!(l.genre===g&&l.matchType===matchType)))}
                          style={{fontSize:11,color:'#ef4444',fontWeight:700,padding:'3px 8px',background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.3)',borderRadius:'var(--radius)',cursor:'pointer'}}>✕ Remove</button>
                      : <div style={{display:'flex',gap:4,flexShrink:0}}>
                          {['all','episode','movie'].map(mt=>(
                            <button key={mt} onClick={()=>{
                              const newLoop = {genre:g,mediaType:mt,matchType};
                              setGenreLoops(prev=>[...prev.filter(l=>!(l.genre===g&&l.matchType===matchType)),newLoop]);
                            }}
                            style={{padding:'5px 10px',background:mt==='episode'?'rgba(99,102,241,0.2)':mt==='movie'?'rgba(245,158,11,0.2)':'var(--bg-tertiary)',color:mt==='episode'?'#818cf8':mt==='movie'?'#f59e0b':'var(--text-secondary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',cursor:'pointer',fontSize:11,fontWeight:600,whiteSpace:'nowrap'}}>
                              + {mt==='all'?'All':mt==='episode'?'TV Only':'Movies Only'}
                            </button>
                          ))}
                        </div>
                    }
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* ── Queue Mode ── */}
      {mode==='queue'&&(
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:20}}>
          {/* Queue */}
          <div>
            <div style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,marginBottom:8,display:'flex',alignItems:'center',justifyContent:'space-between'}}>
              <span>QUEUE ({queue.length} items)</span>
              {queue.length>0&&<button onClick={async()=>{if(window.confirm(`Clear all ${queue.length} items?`)){setQueue([]);try{await call('PUT',`/api/sf/channels/${channelId}/playout`,[]);notify('✅ Playout cleared');}catch(e){notify(e.message,true);}}}} style={{background:'none',border:'1px solid rgba(239,68,68,0.3)',borderRadius:'var(--radius)',color:'#ef4444',cursor:'pointer',fontSize:10,padding:'2px 8px',fontWeight:600}}>🗑 Clear Playout</button>}
            </div>
            {queue.length===0
              ?<div style={{padding:32,textAlign:'center',color:'var(--text-muted)',fontSize:13,border:'1px dashed var(--border)',borderRadius:'var(--radius)'}}>
                <div style={{fontSize:28,marginBottom:8}}>📋</div>
                Click episodes or movies on the right to add them
              </div>
              :<div style={{display:'flex',flexDirection:'column',gap:3,maxHeight:520,overflowY:'auto'}}>
                {queue.map((b,i)=>(
                  <div key={i} style={{display:'flex',alignItems:'center',gap:8,padding:'8px 12px',background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius)',fontSize:12}}>
                    <span style={{color:'var(--text-muted)',flexShrink:0,width:24,textAlign:'right'}}>{i+1}</span>
                    <span style={{flex:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{b.title||b.mediaId}</span>
                    <button onClick={()=>move(i,-1)} style={{background:'none',border:'none',cursor:'pointer',color:'var(--text-muted)',padding:'0 2px',fontSize:10}}>▲</button>
                    <button onClick={()=>move(i,1)} style={{background:'none',border:'none',cursor:'pointer',color:'var(--text-muted)',padding:'0 2px',fontSize:10}}>▼</button>
                    <button onClick={()=>remove(i)} style={{background:'none',border:'none',cursor:'pointer',color:'#ef4444',padding:'0 2px'}}>✕</button>
                  </div>
                ))}
              </div>
            }
          </div>

          {/* Media picker — no live streams */}
          <div>
            <div style={{display:'flex',gap:6,marginBottom:8,alignItems:'center'}}>
              <div style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,flex:1}}>ADD MEDIA</div>
              <button onClick={()=>setMediaType('episode')} style={{padding:'4px 10px',background:mediaType==='episode'?'var(--accent)':'var(--bg-tertiary)',color:mediaType==='episode'?'white':'var(--text-muted)',border:'1px solid var(--border)',borderRadius:'var(--radius)',fontSize:11,cursor:'pointer',fontWeight:600}}>Episodes</button>
              <button onClick={()=>setMediaType('movie')} style={{padding:'4px 10px',background:mediaType==='movie'?'var(--accent)':'var(--bg-tertiary)',color:mediaType==='movie'?'white':'var(--text-muted)',border:'1px solid var(--border)',borderRadius:'var(--radius)',fontSize:11,cursor:'pointer',fontWeight:600}}>Movies</button>
            </div>
            <input value={mediaSearch} onChange={e=>setMediaSearch(e.target.value)}
              placeholder={`Search ${mediaType==='episode'?'episodes':'movies'}…`}
              style={{...sm,width:'100%',marginBottom:8,boxSizing:'border-box'}}/>
            <div style={{maxHeight:460,overflowY:'auto',display:'flex',flexDirection:'column',gap:2}}>
              {mediaLoading&&<div style={{padding:20,textAlign:'center',color:'var(--text-muted)',fontSize:12}}>Loading…</div>}
              {!mediaLoading&&displayItems.length===0&&<div style={{padding:20,textAlign:'center',color:'var(--text-muted)',fontSize:12}}>No {mediaType==='episode'?'episodes':'movies'} found{mediaSearch?` matching "${mediaSearch}"`:''}</div>}
              {displayItems.slice(0,150).map(m=>(
                <div key={m.id} onClick={()=>addItem(m)}
                  style={{padding:'7px 10px',background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius)',cursor:'pointer',fontSize:12}}
                  onMouseEnter={e=>e.currentTarget.style.borderColor='var(--accent)'}
                  onMouseLeave={e=>e.currentTarget.style.borderColor='var(--border)'}>
                  <div style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',fontWeight:500}}>{m.title}</div>
                  {m.season&&<div style={{fontSize:10,color:'var(--text-muted)',marginTop:1}}>S{String(m.season).padStart(2,'0')}E{String(m.episode||0).padStart(2,'0')}{m.episodeTitle?` — ${m.episodeTitle}`:''}</div>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
