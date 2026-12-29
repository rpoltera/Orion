import React, { useCallback, useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { Toast, inp, useToast } from './StreamForgeParts';

const PATIENCE = 5 * 60000;             // the AI may think for minutes

/** Channel Builder: the AI fills one channel, or without a channel all of them. onSaved() after it changed the channel. */
export default function AIScheduler({ call, channel, onSaved }) {
  const { API } = useApp();
  const base = API.replace('/api','');
  const [channels,setChannels]=useState([]);
  const [epgChannels,setEpgChannels]=useState([]);
  const [streams,setStreams]=useState([]);
  const targetCh = channel?.id || '';
  const [epgCh,setEpgCh]=useState('');
  const [date,setDate]=useState(new Date().toISOString().slice(0,10));
  const DEFAULT_PROMPT = `Match my library to the EPG schedule as closely as possible:
- Use TV shows when the EPG slot is a TV show, movies when it is a movie
- Honor the original air time — if a show airs at 9 PM on the EPG, schedule my matching show at 9 PM
- Match genre: news slots get news/documentary, drama slots get drama, comedy slots get comedy, kids slots get kids content
- Prefer the episode that would be next in sequence (lowest unwatched season/episode number)
- Fill every slot — if there is no exact match, use the closest genre fit from my library
- Do not leave any scheduled slot empty`;

  const [prompt,setPrompt]=useState(DEFAULT_PROMPT);
  const [building,setBuilding]=useState(false);
  const [results,setResults]=useState(null);
  const [applying,setApplying]=useState(false);
  const [toast,notify]=useToast();

  // Build All state
  const [batchSize,setBatchSize]=useState(50);
  const [buildingAll,setBuildingAll]=useState(false);
  const [buildAllLog,setBuildAllLog]=useState([]);
  const [buildAllProgress,setBuildAllProgress]=useState(null);
  const [buildAllDone,setBuildAllDone]=useState(null); // final summary

  // Build mode
  const [buildingNetwork,setBuildingNetwork]=useState(false);
  const [networkResults,setNetworkResults]=useState(null);
  const [guideUrl,setGuideUrl]=useState('');

  // Single build status
  const [buildStatus,setBuildStatus]=useState(null); // null | 'building' | 'done' | 'error'
  const [buildStatusMsg,setBuildStatusMsg]=useState('');

  // Create from EPG
  const [showCreateEpg,setShowCreateEpg]=useState(false);
  const [epgSelection,setEpgSelection]=useState(new Set());
  const [epgSearch,setEpgSearch]=useState('');
  const [creating,setCreating]=useState(false);

  const [epgChSearch, setEpgChSearch] = useState('');
  const [showEpgChPicker, setShowEpgChPicker] = useState(false);

  // Live stream hint
  const [streamHint,setStreamHint]=useState('');
  const [streamHintTime,setStreamHintTime]=useState('');
  const [streamHintDur,setStreamHintDur]=useState('30');

  const load=useCallback(()=>{
    Promise.all([call('GET','/api/sf/channels'),call('GET','/api/sf/epg?enabledOnly=1'),call('GET','/api/sf/streams')])
      .then(([chs,epg,sts])=>{ setChannels(chs); setEpgChannels(epg.channels||[]); setStreams(sts); }).catch(()=>{});
  },[call]);
  useEffect(()=>{load();},[load]);

  const build=async()=>{
    if(!epgCh){notify('Select an EPG reference channel',true);return;}
    setBuilding(true);setResults(null);setBuildStatus('building');setBuildStatusMsg('Sending request to AI…');
    try{
      setBuildStatusMsg('AI is analysing your library against the EPG schedule…');
      const r=await call('POST','/api/sf/ai/build-schedule',{channelId:epgCh,epgChannelId:epgCh,date,userPrompt:prompt,targetChannelId:targetCh},PATIENCE);
      setResults({...r,targetCh});
      setBuildStatus('done');
      setBuildStatusMsg(`Matched ${r.suggestions?.length||0} items · ${r.unmatchedSlots?.length||0} unmatched · ${r.programCount||0} EPG slots total`);
      notify(`✅ ${r.suggestions?.length||0} items matched`);
    }catch(e){
      setBuildStatus('error');
      setBuildStatusMsg(e.message);
      notify(e.message,true);
    }
    setBuilding(false);
  };

  const apply=async()=>{
    if(!results)return; setApplying(true);
    try{
      const r=await call('POST','/api/sf/ai/apply-schedule',{channelId:targetCh,suggestions:results.suggestions});
      notify(`✅ Added ${r.added} items to the list`);setResults(null);onSaved?.();
    }catch(e){notify(e.message,true);}
    setApplying(false);
  };

  const buildFromNetwork = async () => {
    setBuildingNetwork(true); setNetworkResults(null);
    try {
      const r = await call('POST', '/api/sf/ai/build-from-network', {
        targetChannelId: targetCh,
        channelDescription: 'match the schedule',
        guideUrl: guideUrl.trim(),
        date,
      }, PATIENCE);
      setNetworkResults(r);
      notify(`✅ Found ${r.suggestions?.length||0} items for this channel`);
    } catch(e) { notify(e.message, true); }
    setBuildingNetwork(false);
  };

  const applyNetworkSchedule = async () => {
    if (!networkResults?.suggestions?.length) return;
    setApplying(true);
    try {
      const r = await call('POST', '/api/sf/ai/apply-schedule', { channelId:targetCh, suggestions:networkResults.suggestions });
      notify(`✅ Added ${r.added} items to the list`); setNetworkResults(null); onSaved?.();
    } catch(e) { notify(e.message, true); }
    setApplying(false);
  };

  const addStreamHint=()=>{
    const s=streams.find(x=>x.id===streamHint);
    if(!s){notify('Select a stream first',true);return;}
    const line=`At ${streamHintTime||'a specific time'}, play live stream "${s.name}" for ${streamHintDur} minutes.`;
    setPrompt(p=>(p?p.trim()+'\n':'')+line);
    notify(`Added "${s.name}" to prompt`);
  };

  const [clearing, setClearing] = useState(false);
  const clearAndRebuild = async () => {
    const total = channels.filter(c => !c.liveStreamId).length;
    if (!window.confirm(`Clear all schedules for ${total} channels and rebuild with AI from scratch?\n\nThis cannot be undone.`)) return;
    setClearing(true);
    try {
      const r = await call('POST', '/api/sf/channels/clear-all-playout', {});
      notify(`✅ Cleared ${r.cleared} channel schedules — starting rebuild…`);
      // Don't await load() — just fire build-all immediately with forceAll=true
      // so it processes every channel regardless of React state timing
      setClearing(false);
      // Directly kick off build-all with forceAll flag bypassing empty-playout check
      setBuildingAll(true); setBuildAllLog([]); setBuildAllProgress(null); setBuildAllDone(null);
      const base2 = API.replace('/api', '');
      const res2 = await fetch(`${base2}/api/sf/ai/build-all`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, userPrompt: prompt, batchSize, forceAll: true }),
      });
      const reader2 = res2.body.getReader(); const decoder2 = new TextDecoder();
      let buf2 = '';
      while (true) {
        const { done, value } = await reader2.read(); if (done) break;
        buf2 += decoder2.decode(value);
        const lines = buf2.split('\n'); buf2 = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          try {
            const d = JSON.parse(line.slice(5));
            if (d.stage === 'start') setBuildAllProgress({ done: 0, total: d.total, remaining: d.remaining });
            else if (d.stage === 'building') setBuildAllProgress(p => ({ ...p, channel: d.channel }));
            else if (d.stage === 'built' || d.stage === 'error' || d.stage === 'skip') {
              setBuildAllProgress(p => ({ ...p, done: (p?.done||0) + 1 }));
              setBuildAllLog(l => [...l, d]);
            } else if (d.stage === 'done') { setBuildAllDone(d); setBuildingAll(false); await load(); }
            else if (d.error) { notify(d.error, true); setBuildingAll(false); }
          } catch {}
        }
      }
      setBuildingAll(false);
    } catch(e) { notify(e.message, true); setClearing(false); setBuildingAll(false); }
  };
  const buildAll=async()=>{
    if(!window.confirm(`Build AI schedules for all empty channels in batches of ${batchSize}?

This may take several minutes. Only channels with no playout content will be processed.

You can run again to continue where it left off.`)) return;
    setBuildingAll(true); setBuildAllLog([]); setBuildAllProgress(null); setBuildAllDone(null);
    try{
      const res=await fetch(`${base}/api/sf/ai/build-all`,{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({date,userPrompt:prompt,batchSize}),
      });
      const reader=res.body.getReader(); const decoder=new TextDecoder();
      let buf='';
      while(true){
        const {done,value}=await reader.read(); if(done) break;
        buf+=decoder.decode(value);
        const lines=buf.split('\n'); buf=lines.pop()||'';
        for(const line of lines){
          if(!line.startsWith('data:')) continue;
          try{
            const raw = line.slice(5).trim();
            if (!raw || raw[0] !== '{') continue; // skip non-JSON lines
            const d=JSON.parse(raw);
            if(d.error){
              notify(`Build error: ${d.error}`,true);
              setBuildAllLog(prev=>[...prev,{stage:'error',channel:'System',error:d.error}]);
              break;
            }
            if(d.stage==='start') setBuildAllProgress({total:d.total,remaining:d.remaining,done:0});
            if(['building','built','skip','error'].includes(d.stage)){
              setBuildAllLog(prev=>[...prev,d]);
              if(d.stage!=='building') setBuildAllProgress(p=>p?{...p,done:(p.done||0)+1}:null);
            }
            if(d.stage==='done'){
              setBuildAllDone(d);
              const msg = `✅ Built ${d.done} schedules${d.errors?.length?` (${d.errors.length} errors)`:''}${d.remaining>0?` — ${d.remaining} remaining, run again to continue`:''}`;
              notify(msg);
              load();
            }
          }catch(parseErr){
            console.warn('[BuildAll] SSE parse error:', parseErr.message, 'line:', line.slice(0,80));
          }
        }
      }
    }catch(e){notify(e.message,true);}
    setBuildingAll(false);
  };

  const existingEpgIds=new Set(channels.map(c=>c.epgChannelId).filter(Boolean));
  const existingNames=new Set(channels.map(c=>(c.name||'').toLowerCase()));
  const filteredEpg=epgChannels.filter(c=>{
    if(existingEpgIds.has(c.id)||existingNames.has((c.name||'').toLowerCase())) return false;
    return !epgSearch||(c.name||c.id).toLowerCase().includes(epgSearch.toLowerCase());
  });

  const createFromEpg=async()=>{
    if(!epgSelection.size){notify('Select at least one channel',true);return;}
    setCreating(true);
    try{
      const r=await call('POST','/api/sf/channels/create-from-epg',{epgChannelIds:[...epgSelection]});
      notify(`✅ Created ${r.created} channels`);setEpgSelection(new Set());setShowCreateEpg(false);load();
    }catch(e){notify(e.message,true);}
    setCreating(false);
  };

  const sectionLabel = { fontSize:10,fontWeight:700,color:'var(--text-muted)',letterSpacing:1.5,textTransform:'uppercase',marginBottom:10,display:'block' };
  const card = { background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:'18px 20px',marginBottom:12 };

  return (
    <div onClick={()=>setShowEpgChPicker(false)}>
      <Toast {...toast}/>
      <div style={{ display:'grid',gridTemplateColumns:'1fr 320px',gap:16,alignItems:'start' }}>

        {/* ── Left column ── */}
        <div>

          {/* EPG Reference */}
          {channel&&<div style={card}>
            <span style={sectionLabel}>TV guide to follow</span>
            <div style={{ marginBottom:10 }}>
              <label style={{ ...sectionLabel,marginBottom:5 }}>Base Schedule on this EPG Channel</label>
              <div style={{ position:'relative' }}>
                {/* Search input — shows selected name or placeholder */}
                <div style={{ display:'flex', gap:6 }}>
                  <div style={{ position:'relative', flex:1 }}>
                    <input
                      type="text"
                      placeholder="Search EPG channels…"
                      value={showEpgChPicker ? epgChSearch : (epgChannels.find(c=>c.id===epgCh)?.name || '')}
                      onChange={e=>{ setEpgChSearch(e.target.value); setShowEpgChPicker(true); }}
                      onFocus={()=>{ setEpgChSearch(''); setShowEpgChPicker(true); }}
                      style={{...inp, cursor:'text'}}
                    />
                    {epgCh && !showEpgChPicker && (
                      <button onClick={()=>{ setEpgCh(''); setEpgChSearch(''); }}
                        style={{ position:'absolute', right:8, top:'50%', transform:'translateY(-50%)', background:'none', border:'none', cursor:'pointer', color:'var(--text-muted)', padding:0, lineHeight:1, fontSize:14 }}>×</button>
                    )}
                  </div>
                </div>
                {/* Dropdown list */}
                {showEpgChPicker && (
                  <div style={{ position:'absolute', top:'100%', left:0, right:0, zIndex:200, background:'var(--bg-card)', border:'1px solid var(--border)', borderRadius:'var(--radius)', maxHeight:260, overflowY:'auto', boxShadow:'0 8px 24px rgba(0,0,0,0.4)', marginTop:2 }}
                    onMouseDown={e=>e.preventDefault()}>
                    {epgChannels
                      .filter(c => !epgChSearch || c.name.toLowerCase().includes(epgChSearch.toLowerCase()))
                      .slice(0, 100)
                      .map(c => (
                        <div key={c.id}
                          onClick={()=>{ setEpgCh(c.id); setShowEpgChPicker(false); setEpgChSearch(''); }}
                          style={{ padding:'9px 14px', fontSize:13, cursor:'pointer', borderBottom:'1px solid rgba(255,255,255,0.04)', color: epgCh===c.id ? 'var(--accent)' : 'var(--text-primary)', background: epgCh===c.id ? 'rgba(var(--accent-rgb),0.08)' : 'transparent' }}
                          onMouseEnter={e=>{ if(epgCh!==c.id) e.currentTarget.style.background='rgba(255,255,255,0.05)'; }}
                          onMouseLeave={e=>{ if(epgCh!==c.id) e.currentTarget.style.background='transparent'; }}>
                          {epgCh===c.id && '✓ '}{c.name}
                        </div>
                      ))}
                    {epgChannels.filter(c => !epgChSearch || c.name.toLowerCase().includes(epgChSearch.toLowerCase())).length === 0 && (
                      <div style={{ padding:'16px 14px', fontSize:12, color:'var(--text-muted)', textAlign:'center' }}>No channels match</div>
                    )}
                  </div>
                )}
              </div>
              <div style={{ fontSize:11,color:'var(--text-muted)',marginTop:5 }}>The AI will look at what this channel airs and match your library to it</div>
            </div>
            <div>
              <label style={{ ...sectionLabel,marginBottom:5 }}>Date to Reference</label>
              <input style={{ ...inp,maxWidth:200 }} type="date" value={date} onChange={e=>setDate(e.target.value)}/>
            </div>
          </div>}

          {channel&&<div style={card}>
            <span style={sectionLabel}>Or the network’s own schedule page</span>
            <input style={inp} aria-label="Schedule page" value={guideUrl} onChange={e=>setGuideUrl(e.target.value)} placeholder="https://example.com/tv-schedule"/>
            <div style={{ fontSize:11,color:'var(--text-muted)',marginTop:4 }}>The AI reads this page and matches its shows to your library.</div>
          </div>}

          {/* Your Request — EPG mode only */}
          <div style={card}>
            <span style={sectionLabel}>Your Request</span>
            <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:5 }}>
              <label style={{ ...sectionLabel,marginBottom:0 }}>Tell the AI what you want</label>
              <button onClick={()=>setPrompt(DEFAULT_PROMPT)} style={{ fontSize:11,background:'none',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-muted)',cursor:'pointer',padding:'3px 8px' }}>↺ Reset to default</button>
            </div>
            <textarea style={{ ...inp,minHeight:130,resize:'vertical' }} value={prompt} onChange={e=>setPrompt(e.target.value)}
              placeholder="Describe what you want the AI to build…"/>

            {/* Live stream hint */}
            {streams.length>0 && (
              <div style={{ marginTop:12 }}>
                <label style={{ ...sectionLabel,marginBottom:6,color:'var(--accent)' }}>📡 Add Live Stream to Schedule (Optional)</label>
                <div style={{ display:'flex',gap:8,alignItems:'center',flexWrap:'wrap' }}>
                  <select style={{ ...inp,flex:2,minWidth:160 }} value={streamHint} onChange={e=>setStreamHint(e.target.value)}>
                    <option value="">— Pick a stream —</option>
                    {streams.map(s=><option key={s.id} value={s.id}>{s.name}{s.group?` (${s.group})`:''}</option>)}
                  </select>
                  <input style={{ ...inp,width:100 }} type="time" value={streamHintTime} onChange={e=>setStreamHintTime(e.target.value)} placeholder="--:-- --"/>
                  <input style={{ ...inp,width:72 }} type="number" value={streamHintDur} onChange={e=>setStreamHintDur(e.target.value)} min={5} placeholder="30"/>
                  <button onClick={addStreamHint} style={{ padding:'9px 14px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:12,fontWeight:600,flexShrink:0 }}>+ Add to Prompt</button>
                </div>
                <div style={{ fontSize:11,color:'var(--text-muted)',marginTop:5 }}>Pick a stream, set a time and duration, then add it to your prompt so the AI schedules it</div>
              </div>
            )}
          </div>

          {/* Build All progress */}
          {(buildAllProgress||buildAllLog.length>0) && (
            <div style={{ ...card,borderColor:'rgba(99,102,241,0.3)' }}>
              <span style={sectionLabel}>Build All Progress</span>
              {buildAllProgress && (
                <div style={{ marginBottom:10 }}>
                  <div style={{ display:'flex',justifyContent:'space-between',fontSize:12,marginBottom:6 }}>
                    <span style={{ color:'var(--text-muted)' }}>{buildAllProgress.done||0} / {buildAllProgress.total} channels</span>
                    {buildAllProgress.remaining>0&&<span style={{ color:'#f59e0b' }}>{buildAllProgress.remaining} more after this batch</span>}
                  </div>
                  <div style={{ height:5,background:'var(--bg-tertiary)',borderRadius:3 }}>
                    <div style={{ height:'100%',background:'var(--accent)',borderRadius:3,width:`${buildAllProgress.total>0?Math.round(((buildAllProgress.done||0)/buildAllProgress.total)*100):0}%`,transition:'width 0.3s' }}/>
                  </div>
                </div>
              )}
              <div style={{ maxHeight:140,overflowY:'auto',fontSize:11 }}>
                {buildAllLog.slice(-20).map((e,i)=>(
                  <div key={i} style={{ marginBottom:2,color:e.stage==='error'?'#ef4444':e.stage==='built'?'#10b981':'var(--text-muted)' }}>
                    {e.stage==='built'?'✓':e.stage==='error'?'✗':e.stage==='skip'?'–':'▶'} {e.channel}{e.matched!=null?` — ${e.matched} items`:''}{e.error?` — ${e.error}`:''}{e.reason?` — ${e.reason}`:''}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Action buttons */}
          <div style={{ display:'flex',gap:10 }}>
            {channel&&(!guideUrl.trim()
              ? <button onClick={build} disabled={building} style={{ flex:2,padding:'13px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',gap:8,fontSize:14 }}>
                  <Bot size={15}/> {building?'Building…':'Fill this channel'}
                </button>
              : <button onClick={buildFromNetwork} disabled={buildingNetwork} style={{ flex:2,padding:'13px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',gap:8,fontSize:14 }}>
                  <Bot size={15}/> {buildingNetwork?'Reading the page…':'Fill this channel'}
                </button>
            )}
            {!channel&&<>
            <button onClick={buildAll} disabled={buildingAll||clearing} style={{ flex:1,padding:'13px',background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',fontWeight:700,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',gap:8,fontSize:13 }}>
              <Bot size={14}/> {buildingAll?`Building… (${buildAllProgress?.done||0}/${buildAllProgress?.total||'?'})` :'Build All Channels'}
            </button>
            <button onClick={clearAndRebuild} disabled={buildingAll||clearing} title="Clear all schedules and rebuild from scratch with AI"
              style={{ padding:'13px 16px',background:'rgba(239,68,68,0.08)',border:'1px solid rgba(239,68,68,0.25)',borderRadius:'var(--radius)',color:'#ef4444',fontWeight:700,cursor:'pointer',fontSize:13,display:'flex',alignItems:'center',gap:6,flexShrink:0 }}>
              🗑️ {clearing?'Clearing…':'Clear & Rebuild All'}
            </button>
            <button onClick={()=>setShowCreateEpg(v=>!v)} style={{ padding:'13px 16px',background:showCreateEpg?'rgba(16,185,129,0.15)':'var(--bg-card)',border:`1px solid ${showCreateEpg?'rgba(16,185,129,0.4)':'var(--border)'}`,borderRadius:'var(--radius)',color:showCreateEpg?'#10b981':'var(--text-secondary)',fontWeight:700,cursor:'pointer',fontSize:13,flexShrink:0 }}>
              📺 Create from EPG
            </button>
            </>}
          </div>

          {/* Create from EPG panel */}
          {!channel && showCreateEpg && (
            <div style={{ ...card,marginTop:12,borderColor:'rgba(16,185,129,0.25)' }}>
              <span style={sectionLabel}>Create Channels from EPG</span>
              {epgChannels.length===0
                ? <div style={{ color:'var(--text-muted)',fontSize:13 }}>No EPG imported yet — go to the EPG tab first.</div>
                : <>
                  <div style={{ display:'flex',gap:8,marginBottom:10 }}>
                    <input style={{ ...inp,flex:1 }} value={epgSearch} onChange={e=>setEpgSearch(e.target.value)} placeholder="Search channels…"/>
                    <button onClick={()=>setEpgSelection(new Set(filteredEpg.map(c=>c.id)))} style={{ padding:'7px 12px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:12 }}>All</button>
                    <button onClick={()=>setEpgSelection(new Set())} style={{ padding:'7px 12px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:12 }}>None</button>
                    <span style={{ padding:'7px 12px',fontSize:12,color:'var(--accent)',fontWeight:700 }}>{epgSelection.size} selected</span>
                  </div>
                  <div style={{ maxHeight:280,overflowY:'auto',border:'1px solid var(--border)',borderRadius:'var(--radius)' }}>
                    {filteredEpg.length===0
                      ? <div style={{ padding:16,textAlign:'center',color:'var(--text-muted)',fontSize:12 }}>All EPG channels already have a Channel mapping.</div>
                      : filteredEpg.map(c=>(
                        <label key={c.id} style={{ display:'flex',alignItems:'center',gap:10,padding:'9px 14px',borderBottom:'1px solid rgba(255,255,255,0.04)',cursor:'pointer',background:epgSelection.has(c.id)?'rgba(99,102,241,0.08)':'transparent' }}>
                          <input type="checkbox" checked={epgSelection.has(c.id)} onChange={e=>setEpgSelection(prev=>{const n=new Set(prev);e.target.checked?n.add(c.id):n.delete(c.id);return n;})} style={{ width:15,height:15,accentColor:'var(--accent)' }}/>
                          {c.logo?<img src={c.logo} alt="" style={{ width:28,height:28,objectFit:'contain',borderRadius:3 }} onError={e=>e.target.style.display='none'}/>:<span>📺</span>}
                          <div style={{ flex:1,minWidth:0 }}>
                            <div style={{ fontWeight:600,fontSize:13,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }}>{c.name||c.id}</div>
                            <div style={{ fontSize:10,color:'var(--text-muted)' }}>{c.id}</div>
                          </div>
                        </label>
                      ))
                    }
                  </div>
                  <button onClick={createFromEpg} disabled={creating||!epgSelection.size} style={{ width:'100%',marginTop:10,padding:'11px',background:epgSelection.size?'#10b981':'var(--bg-tertiary)',color:epgSelection.size?'white':'var(--text-muted)',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:epgSelection.size?'pointer':'not-allowed',fontSize:13 }}>
                    {creating?'Creating…':`📺 Create ${epgSelection.size} Channel${epgSelection.size!==1?'s':''} from EPG`}
                  </button>
                </>
              }
            </div>
          )}
        </div>

        {/* ── Right column — Results ── */}
        <div style={{ position:'sticky',top:20 }}>
          {channel && <div style={{ ...card,marginBottom:0 }}>
            <span style={sectionLabel}>AI Results</span>
            {!results && !networkResults
              ? <div style={{ color:'var(--text-muted)',fontSize:13,padding:'20px 0',textAlign:'center' }}>Results will appear here after building a schedule.</div>
              : <>
                <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:10 }}>
                  <span style={{ fontSize:13,fontWeight:700,color:'#10b981' }}>
                    ✓ {(results||networkResults)?.suggestions?.length||0} {networkResults?'items found':'matched'}
                  </span>
                  <button onClick={results?apply:applyNetworkSchedule} disabled={applying}
                    style={{ padding:'7px 14px',background:'#10b981',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer',fontSize:12 }}>
                    {applying?'Applying…':'Apply to Channel →'}
                  </button>
                </div>
                <div style={{ maxHeight:300,overflowY:'auto' }}>
                  {((results||networkResults)?.suggestions||[]).map((m,i)=>(
                    <div key={i} style={{ padding:'6px 0',borderBottom:'1px solid rgba(255,255,255,0.04)',fontSize:12 }}>
                      <span style={{ color:'var(--text-secondary)' }}>{m.item?.title||m.title}</span>
                      {m.reason&&<span style={{ fontSize:10,color:'var(--text-muted)',marginLeft:6 }}>— {m.reason}</span>}
                    </div>
                  ))}
                </div>
              </>
            }
          </div>}

          {results?.unmatchedSlots?.length>0 && (
            <div style={{ ...card,marginTop:12,borderColor:'rgba(245,158,11,0.2)' }}>
              <span style={{ ...sectionLabel,color:'#f59e0b' }}>Unmatched EPG Slots</span>
              <div style={{ maxHeight:200,overflowY:'auto' }}>
                {results.unmatchedSlots.map((u,i)=>(
                  <div key={i} style={{ padding:'5px 0',borderBottom:'1px solid rgba(255,255,255,0.04)',fontSize:12,color:'var(--text-muted)' }}>{u}</div>
                ))}
              </div>
            </div>
          )}

          {!channel && <div style={{ ...card,marginTop:12 }}>
            <span style={sectionLabel}>Build All Settings</span>
            <label style={{ ...sectionLabel,marginBottom:5 }}>Batch Size</label>
            <input style={inp} type="number" value={batchSize} onChange={e=>setBatchSize(+e.target.value)} min={1} max={500}/>
            <div style={{ fontSize:11,color:'var(--text-muted)',marginTop:5 }}>Channels per run. 50 for cloud AI, any size for local Ollama.</div>
          </div>}
        </div>
      </div>
    </div>
  );
}
