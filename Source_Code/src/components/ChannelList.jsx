import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Monitor, RefreshCw, Trash2 } from 'lucide-react';
import { Toast, useToast } from './StreamForgeParts';

// Spectrum basic cable channel names (TV Select / basic tier ~100 channels)
const SPECTRUM_BASIC = new Set([
  // Broadcast networks
  'abc','nbc','cbs','fox','pbs','cw','ion','mynetwork tv','mytv',
  'telemundo','univision','estrella',
  // News
  'cnn','fox news','msnbc','cnbc','hln','cnn international',
  'bbc news','bbc world news','bloomberg television','bloomberg tv',
  'c-span','c-span2','cspan','cspan2','newsmax','one america news','oan',
  'the weather channel','weather channel','weathernation','local now',
  // Sports
  'espn','espn2','espnu','espnews','espn classic','espn news',
  'fox sports 1','fox sports 2','fs1','fs2','nbc sports','nbc sports network',
  'cbs sports network','nfl network','nfl redzone','nba tv',
  'mlb network','mlb strike zone','nhl network','golf channel',
  'tennis channel','olympic channel','big ten network',
  'sec network','acc network','pac-12 network','stadium',
  // Entertainment
  'tbs','tnt','usa network','fx','fxx','amc','ifc','sundance tv',
  'bravo','oxygen','we tv','wetv','lifetime','lifetime movies',
  'lifetime movie network','lmn',
  'hallmark channel','hallmark movies and mysteries','hallmark drama',
  'e! entertainment','e!','comedy central','trutv','tru tv',
  'paramount network','pop tv','tv land','nick at nite',
  'reelz','logo tv','ovation',
  // Lifestyle
  'hgtv','food network','cooking channel','tlc','discovery channel','discovery',
  'animal planet','travel channel','history channel','history','history 2',
  'a&e','biography channel','bio','investigation discovery',
  'national geographic','nat geo','nat geo wild','nat geo adventure',
  'science channel','discovery life','own','magnolia network',
  'diy network','diy','bet her','bet gospel',
  // Kids
  'nickelodeon','nick jr','nicktoons','teennick',
  'cartoon network','adult swim','boomerang',
  'disney channel','disney xd','disney junior','freeform',
  'universal kids','sprout','baby tv',
  // Music / Culture
  'mtv','mtv2','mtv classic','vh1','vh1 classic',
  'bet','bet her','cmt','great american country','gac family','gac living',
  'fuse','palladia','axs tv',
  // Shopping / Other
  'qvc','hsn','jewellery television','jt','evine','shop hq',
  'rfd-tv','ewtn','tbn','hallmark channel',
]);

function normEpgName(name) {
  return (name||'').toLowerCase()
    .replace(/(east|west|hd|sd|4k|uhd|fhd)/gi, '')
    .replace(/[|\-_.[\]()]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function isBasicCableChannel(name) {
  return SPECTRUM_BASIC.has(normEpgName(name));
}

/** Every channel there is. onOpen(id) to change one. */
export default function ChannelList({ call, onWatch, onOpen }) {
  const [channels,setChannels]     = useState([]);
  const [streams,setStreams]       = useState([]);
  const [epgChannels,setEpgChannels] = useState([]);
  const [loading,setLoading]       = useState(true);
  const [toast,notify]             = useToast();
  const [orionChannels,setOrionChannels] = useState([]);
  const [basicCableModal,setBasicCableModal] = useState(false);
  const [basicCableSearch,setBasicCableSearch] = useState('');
  const [selectedBasic,setSelectedBasic] = useState(new Set());
  const [applyingBasic,setApplyingBasic] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    // [UI-FIX] allSettled so one slow/hung endpoint doesn't block the whole page.
    Promise.allSettled([
      call('GET','/api/sf/channels?light=1'),
      call('GET','/api/sf/streams'),
      call('GET','/api/sf/epg?enabledOnly=1'),
      call('GET','/api/iptv/channels'),
    ]).then(results => {
      const [chs, sts, epg, iptv] = results.map(r => r.status === 'fulfilled' ? r.value : null);
      if (chs)  setChannels(chs);
      if (sts)  setStreams(sts);
      if (epg)  setEpgChannels(epg.channels || []);
      if (iptv) setOrionChannels(iptv.channels || []);
    }).finally(() => setLoading(false));
  },[call]);
  useEffect(()=>{load();},[load]);

  const del      = async (id,name) => { if(!window.confirm(`Delete "${name}"?`))return; await call('DELETE',`/api/sf/channels/${id}`);notify('Deleted');load(); };

  const clearAllChannels = async () => {
    if (!window.confirm(`Delete all ${channels.length} channels? This cannot be undone.`)) return;
    try { await call('POST','/api/sf/reset/channels'); notify('✅ All channels cleared'); load(); }
    catch(e) { notify('Failed: '+e.message,true); }
  };

  // Bulk add selected basic cable EPG channels
  const applyBasicCable = async (basicEpg) => {
    const toAdd = basicEpg.filter(c=>selectedBasic.has(c.id));
    if (!toAdd.length) return;
    setApplyingBasic(true);
    const findMatch = (epgCh) => { const n=normEpgName(epgCh.name); return orionChannels.find(oc=>normEpgName(oc.name)===n)||orionChannels.find(oc=>normEpgName(oc.name).startsWith(n)||n.startsWith(normEpgName(oc.name))); };
    const usedNums = new Set(channels.map(c=>c.num||0));
    let nextNum = 1; while(usedNums.has(nextNum)) nextNum++;
    let added = 0;
    for (const epgCh of toAdd) {
      try {
        const iptvMatch = findMatch(epgCh);
        let liveStreamId = null;
        if (iptvMatch) {
          let stream = streams.find(s=>s.url===iptvMatch.url);
          if (!stream) stream = await call('POST','/api/sf/streams',{name:iptvMatch.name,url:iptvMatch.url,group:iptvMatch.group||'',logo:iptvMatch.logo||''});
          liveStreamId = stream.id;
        }
        await call('POST','/api/sf/channels',{name:epgCh.name,num:nextNum++,group:epgCh.group||'Basic Cable',logo:iptvMatch?.logo||'',liveStreamId,epgChannelId:epgCh.id});
        added++;
      } catch {}
    }
    notify(`✅ Added ${added} channel${added!==1?'s':''}`);
    setApplyingBasic(false); setBasicCableModal(false); setSelectedBasic(new Set()); load();
  };


  if (loading) return (
    <div style={{ display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:'80px 24px',gap:20 }}>
      <div style={{ width:48,height:48,border:'3px solid var(--border)',borderTopColor:'var(--accent)',borderRadius:'50%',animation:'spin 0.8s linear infinite' }}/>
      <div style={{ color:'var(--text-muted)',fontSize:14 }}>Loading channels…</div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  return (
    <div>
      <Toast {...toast}/>

      {/* Basic Cable Modal */}
      {basicCableModal && (() => {
        const basicEpg = epgChannels.filter(c=>isBasicCableChannel(c.name));
        const filtered = basicEpg.filter(c=>!basicCableSearch||c.name.toLowerCase().includes(basicCableSearch.toLowerCase()));
        const epgToSfChannel = new Map(channels.filter(c=>c.epgChannelId).map(c=>[c.epgChannelId,c]));
        // Also recognise channels built from the library (no EPG link) by name, e.g. HLN, Magnolia Network.
        const sfByName = new Map(channels.map(c=>[normEpgName(c.name||''),c]));
        const sfFor = (epgCh) => epgToSfChannel.get(epgCh.id) || sfByName.get(normEpgName(epgCh.name||''));
        const findIptvMatch = (epgCh) => { const n=normEpgName(epgCh.name); return orionChannels.find(oc=>normEpgName(oc.name)===n)||orionChannels.find(oc=>normEpgName(oc.name).startsWith(n)||n.startsWith(normEpgName(oc.name))); };
        const available = filtered.filter(c=>!sfFor(c));
        const allSelected = available.length>0&&available.every(c=>selectedBasic.has(c.id));
        const toggleAll = () => { const n=new Set(selectedBasic); if(allSelected)available.forEach(c=>n.delete(c.id));else available.forEach(c=>n.add(c.id)); setSelectedBasic(n); };
        return (
          <div style={{ position:'fixed',inset:0,zIndex:2000,background:'rgba(0,0,0,0.75)',display:'flex',alignItems:'center',justifyContent:'center',padding:24 }}
            onClick={()=>{setBasicCableModal(false);setSelectedBasic(new Set());}}>
            <div style={{ background:'var(--bg-secondary)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',width:'100%',maxWidth:640,maxHeight:'85vh',display:'flex',flexDirection:'column',boxShadow:'0 20px 60px rgba(0,0,0,0.6)' }} onClick={e=>e.stopPropagation()}>
              <div style={{ padding:'18px 24px 14px',borderBottom:'1px solid var(--border)',display:'flex',alignItems:'center',justifyContent:'space-between' }}>
                <div><div style={{ fontWeight:700,fontSize:16 }}>📺 Spectrum Basic Cable</div><div style={{ fontSize:12,color:'var(--text-muted)',marginTop:2 }}>{basicEpg.length} channels from your EPG · check the ones you want · click Add Selected</div></div>
                <button onClick={()=>{setBasicCableModal(false);setSelectedBasic(new Set());}} style={{ background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer',fontSize:20,lineHeight:1 }}>×</button>
              </div>
              <div style={{ padding:'12px 24px',borderBottom:'1px solid var(--border)',display:'flex',gap:8,alignItems:'center' }}>
                <input autoFocus type="text" placeholder="Search channels…" value={basicCableSearch} onChange={e=>setBasicCableSearch(e.target.value)}
                  style={{ flex:1,padding:'8px 12px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-primary)',fontSize:13,outline:'none' }}/>
                <button onClick={toggleAll} style={{ padding:'8px 12px',background:'rgba(255,255,255,0.06)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:12,whiteSpace:'nowrap' }}>{allSelected?'Deselect All':'Select All'}</button>
              </div>
              <div style={{ overflowY:'auto',flex:1 }}>
                {basicEpg.length===0
                  ? <div style={{ textAlign:'center',padding:40,color:'var(--text-muted)',fontSize:13 }}><div style={{ fontSize:32,marginBottom:12 }}>📅</div>No basic cable channels found in your EPG.<br/><span style={{ fontSize:11,marginTop:8,display:'block' }}>Import your Spectrum EPG in the EPG tab first.</span></div>
                  : filtered.map(epgCh => {
                    const sfCh = sfFor(epgCh);
                    const iptvMatch = findIptvMatch(epgCh);
                    const isChecked = selectedBasic.has(epgCh.id);
                    return (
                      <div key={epgCh.id} onClick={()=>{if(sfCh)return;const n=new Set(selectedBasic);isChecked?n.delete(epgCh.id):n.add(epgCh.id);setSelectedBasic(n);}}
                        style={{ display:'flex',alignItems:'center',gap:12,padding:'10px 24px',borderBottom:'1px solid rgba(255,255,255,0.04)',cursor:sfCh?'default':'pointer',background:isChecked?'rgba(99,102,241,0.1)':sfCh?'rgba(16,185,129,0.04)':'transparent' }}
                        onMouseEnter={e=>{if(!sfCh&&!isChecked)e.currentTarget.style.background='rgba(255,255,255,0.04)';}}
                        onMouseLeave={e=>{e.currentTarget.style.background=isChecked?'rgba(99,102,241,0.1)':sfCh?'rgba(16,185,129,0.04)':'transparent';}}>
                        <input type="checkbox" readOnly checked={isChecked||!!sfCh} disabled={!!sfCh} style={{ flexShrink:0 }}/>
                        {iptvMatch?.logo?<img src={iptvMatch.logo} alt="" style={{ width:36,height:26,objectFit:'contain',borderRadius:3,flexShrink:0 }} onError={e=>e.target.style.display='none'}/>:<span style={{ width:36,textAlign:'center',fontSize:16,flexShrink:0 }}>📺</span>}
                        <div style={{ flex:1,minWidth:0 }}>
                          <div style={{ fontSize:13,fontWeight:600,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }}>{epgCh.name}</div>
                          <div style={{ fontSize:11,marginTop:1 }}>
                            {sfCh?<span style={{ color:'#10b981' }}>Already a Channel: CH {sfCh.num}</span>
                              :iptvMatch?<span style={{ color:'#10b981' }}>✓ IPTV stream matched</span>
                              :<span style={{ color:'#f97316' }}>No IPTV match</span>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
              <div style={{ padding:'14px 24px',borderTop:'1px solid var(--border)',display:'flex',alignItems:'center',justifyContent:'space-between' }}>
                <div style={{ fontSize:12,color:'var(--text-muted)' }}>{selectedBasic.size} selected · {filtered.filter(c=>findIptvMatch(c)&&!epgToSfChannel.has(c.id)).length} have IPTV streams</div>
                <div style={{ display:'flex',gap:8 }}>
                  <button onClick={()=>{setBasicCableModal(false);setSelectedBasic(new Set());}} style={{ padding:'9px 18px',background:'rgba(255,255,255,0.06)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:13 }}>Cancel</button>
                  <button onClick={()=>applyBasicCable(basicEpg)} disabled={selectedBasic.size===0||applyingBasic}
                    style={{ padding:'9px 20px',background:'var(--accent)',border:'none',borderRadius:'var(--radius)',color:'white',fontWeight:700,cursor:'pointer',fontSize:13,opacity:selectedBasic.size===0?0.4:1 }}>
                    {applyingBasic?'Adding…':`Add Selected (${selectedBasic.size})`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Header */}
      <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:20 }}>
        <div style={{ fontSize:13,color:'var(--text-muted)' }}>{channels.length} channels</div>
        <div style={{ display:'flex',gap:8 }}>
          <button onClick={load} style={{ padding:'7px 12px',background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-muted)',cursor:'pointer',display:'flex',alignItems:'center',gap:6,fontSize:12 }}><RefreshCw size={13}/> Refresh</button>
          {channels.length>0&&<button onClick={clearAllChannels} style={{ padding:'7px 12px',background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.25)',borderRadius:'var(--radius)',color:'#ef4444',fontWeight:600,cursor:'pointer',display:'flex',alignItems:'center',gap:6,fontSize:12 }}><Trash2 size={13}/> Clear All</button>}
          {orionChannels.length>0&&<button onClick={()=>{setBasicCableModal(true);setBasicCableSearch('');}} style={{ padding:'7px 14px',background:'rgba(16,185,129,0.1)',border:'1px solid rgba(16,185,129,0.3)',borderRadius:'var(--radius)',color:'#10b981',fontWeight:600,cursor:'pointer',display:'flex',alignItems:'center',gap:6,fontSize:12 }}>📺 Basic Cable</button>}
        </div>
      </div>

      {/* Channel list */}
      {channels.length===0
        ? <div className="empty-state"><div className="empty-state-icon">📺</div><h3>No channels yet</h3><p>Create your first channel with the button above, or use Basic Cable to import from your EPG.</p></div>
        : <div style={{ display:'flex',flexDirection:'column',gap:8 }}>
            {[...channels].sort((a,b)=>(a.num||0)-(b.num||0)).map(ch=>(
              <div key={ch.id} style={{ display:'flex',alignItems:'center',gap:16,padding:'14px 18px',background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',transition:'border-color 0.2s' }}
                onMouseEnter={e=>e.currentTarget.style.borderColor='var(--border-accent)'} onMouseLeave={e=>e.currentTarget.style.borderColor='var(--border)'}>
                <div style={{ width:44,height:44,borderRadius:'var(--radius)',background:ch.logo?'#eef0f4':'var(--bg-tertiary)',padding:ch.logo?4:0,boxSizing:'border-box',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0,overflow:'hidden',fontSize:18,fontWeight:700,color:'var(--accent)' }}>
                  {ch.logo?<img src={ch.logo} alt="" style={{ width:'100%',height:'100%',objectFit:'contain' }} onError={e=>e.target.style.display='none'}/>:ch.num||'📺'}
                </div>
                <div style={{ flex:1,minWidth:0 }}>
                  <div style={{ fontWeight:700,fontSize:15 }}>{ch.num} — {ch.name}</div>
                  <div style={{ fontSize:12,color:'var(--text-muted)',marginTop:2,display:'flex',gap:10 }}>
                    {ch.group&&<span>{ch.group}</span>}
                    {ch.liveStreamId?<span style={{ color:'#f59e0b' }}>📡 24/7 Live</span>:(
                      ch.viewers && ch.viewers.length
                        ? <span style={{ color:'#10b981' }}>
                            ● {ch.viewers.length} watching — {ch.viewers.map(v=>v.device+' ('+v.ip+')').join(', ')}
                          </span>
                        : <span>{ch.running ? 'On air, no viewers' : 'Idle'}{ch.itemCount ? ' · '+ch.itemCount+(ch.lineupKind==='shows' ? (ch.itemCount===1?' show':' shows') : ch.lineupKind==='items' ? ' in lineup' : ' scheduled') : ''}</span>
                    )}
                    {ch.epgChannelId&&<span style={{ color:'var(--accent)' }}>📅 EPG linked</span>}
                  </div>
                </div>
                <div style={{ display:'flex',gap:6,flexShrink:0 }}>
                  <button onClick={()=>onWatch(ch.id)} style={{ padding:'6px 12px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:12,display:'flex',alignItems:'center',gap:5 }}><Monitor size={12}/> Watch</button>
                  <button onClick={()=>onOpen(ch.id)} style={{ padding:'6px 12px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:12,display:'flex',alignItems:'center',gap:5 }}><Edit2 size={12}/> Edit</button>
                  <button onClick={()=>del(ch.id,ch.name)} style={{ padding:'6px 10px',background:'rgba(239,68,68,0.08)',border:'1px solid rgba(239,68,68,0.2)',borderRadius:'var(--radius)',color:'#ef4444',cursor:'pointer' }}><Trash2 size={13}/></button>
                </div>
              </div>
            ))}
          </div>
      }

    </div>
  );
}
