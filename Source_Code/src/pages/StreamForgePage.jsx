import React, { useState, useEffect, useCallback, useRef } from 'react';
import Hls from 'hls.js';
import { useApp } from '../contexts/AppContext';
import TvStatic from '../components/TvStatic';
import { findsStreams } from '../edition';
import ChannelBuilder from '../components/ChannelBuilder';
import { Field, Modal, Toast, inp, useToast } from '../components/StreamForgeParts';
import { Tv2, Radio, Plus, Trash2, Edit2, RefreshCw, Settings, Library, Calendar, Bot, Monitor, ChevronRight, Signal } from 'lucide-react';

// ── API — always talks to Orion's own server at /api/sf/* ─────────────────────


function useSFApi() {
  const { API } = useApp();
  const base = API.replace('/api', '');
  return useCallback(async (method, endpoint, body, patience = 5000) => {
    // A hung endpoint must not lock the whole page. The AI gets longer.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), patience);
    try {
      const res = await fetch(`${base}${endpoint}`, {
        method,
        signal: ctrl.signal,
        headers: body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
        body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `${res.status} ${res.statusText}`);
      const ct = res.headers.get('content-type') || '';
      return ct.includes('json') ? res.json() : res.text();
    } finally {
      clearTimeout(timer);
    }
  }, [base]);
}

// ── Shared helpers ────────────────────────────────────────────────────────────
function fmtDur(s) {
  if (!s || s < 0) return '0:00';
  const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=Math.floor(s%60);
  return h?`${h}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`:`${m}:${String(sec).padStart(2,'0')}`;
}
function fmtTs(ts) { return ts ? new Date(ts).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}) : ''; }

// ── Dashboard ─────────────────────────────────────────────────────────────────
function Dashboard({ call, onTabChange }) {
  const [status, setStatus] = useState(null);
  useEffect(() => { call('GET','/api/sf/status').then(setStatus).catch(()=>{}); }, []);
  const stats = [
    { icon:'📺', label:'Channels',    val:status?.channelCount??'—',                                             tab:'builder'   },
    { icon:'🎬', label:'Media Items', val:status?.mediaCount!=null?status.mediaCount.toLocaleString():'—',       tab:'libraries' },
    { icon:'📡', label:'Live Streams',val:status?.streamCount??'—',                                              tab:'streams'   },
    { icon:'📅', label:'EPG Channels',val:status?.epgChannelCount??'—',                                          tab:'epg'       },
  ];
  return (
    <div>
      <div style={{ display:'flex',alignItems:'center',gap:10,marginBottom:24,padding:'10px 14px',background:'rgba(16,185,129,0.08)',border:'1px solid rgba(16,185,129,0.2)',borderRadius:'var(--radius-lg)' }}>
        <div style={{ width:8,height:8,borderRadius:'50%',background:'#10b981',boxShadow:'0 0 8px #10b981' }}/>
        <span style={{ fontSize:13,color:'#10b981',fontWeight:600 }}>Channel engine running inside Orion</span>
        {status && <span style={{ fontSize:11,color:'var(--text-muted)',marginLeft:8 }}>· {status.hwEncoder} · ffmpeg ready</span>}
      </div>
      <div style={{ display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:16,marginBottom:28 }}>
        {stats.map(c=>(
          <div key={c.label} onClick={()=>onTabChange(c.tab)} style={{ background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:'20px 24px',cursor:'pointer',transition:'all 0.2s' }}
            onMouseEnter={e=>{e.currentTarget.style.borderColor='var(--border-accent)';e.currentTarget.style.transform='translateY(-2px)'}}
            onMouseLeave={e=>{e.currentTarget.style.borderColor='var(--border)';e.currentTarget.style.transform=''}}>
            <div style={{ fontSize:28,marginBottom:8 }}>{c.icon}</div>
            <div style={{ fontSize:28,fontWeight:800,marginBottom:4 }}>{c.val}</div>
            <div style={{ fontSize:12,color:'var(--text-muted)' }}>{c.label}</div>
          </div>
        ))}
      </div>
      <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:16 }}>
        <div style={{ background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:20 }}>
          <div style={{ fontWeight:700,fontSize:14,marginBottom:16 }}>⚡ Quick Actions</div>
          {[
            {label:'Create a Channel',    icon:<Plus size={14}/>,    tab:'builder',first:'new'},
            {label:'Build AI Schedule',   icon:<Bot size={14}/>,     tab:'builder',first:'ai'},
            {label:'Import EPG Data',     icon:<Calendar size={14}/>,tab:'epg'},
            {label:'Add Your Own Stream',     icon:<Radio size={14}/>,   tab:'streams'},
            {label:'Watch Live TV',       icon:<Monitor size={14}/>, tab:'watch'},
          ].map(a=>(
            <div key={a.label} onClick={()=>onTabChange(a.tab,a.first)} style={{ display:'flex',alignItems:'center',gap:10,padding:'10px 12px',borderRadius:'var(--radius)',cursor:'pointer',marginBottom:4,transition:'background 0.15s' }}
              onMouseEnter={e=>e.currentTarget.style.background='var(--bg-hover)'}
              onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
              <span style={{ color:'var(--accent)' }}>{a.icon}</span>
              <span style={{ fontSize:13 }}>{a.label}</span>
              <ChevronRight size={12} style={{ marginLeft:'auto',color:'var(--text-muted)' }}/>
            </div>
          ))}
        </div>
        <div style={{ background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:20 }}>
          <div style={{ fontWeight:700,fontSize:14,marginBottom:16 }}>🔗 Output URLs</div>
          {[
            { label:'M3U Playlist', url:`${window.location.origin}/sf/iptv.m3u` },
            { label:'XMLTV EPG',    url:`${window.location.origin}/sf/xmltv.xml` },
          ].map(u=>(
            <div key={u.label} style={{ marginBottom:14 }}>
              <div style={{ fontSize:11,color:'var(--text-muted)',fontWeight:700,letterSpacing:0.5,marginBottom:4 }}>{u.label}</div>
              <div style={{ display:'flex',gap:8 }}>
                <code style={{ flex:1,fontSize:11,padding:'6px 10px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--accent)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }}>{u.url}</code>
                <button onClick={()=>navigator.clipboard.writeText(u.url)} style={{ padding:'6px 10px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-muted)',cursor:'pointer',fontSize:11,flexShrink:0 }}>Copy</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Live Streams ──────────────────────────────────────────────────────────────
function LiveStreams({ call }) {
  const [streams,setStreams]=useState([]);
  const [modal,setModal]=useState(false);
  const [editing,setEditing]=useState(null);
  const [form,setForm]=useState({name:'',url:'',group:'',logo:''});
  const [resolveUrl,setResolveUrl]=useState('');
  const [resolving,setResolving]=useState(false);
  const [toast,notify]=useToast();
  const [importModal,setImportModal]=useState(false);
  const [importList,setImportList]=useState([]);
  const [importSearch,setImportSearch]=useState('');
  const [importSelected,setImportSelected]=useState(new Set());
  const [importing,setImporting]=useState(false);
  const [importLoading,setImportLoading]=useState(false);
  const [importGroupFilter,setImportGroupFilter]=useState('');

  const [testModal,setTestModal]=useState(null);
  const [testStatus,setTestStatus]=useState('idle'); // idle|loading|playing|error
  const [testError,setTestError]=useState('');
  const testVideoRef=useRef(null);
  const testHlsRef=useRef(null);
  const { API } = useApp();
  const base = API.replace('/api','');

  const load=useCallback(()=>call('GET','/api/sf/streams').then(setStreams).catch(()=>{}),[call]);
  useEffect(()=>{ load(); },[load]);

  const save=async()=>{ if(!form.name.trim()||!form.url.trim()){notify('Name and URL required',true);return;} try{ if(editing) await call('PUT',`/api/sf/streams/${editing.id}`,form); else await call('POST','/api/sf/streams',form); notify('\u2705 Stream saved'); setModal(false); load(); }catch(e){notify(e.message,true);} };
  const del=async(id,name)=>{ if(!window.confirm(`Delete "${name}"?`))return; await call('DELETE',`/api/sf/streams/${id}`);notify('Deleted');load(); };
  const resolve=async()=>{ if(!resolveUrl)return; setResolving(true); try{ const r=await call('POST','/api/sf/streams/resolve',{url:resolveUrl}); if(r.streamUrl){setForm(f=>({...f,url:r.streamUrl}));notify('\u2705 Extracted');}else notify('Could not extract',true); }catch(e){notify(e.message,true);} setResolving(false); };

  const closeTest = () => {
    if (testHlsRef.current) { testHlsRef.current.destroy(); testHlsRef.current=null; }
    if (testVideoRef.current) { testVideoRef.current.src=''; }
    setTestModal(null); setTestStatus('idle'); setTestError('');
  };

  const testStream = async (s) => {
    setTestModal(s); setTestStatus('loading'); setTestError('');
    const video = testVideoRef.current;
    if (!video) return;
    const url = s.url;
    // Try native first (e.g. HLS on Safari), else use HLS.js
    if (Hls.isSupported()) {
      const hls = new Hls({ liveSyncDurationCount:6, liveMaxLatencyDurationCount:15, maxBufferLength:60, maxMaxBufferLength:120, manifestLoadingTimeOut:8000, manifestLoadingMaxRetry:1 });
      testHlsRef.current = hls;
      hls.on(Hls.Events.ERROR, (e,d) => { if (d.fatal) { setTestStatus('error'); setTestError(d.details||'Stream failed to load'); hls.destroy(); }});
      hls.on(Hls.Events.MANIFEST_PARSED, () => { video.play().then(()=>setTestStatus('playing')).catch(()=>setTestStatus('playing')); });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
      video.oncanplay = () => { video.play(); setTestStatus('playing'); };
      video.onerror = () => { setTestStatus('error'); setTestError('Stream failed'); };
    } else {
      // Fall back to direct URL (MPEG-TS etc)
      video.src = url;
      video.oncanplay = () => { video.play(); setTestStatus('playing'); };
      video.onerror = () => { setTestStatus('error'); setTestError('Cannot play this stream format in browser'); };
    }
  };

  const openImportModal=async()=>{ setImportModal(true);setImportLoading(true);setImportSearch('');setImportGroupFilter(''); try{ const r=await call('GET','/api/sf/import/orion-iptv/preview'); setImportList(r.channels||[]); setImportSelected(new Set((r.channels||[]).filter(c=>c.alreadyImported).map(c=>c.id))); }catch(e){notify(e.message,true);setImportModal(false);} setImportLoading(false); };
  const doImport=async()=>{ const orig=new Set(importList.filter(c=>c.alreadyImported).map(c=>c.id)); const toAdd=[...importSelected].filter(id=>!orig.has(id)); const toRemove=[...orig].filter(id=>!importSelected.has(id)); if(!toAdd.length&&!toRemove.length){notify('No changes');return;} setImporting(true); try{ const rs=importList.filter(c=>toRemove.includes(c.id)&&c.sfStreamId).map(c=>c.sfStreamId); const rc=importList.filter(c=>toRemove.includes(c.id)&&c.sfChannelId).map(c=>c.sfChannelId); const r=await call('POST','/api/sf/import/orion-iptv/sync',{selectedIds:toAdd,removeStreamIds:rs,removeChannelIds:rc}); notify(`\u2705 Added ${r.added}, removed ${r.removed}`); setImportModal(false);load(); }catch(e){notify(e.message,true);} setImporting(false); };

  const importGroups=[...new Set(importList.map(c=>c.group).filter(Boolean))].sort();
  const filteredImport=importList.filter(c=>{ const ms=!importSearch||c.name.toLowerCase().includes(importSearch.toLowerCase())||(c.group||'').toLowerCase().includes(importSearch.toLowerCase()); const mg=!importGroupFilter||c.group===importGroupFilter; return ms&&mg; });
  const allSel=filteredImport.length>0&&filteredImport.every(c=>importSelected.has(c.id));
  const toggleAll=()=>{ const n=new Set(importSelected); if(allSel) filteredImport.forEach(c=>n.delete(c.id)); else filteredImport.forEach(c=>n.add(c.id)); setImportSelected(n); };

  const inp={width:'100%',padding:'9px 12px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-primary)',fontSize:13,outline:'none',boxSizing:'border-box'};

  return (
    <div>
      <Toast {...toast}/>
      {/* Test stream modal */}
      {testModal && (
        <div style={{ position:'fixed',inset:0,zIndex:2000,background:'rgba(0,0,0,0.85)',display:'flex',alignItems:'center',justifyContent:'center',padding:24 }} onClick={closeTest}>
          <div style={{ background:'#000',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',width:'100%',maxWidth:720,boxShadow:'0 20px 60px rgba(0,0,0,0.8)' }} onClick={e=>e.stopPropagation()}>
            <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',padding:'12px 18px',borderBottom:'1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ fontSize:13,fontWeight:700,color:'white' }}>▶ Testing: {testModal.name}</div>
              <button onClick={closeTest} style={{ background:'none',border:'none',color:'rgba(255,255,255,0.5)',cursor:'pointer',fontSize:20,lineHeight:1 }}>×</button>
            </div>
            <div style={{ position:'relative',background:'#000',aspectRatio:'16/9' }}>
              <video ref={testVideoRef} style={{ width:'100%',height:'100%',display:'block' }} controls autoPlay muted/>
              {testStatus !== 'playing' && (
                <div style={{ position:'absolute',inset:0,display:'flex',alignItems:'center',justifyContent:'center',flexDirection:'column',gap:12,background:'rgba(0,0,0,0.7)' }}>
                  {testStatus==='loading' && <><div style={{ width:36,height:36,border:'3px solid rgba(255,255,255,0.1)',borderTop:'3px solid #06b6d4',borderRadius:'50%',animation:'spin 0.8s linear infinite' }}/><div style={{ color:'rgba(255,255,255,0.6)',fontSize:13 }}>Connecting…</div></>}
                  {testStatus==='error' && <><div style={{ fontSize:28 }}>⚠️</div><div style={{ color:'#ef4444',fontSize:13,textAlign:'center',maxWidth:280 }}>{testError}</div></>}
                  <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
                </div>
              )}
            </div>
            <div style={{ padding:'10px 18px',fontSize:11,color:'rgba(255,255,255,0.3)',borderTop:'1px solid rgba(255,255,255,0.06)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }}>{testModal.url}</div>
          </div>
        </div>
      )}

      {importModal&&(
        <div style={{ position:'fixed',inset:0,zIndex:2000,background:'rgba(0,0,0,0.75)',display:'flex',alignItems:'center',justifyContent:'center',padding:24 }} onClick={()=>setImportModal(false)}>
          <div style={{ background:'var(--bg-secondary)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',width:'100%',maxWidth:580,maxHeight:'85vh',display:'flex',flexDirection:'column',boxShadow:'0 20px 60px rgba(0,0,0,0.6)' }} onClick={e=>e.stopPropagation()}>
            <div style={{ padding:'18px 24px',borderBottom:'1px solid var(--border)',display:'flex',alignItems:'center',justifyContent:'space-between' }}>
              <div style={{ fontWeight:700,fontSize:16 }}>\u2b07\ufe0f Import from Orion IPTV</div>
              <button onClick={()=>setImportModal(false)} style={{ background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer',fontSize:20,lineHeight:1 }}>\u00d7</button>
            </div>
            <div style={{ padding:'14px 24px',borderBottom:'1px solid var(--border)',display:'flex',gap:8,alignItems:'center' }}>
              <input value={importSearch} onChange={e=>setImportSearch(e.target.value)} placeholder="Search channels\u2026" style={{ flex:1,padding:'8px 12px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-primary)',fontSize:13,outline:'none' }}/>
              <select value={importGroupFilter} onChange={e=>setImportGroupFilter(e.target.value)} style={{ padding:'8px 10px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-primary)',fontSize:12,outline:'none',maxWidth:160 }}>
                <option value="">All Groups</option>{importGroups.map(g=><option key={g} value={g}>{g}</option>)}
              </select>
              <button onClick={toggleAll} style={{ padding:'8px 12px',background:'rgba(255,255,255,0.06)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:12,whiteSpace:'nowrap' }}>{allSel?'Deselect All':'Select All'}</button>
            </div>
            <div style={{ overflowY:'auto',flex:1,padding:'8px 16px' }}>
              {importLoading?<div style={{ textAlign:'center',padding:40,color:'var(--text-muted)' }}>Loading\u2026</div>:filteredImport.length===0?<div style={{ textAlign:'center',padding:40,color:'var(--text-muted)' }}>No channels</div>:filteredImport.map(c=>(
                <div key={c.id} onClick={()=>{ const s=new Set(importSelected); s.has(c.id)?s.delete(c.id):s.add(c.id); setImportSelected(s); }}
                  style={{ display:'flex',alignItems:'center',gap:12,padding:'9px 10px',borderRadius:'var(--radius)',cursor:'pointer',background:importSelected.has(c.id)?'rgba(99,102,241,0.12)':'transparent',marginBottom:2 }}
                  onMouseEnter={e=>{ e.currentTarget.style.background=importSelected.has(c.id)?'rgba(99,102,241,0.18)':'rgba(255,255,255,0.04)'; }}
                  onMouseLeave={e=>{ e.currentTarget.style.background=importSelected.has(c.id)?'rgba(99,102,241,0.12)':'transparent'; }}>
                  <input type="checkbox" readOnly checked={importSelected.has(c.id)} style={{ flexShrink:0 }}/>
                  {c.logo?<img src={c.logo} alt="" style={{ width:32,height:22,objectFit:'contain',borderRadius:3,flexShrink:0 }} onError={e=>e.target.style.display='none'}/>:<span style={{ width:32,textAlign:'center',fontSize:16 }}>\ud83d\udce1</span>}
                  <div style={{ flex:1,minWidth:0 }}><div style={{ fontSize:13,fontWeight:600,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }}>{c.name}</div>{c.group&&<div style={{ fontSize:11,color:'var(--text-muted)' }}>{c.group}</div>}</div>
                  {c.alreadyImported&&<span style={{ fontSize:11,color:'#10b981',flexShrink:0 }}>\u2713 In SF</span>}
                </div>
              ))}
            </div>
            <div style={{ padding:'16px 24px',borderTop:'1px solid var(--border)',display:'flex',alignItems:'center',justifyContent:'space-between' }}>
              <div style={{ fontSize:12,color:'var(--text-muted)' }}>{[...importSelected].filter(id=>!new Set(importList.filter(c=>c.alreadyImported).map(c=>c.id)).has(id)).length} to add</div>
              <div style={{ display:'flex',gap:8 }}>
                <button onClick={()=>setImportModal(false)} style={{ padding:'9px 18px',background:'rgba(255,255,255,0.06)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:13 }}>Cancel</button>
                <button onClick={doImport} disabled={importing} style={{ padding:'9px 20px',background:'var(--accent)',border:'none',borderRadius:'var(--radius)',color:'white',fontWeight:700,cursor:'pointer',fontSize:13 }}>{importing?'Applying\u2026':'Apply Changes'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
      <div style={{ display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:20 }}>
        <div style={{ fontSize:13,color:'var(--text-muted)' }}>{streams.length} streams</div>
        <div style={{ display:'flex',gap:8 }}>
          <button onClick={openImportModal} style={{ padding:'7px 14px',background:'rgba(99,102,241,0.12)',border:'1px solid rgba(99,102,241,0.3)',borderRadius:'var(--radius)',color:'#818cf8',fontWeight:600,cursor:'pointer',display:'flex',alignItems:'center',gap:6,fontSize:12 }}>\u2b07\ufe0f Import from Orion IPTV</button>
          <button onClick={()=>{setEditing(null);setForm({name:'',url:'',group:'',logo:''});setModal(true);}} style={{ padding:'7px 14px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:600,cursor:'pointer',display:'flex',alignItems:'center',gap:6,fontSize:12 }}><Plus size={13}/> Add Stream</button>
        </div>
      </div>
      {streams.length===0?<div className="empty-state"><div className="empty-state-icon">\ud83d\udce1</div><h3>No live streams yet</h3><p>Add your own stream addresses, or import from Orion IPTV.</p></div>
        :<div style={{ display:'flex',flexDirection:'column',gap:8 }}>
          {streams.map(s=>(
            <div key={s.id} style={{ display:'flex',alignItems:'center',gap:14,padding:'14px 18px',background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)' }} onMouseEnter={e=>e.currentTarget.style.borderColor='var(--border-accent)'} onMouseLeave={e=>e.currentTarget.style.borderColor='var(--border)'}>
              <span style={{ fontSize:20,flexShrink:0 }}>\ud83d\udce1</span>
              <div style={{ flex:1,minWidth:0 }}><div style={{ fontWeight:700,fontSize:14 }}>{s.name}</div><div style={{ fontSize:11,color:'var(--text-muted)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',marginTop:2 }}>{s.url}</div></div>
              <div style={{ display:'flex',gap:6 }}>
                <button onClick={()=>testStream(s)} style={{ padding:'6px 12px',background:'rgba(6,182,212,0.12)',border:'1px solid rgba(6,182,212,0.3)',borderRadius:'var(--radius)',color:'#06b6d4',cursor:'pointer',fontSize:12,fontWeight:700,display:'flex',alignItems:'center',gap:5 }}>▶ Test</button>
                <button onClick={()=>{setEditing(s);setForm({name:s.name,url:s.url,group:s.group||'',logo:s.logo||''});setModal(true);}} style={{ padding:'6px 10px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer' }}><Edit2 size={13}/></button>
                <button onClick={()=>del(s.id,s.name)} style={{ padding:'6px 10px',background:'rgba(239,68,68,0.08)',border:'1px solid rgba(239,68,68,0.2)',borderRadius:'var(--radius)',color:'#ef4444',cursor:'pointer' }}><Trash2 size={13}/></button>
              </div>
            </div>
          ))}
        </div>
      }
      <Modal open={modal} onClose={()=>setModal(false)} title={editing?`Edit: ${editing.name}`:'Add your own stream'}>
        <Field label="Stream Name"><input style={inp} value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></Field>
        <Field label="Stream URL"><input style={inp} value={form.url} onChange={e=>setForm(f=>({...f,url:e.target.value}))} placeholder="https://\u2026 or rtmp://\u2026"/></Field>
        <Field label="Group"><input style={inp} value={form.group} onChange={e=>setForm(f=>({...f,group:e.target.value}))}/></Field>
        <Field label="Logo URL"><input style={inp} value={form.logo} onChange={e=>setForm(f=>({...f,logo:e.target.value}))}/></Field>
        {findsStreams && <Field label="Resolve from page URL" hint="Paste a player page and extract the stream URL"><div style={{ display:'flex',gap:8 }}><input style={{...inp,flex:1}} value={resolveUrl} onChange={e=>setResolveUrl(e.target.value)} placeholder="https://\u2026"/><button onClick={resolve} disabled={resolving} style={{ padding:'9px 14px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:12,whiteSpace:'nowrap' }}>{resolving?'\u2026':'Extract'}</button></div></Field>}
        <div style={{ display:'flex',gap:10,marginTop:8 }}>
          <button onClick={()=>setModal(false)} style={{ flex:1,padding:'10px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontWeight:600 }}>Cancel</button>
          <button onClick={save} style={{ flex:2,padding:'10px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer' }}>Save Stream</button>
        </div>
      </Modal>
    </div>
  );
}

// ── EPG ───────────────────────────────────────────────────────────────────────
function EPGManager({ call }) {
  const [epg,setEpg]=useState({channels:[],programs:[],importedAt:null,disabledChannels:[]});
  const [disabled,setDisabled]=useState(new Set());
  const [epgSearch,setEpgSearch]=useState('');
  const [epgGroup,setEpgGroup]=useState('');
  const [collapsedGroups,setCollapsedGroups]=useState(new Set());
  const [importUrl,setImportUrl]=useState('');
  const [importing,setImporting]=useState(false);
  const [browse,setBrowse]=useState(null);
  const [toast,notify]=useToast();
  const [epgTab,setEpgTab]=useState('url');

  // Schedules Direct state
  const [sdUser,setSdUser]=useState('');
  const [sdPass,setSdPass]=useState('');
  const [sdToken,setSdToken]=useState('');
  const [sdLoggingIn,setSdLoggingIn]=useState(false);
  const [sdLineups,setSdLineups]=useState([]);
  const [sdSearchZip,setSdSearchZip]=useState('');
  const [sdSearchCountry,setSdSearchCountry]=useState('USA');
  const [sdHeadends,setSdHeadends]=useState([]);
  const [sdSearching,setSdSearching]=useState(false);
  const [sdLineupId,setSdLineupId]=useState('');
  const [sdDays,setSdDays]=useState(7);
  const [sdImporting,setSdImporting]=useState(false);
  const [sdSavedConfig,setSdSavedConfig]=useState(null);

  const load=()=>call('GET','/api/sf/epg').then(d=>{ setEpg(d); setDisabled(new Set(d.disabledChannels||[])); }).catch(()=>{});
  useEffect(()=>{
    load();
    call('GET','/api/sf/sd/config').then(c=>{ setSdSavedConfig(c); if(c.username) setSdUser(c.username); if(c.lineupId) setSdLineupId(c.lineupId); }).catch(()=>{});
  },[]);

  const toggleDisabled = async (ch, e) => {
    e.stopPropagation();
    const nowDisabled = !disabled.has(ch.id);
    const next = new Set(disabled);
    nowDisabled ? next.add(ch.id) : next.delete(ch.id);
    setDisabled(next);
    try { await call('POST', '/api/sf/epg/disabled', { channelId: ch.id, disabled: nowDisabled }); }
    catch(err) { notify(err.message, true); setDisabled(disabled); } // revert on error
  };

  const importEpg=async()=>{ if(!importUrl.trim())return; setImporting(true); try{ const r=await call('POST','/api/sf/epg/import',{url:importUrl});notify(`✅ Imported ${r.channels} channels, ${r.programs} programs`);await load(); }catch(e){notify(e.message,true);} setImporting(false); };

  const sdLogin=async()=>{ if(!sdUser||!sdPass){notify('Username and password required',true);return;} setSdLoggingIn(true); try{ const r=await call('POST','/api/sf/sd/token',{username:sdUser,password:sdPass}); setSdToken(r.token); const l=await call('GET',`/api/sf/sd/lineups?token=${r.token}`); setSdLineups(l.lineups||[]); notify('✅ Logged in to Schedules Direct'); }catch(e){notify(e.message,true);} setSdLoggingIn(false); };

  const sdSearch=async()=>{ if(!sdToken){notify('Log in first',true);return;} if(!sdSearchZip){notify('Enter a postal code',true);return;} setSdSearching(true); try{ const r=await call('GET',`/api/sf/sd/headends?token=${sdToken}&country=${sdSearchCountry}&postalcode=${sdSearchZip}`); setSdHeadends(r||[]); }catch(e){notify(e.message,true);} setSdSearching(false); };

  const sdAddLineup=async(id)=>{ try{ await call('PUT',`/api/sf/sd/lineups/${id}?token=${sdToken}`); const l=await call('GET',`/api/sf/sd/lineups?token=${sdToken}`); setSdLineups(l.lineups||[]); setSdLineupId(id); notify(`✅ Added lineup`); }catch(e){notify(e.message,true);} };

  const sdImport=async()=>{ if(!sdUser||!sdPass||!sdLineupId){notify('Log in and select a lineup first',true);return;} setSdImporting(true); try{ const r=await call('POST','/api/sf/sd/import',{username:sdUser,password:sdPass,lineupId:sdLineupId,daysAhead:sdDays,save:true}); notify(`✅ Imported ${r.channels} channels, ${r.programs} programs`); await load(); setSdSavedConfig({username:sdUser,lineupId:sdLineupId,autoUpdate:true,hasPassword:true}); }catch(e){notify(e.message,true);} setSdImporting(false); };

  const sdRefresh=async()=>{ setSdImporting(true); try{ const r=await call('POST','/api/sf/sd/refresh'); notify(`✅ Refreshed: ${r.programs} programs`); await load(); }catch(e){notify(e.message,true);} setSdImporting(false); };

  const programs = browse ? epg.programs.filter(p=>p.channel===browse.id).sort((a,b)=>a.start-b.start) : [];

  return (
    <div>
      <Toast {...toast}/>

      {/* Tab switcher */}
      <div style={{ display:'flex',gap:2,marginBottom:20,borderBottom:'1px solid var(--border)',paddingBottom:0 }}>
        {[{id:'url',label:'📥 XMLTV / URL'},{id:'sd',label:'📡 Schedules Direct'}].map(t=>(
          <button key={t.id} onClick={()=>setEpgTab(t.id)} style={{ padding:'10px 20px',border:'none',cursor:'pointer',background:'transparent',color:epgTab===t.id?'var(--accent)':'var(--text-muted)',borderBottom:epgTab===t.id?'2px solid var(--accent)':'2px solid transparent',fontWeight:600,fontSize:13,marginBottom:-1 }}>{t.label}</button>
        ))}
      </div>

      {/* XMLTV / URL tab */}
      {epgTab==='url' && (
        <div style={{ background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:20,marginBottom:20 }}>
          <div style={{ fontWeight:700,fontSize:14,marginBottom:14 }}>📥 Import EPG from URL</div>
          <div style={{ display:'flex',gap:10,marginBottom:12 }}>
            <input style={{ ...inp,flex:1 }} value={importUrl} onChange={e=>setImportUrl(e.target.value)} placeholder="XMLTV URL (http://…/guide.xml)" onKeyDown={e=>e.key==='Enter'&&importEpg()}/>
            <button onClick={importEpg} disabled={importing} style={{ padding:'9px 16px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:600,cursor:'pointer',flexShrink:0 }}>{importing?'Importing…':'Import'}</button>
          </div>
          {epg.importedAt&&<div style={{ fontSize:12,color:'var(--text-muted)' }}>Last imported: {new Date(epg.importedAt).toLocaleString()} · {epg.channels.length} channels · {epg.programs.length.toLocaleString()} programs</div>}
        </div>
      )}

      {/* Schedules Direct tab */}
      {epgTab==='sd' && (
        <div style={{ marginBottom:20 }}>
          {/* Saved config banner */}
          {sdSavedConfig?.username && (
            <div style={{ display:'flex',alignItems:'center',gap:12,padding:'12px 16px',background:'rgba(16,185,129,0.08)',border:'1px solid rgba(16,185,129,0.25)',borderRadius:'var(--radius-lg)',marginBottom:16 }}>
              <div style={{ width:8,height:8,borderRadius:'50%',background:'#10b981',boxShadow:'0 0 6px #10b981',flexShrink:0 }}/>
              <div style={{ flex:1,fontSize:13 }}>
                <span style={{ fontWeight:700,color:'#10b981' }}>Schedules Direct configured</span>
                <span style={{ color:'var(--text-muted)',marginLeft:10 }}>{sdSavedConfig.username} · {sdSavedConfig.lineupId}</span>
                {sdSavedConfig.autoUpdate && <span style={{ marginLeft:10,fontSize:11,color:'var(--accent)' }}>Auto-refresh daily ✓</span>}
              </div>
              <button onClick={sdRefresh} disabled={sdImporting} style={{ padding:'7px 14px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:600,cursor:'pointer',fontSize:12 }}>
                {sdImporting?'Refreshing…':'↻ Refresh Now'}
              </button>
            </div>
          )}

          {/* Login */}
          <div style={{ background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:20,marginBottom:16 }}>
            <div style={{ fontWeight:700,fontSize:14,marginBottom:4 }}>🔐 Schedules Direct Login</div>
            <div style={{ fontSize:12,color:'var(--text-muted)',marginBottom:14 }}>
              Free account at <button onClick={()=>window.electron?.openExternal('https://www.schedulesdirect.org')} style={{ background:'none',border:'none',color:'var(--accent)',cursor:'pointer',padding:0,fontSize:12 }}>schedulesdirect.org</button> — 7-day free trial, then ~$25/yr for full US/Canada EPG.
            </div>
            <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,marginBottom:12 }}>
              <div>
                <label style={{ display:'block',fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,textTransform:'uppercase',marginBottom:5 }}>Username</label>
                <input style={inp} value={sdUser} onChange={e=>setSdUser(e.target.value)} placeholder="your@email.com"/>
              </div>
              <div>
                <label style={{ display:'block',fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,textTransform:'uppercase',marginBottom:5 }}>Password</label>
                <input style={inp} type="password" value={sdPass} onChange={e=>setSdPass(e.target.value)} onKeyDown={e=>e.key==='Enter'&&sdLogin()}/>
              </div>
            </div>
            <button onClick={sdLogin} disabled={sdLoggingIn||!!sdToken} style={{ padding:'9px 20px',background:sdToken?'rgba(16,185,129,0.15)':' var(--accent)',color:sdToken?'#10b981':'white',border:sdToken?'1px solid rgba(16,185,129,0.3)':'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer',fontSize:13 }}>
              {sdLoggingIn?'Logging in…':sdToken?'✓ Logged In':'Log In'}
            </button>
          </div>

          {/* Lineup picker */}
          {sdToken && (
            <div style={{ background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:20,marginBottom:16 }}>
              <div style={{ fontWeight:700,fontSize:14,marginBottom:14 }}>📋 Select Lineup</div>

              {/* Subscribed lineups */}
              {sdLineups.length>0 && (
                <div style={{ marginBottom:16 }}>
                  <div style={{ fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,marginBottom:8,textTransform:'uppercase' }}>Your Subscribed Lineups</div>
                  {sdLineups.map(l=>(
                    <div key={l.lineup} onClick={()=>setSdLineupId(l.lineup)} style={{ display:'flex',alignItems:'center',gap:12,padding:'10px 14px',borderRadius:'var(--radius)',cursor:'pointer',marginBottom:4,background:sdLineupId===l.lineup?'rgba(99,102,241,0.12)':'var(--bg-tertiary)',border:`1px solid ${sdLineupId===l.lineup?'var(--accent)':'var(--border)'}`,transition:'all 0.15s' }}>
                      <div style={{ flex:1 }}><div style={{ fontWeight:600,fontSize:13 }}>{l.name}</div><div style={{ fontSize:11,color:'var(--text-muted)' }}>{l.lineup} · {l.location}</div></div>
                      {sdLineupId===l.lineup && <span style={{ color:'var(--accent)',fontWeight:700 }}>✓</span>}
                    </div>
                  ))}
                </div>
              )}

              {/* Search for new lineups */}
              <div style={{ fontSize:11,fontWeight:700,color:'var(--text-muted)',letterSpacing:1,marginBottom:8,textTransform:'uppercase' }}>Find Lineups by Postal Code</div>
              <div style={{ display:'flex',gap:10,marginBottom:8 }}>
                <select style={{ ...inp,width:90 }} value={sdSearchCountry} onChange={e=>setSdSearchCountry(e.target.value)}>
                  <option value="USA">🇺🇸 USA</option>
                  <option value="CAN">🇨🇦 CAN</option>
                  <option value="GBR">🇬🇧 GBR</option>
                  <option value="AUS">🇦🇺 AUS</option>
                </select>
                <input style={{ ...inp,flex:1 }} value={sdSearchZip} onChange={e=>setSdSearchZip(e.target.value)} placeholder="ZIP / Postal code" onKeyDown={e=>e.key==='Enter'&&sdSearch()}/>
                <button onClick={sdSearch} disabled={sdSearching} style={{ padding:'9px 16px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',fontWeight:600,cursor:'pointer',fontSize:13,flexShrink:0 }}>{sdSearching?'Searching…':'Search'}</button>
              </div>
              {sdHeadends.length>0 && (
                <div style={{ maxHeight:200,overflowY:'auto',display:'flex',flexDirection:'column',gap:4 }}>
                  {sdHeadends.flatMap(h=>(h.lineups||[]).map(l=>({ ...l, headend: h.headend, location: h.location, type: h.type }))).map(l=>(
                    <div key={l.lineup} style={{ display:'flex',alignItems:'center',gap:12,padding:'8px 12px',borderRadius:'var(--radius)',cursor:'pointer',background:'var(--bg-tertiary)',border:'1px solid var(--border)',transition:'all 0.15s' }}
                      onMouseEnter={e=>e.currentTarget.style.borderColor='var(--border-accent)'} onMouseLeave={e=>e.currentTarget.style.borderColor='var(--border)'}>
                      <div style={{ flex:1 }}><div style={{ fontWeight:600,fontSize:12 }}>{l.name}</div><div style={{ fontSize:10,color:'var(--text-muted)' }}>{l.lineup} · {l.type} · {l.location}</div></div>
                      <button onClick={()=>sdAddLineup(l.lineup)} style={{ padding:'5px 12px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',cursor:'pointer',fontSize:11,fontWeight:600,flexShrink:0 }}>Add</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Import button */}
          {sdToken && sdLineupId && (
            <div style={{ background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:20 }}>
              <div style={{ fontWeight:700,fontSize:14,marginBottom:6 }}>📥 Import EPG Data</div>
              <div style={{ fontSize:12,color:'var(--text-muted)',marginBottom:14 }}>Selected lineup: <strong style={{ color:'var(--accent)' }}>{sdLineupId}</strong></div>
              <div style={{ display:'flex',alignItems:'center',gap:12,marginBottom:14 }}>
                <label style={{ fontSize:13,color:'var(--text-secondary)' }}>Days ahead:</label>
                <input type="number" style={{ ...inp,width:80 }} value={sdDays} onChange={e=>setSdDays(+e.target.value)} min={1} max={14}/>
              </div>
              <button onClick={sdImport} disabled={sdImporting} style={{ width:'100%',padding:'12px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer',fontSize:14,display:'flex',alignItems:'center',justifyContent:'center',gap:8 }}>
                {sdImporting?'⏳ Importing…':'📡 Import from Schedules Direct'}
              </button>
              <div style={{ fontSize:11,color:'var(--text-muted)',marginTop:8,textAlign:'center' }}>Credentials and lineup will be saved for daily auto-refresh</div>
            </div>
          )}
        </div>
      )}
      {epg.channels.length>0&&(
        <div>
          {/* Header with search */}
          <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:14 }}>
            <div style={{ fontWeight:700,fontSize:13,color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:1 }}>
              EPG Channels ({epg.channels.length})
              {disabled.size > 0 && <span style={{ marginLeft:10,fontSize:11,color:'#ef4444',fontWeight:400,textTransform:'none',letterSpacing:0 }}>{disabled.size} disabled</span>}
            </div>
            <input value={epgSearch} onChange={e=>setEpgSearch(e.target.value)} placeholder="Search channels…"
              style={{ padding:'6px 12px',background:'var(--bg-secondary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-primary)',fontSize:12,outline:'none',width:200 }}/>
          </div>

          {/* Grouped view */}
          {(()=>{
            const grouped = {};
            epg.channels
              .filter(ch => !epgSearch || ch.name.toLowerCase().includes(epgSearch.toLowerCase()))
              .forEach(ch => { const g = ch.group||'Ungrouped'; if(!grouped[g]) grouped[g]=[]; grouped[g].push(ch); });
            return Object.keys(grouped).sort().map(group => {
              const chs = grouped[group];
              const allDisabled = chs.every(c => disabled.has(c.id));
              const someDisabled = chs.some(c => disabled.has(c.id));
              const isCollapsed = !epgSearch && !collapsedGroups?.has(group) === false;
              // groups start expanded; track collapsed ones
              const collapsed = collapsedGroups?.has(group);

              const toggleGroup = async (e) => {
                e.stopPropagation();
                const nowDisabling = !allDisabled;
                const ids = chs.map(c => c.id);
                // Optimistic update
                setDisabled(prev => {
                  const next = new Set(prev);
                  ids.forEach(id => nowDisabling ? next.add(id) : next.delete(id));
                  return next;
                });
                try {
                  await call('POST', '/api/sf/epg/disabled/bulk', { channelIds: ids, disabled: nowDisabling });
                } catch(err) {
                  notify(err.message, true);
                  // Revert on error
                  setDisabled(prev => {
                    const next = new Set(prev);
                    ids.forEach(id => nowDisabling ? next.delete(id) : next.add(id));
                    return next;
                  });
                }
              };

              return (
                <div key={group} style={{ marginBottom:8,border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',overflow:'hidden' }}>
                  {/* Group header */}
                  <div style={{ display:'flex',alignItems:'center',gap:12,padding:'10px 16px',background:'var(--bg-secondary)',cursor:'pointer',userSelect:'none' }}
                    onClick={()=>{ const s=new Set(collapsedGroups||[]); s.has(group)?s.delete(group):s.add(group); setCollapsedGroups(s); }}>
                    <span style={{ fontSize:12,color:'var(--text-muted)',transform:collapsed?'rotate(-90deg)':'rotate(0deg)',transition:'transform 0.2s',display:'inline-block' }}>▼</span>
                    {/* Group checkbox — tri-state */}
                    <label onClick={e=>e.stopPropagation()} style={{ display:'flex',alignItems:'center',cursor:'pointer',flexShrink:0 }}>
                      <input type="checkbox"
                        ref={el=>{ if(el){ el.indeterminate=someDisabled&&!allDisabled; } }}
                        checked={!allDisabled}
                        onChange={e=>toggleGroup(e)}
                        style={{ width:15,height:15,cursor:'pointer' }}/>
                    </label>
                    <span style={{ fontWeight:700,fontSize:13,flex:1 }}>{group}</span>
                    <span style={{ fontSize:11,color:'var(--text-muted)' }}>{chs.length} channels</span>
                    {allDisabled && <span style={{ fontSize:11,color:'#ef4444',fontWeight:600 }}>All disabled</span>}
                    {someDisabled && !allDisabled && <span style={{ fontSize:11,color:'#f59e0b',fontWeight:600 }}>{chs.filter(c=>disabled.has(c.id)).length} disabled</span>}
                  </div>
                  {/* Channel list inside group */}
                  {!collapsed && (
                    <div style={{ display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(200px,1fr))',gap:6,padding:10,background:'var(--bg-primary)' }}>
                      {chs.map(ch=>{
                        const isDisabled = disabled.has(ch.id);
                        return (
                          <div key={ch.id}
                            style={{ display:'flex',alignItems:'center',gap:8,padding:'8px 10px',
                              background:isDisabled?'rgba(239,68,68,0.06)':'var(--bg-card)',
                              border:`1px solid ${browse?.id===ch.id?'var(--accent)':isDisabled?'rgba(239,68,68,0.25)':'var(--border)'}`,
                              borderRadius:'var(--radius)',opacity:isDisabled?0.6:1,transition:'all 0.15s' }}>
                            <label onClick={e=>e.stopPropagation()} style={{ flexShrink:0,cursor:'pointer' }}>
                              <input type="checkbox" checked={!isDisabled} onChange={e=>toggleDisabled(ch,e)} style={{ width:13,height:13,cursor:'pointer' }}/>
                            </label>
                            <div onClick={()=>setBrowse(browse?.id===ch.id?null:ch)} style={{ display:'flex',alignItems:'center',gap:8,flex:1,minWidth:0,cursor:'pointer' }}>
                              {ch.logo?<img src={ch.logo} alt="" style={{ width:22,height:22,objectFit:'contain',borderRadius:3,flexShrink:0 }} onError={e=>e.target.style.display='none'}/>:<span style={{ fontSize:14,flexShrink:0 }}>📅</span>}
                              <div style={{ flex:1,minWidth:0 }}>
                                <div style={{ fontSize:12,fontWeight:600,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }}>{ch.name}</div>
                                <div style={{ fontSize:10,color:'var(--text-muted)' }}>{epg.programs.filter(p=>p.channel===ch.id).length} progs</div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            });
          })()}

          {browse&&(
            <div style={{ marginTop:16,background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',overflow:'hidden' }}>
              <div style={{ padding:'14px 18px',borderBottom:'1px solid var(--border)',fontWeight:700,fontSize:14,display:'flex',alignItems:'center',justifyContent:'space-between' }}>
                <span>📅 {browse.name}</span>
                <button onClick={()=>setBrowse(null)} style={{ background:'none',border:'none',color:'var(--text-muted)',cursor:'pointer',fontSize:18 }}>×</button>
              </div>
              <div style={{ maxHeight:400,overflowY:'auto' }}>
                {programs.length===0?<div style={{ padding:24,color:'var(--text-muted)',textAlign:'center' }}>No programs for this channel.</div>
                  :programs.map((p,i)=><div key={i} style={{ display:'flex',gap:14,padding:'10px 18px',borderBottom:'1px solid rgba(255,255,255,0.04)' }}><span style={{ fontSize:12,color:'var(--accent)',minWidth:50,flexShrink:0 }}>{fmtTs(p.start)}</span><span style={{ fontSize:13,flex:1 }}>{p.title}</span></div>)
                }
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Libraries ─────────────────────────────────────────────────────────────────
function Libraries({ call }) {
  const [libs,setLibs]=useState([]);
  const [modal,setModal]=useState(false);
  const [form,setForm]=useState({name:'',type:'local',path:'',url:'',token:'',sectionKey:'',parentId:''});
  const [scanning,setScanning]=useState({});
  const [toast,notify]=useToast();

  const load=()=>call('GET','/api/sf/libraries').then(setLibs).catch(()=>{});
  useEffect(()=>{load();},[]);
  const save=async()=>{ try{ await call('POST','/api/sf/libraries',form);notify('✅ Library added');setModal(false);load(); }catch(e){notify(e.message,true);} };
  const scan=async id=>{ setScanning(s=>({...s,[id]:true})); try{ await call('POST',`/api/sf/libraries/${id}/scan`);notify('✅ Scan started');load(); }catch(e){notify(e.message,true);} setScanning(s=>({...s,[id]:false})); };
  const del=async(id,name)=>{ if(!window.confirm(`Delete "${name}"?`))return; await call('DELETE',`/api/sf/libraries/${id}`);notify('Deleted');load(); };

  return (
    <div>
      <Toast {...toast}/>
      <div style={{ display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:20 }}>
        <div style={{ fontSize:13,color:'var(--text-muted)' }}>{libs.length} libraries</div>
        <button onClick={()=>{setForm({name:'',type:'local',path:'',url:'',token:'',sectionKey:'',parentId:''});setModal(true);}} style={{ padding:'7px 14px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:600,cursor:'pointer',display:'flex',alignItems:'center',gap:6,fontSize:12 }}><Plus size={13}/> Add Library</button>
      </div>
      {libs.length===0?<div className="empty-state"><div className="empty-state-icon">📚</div><h3>No libraries yet</h3><p>Add a local folder, Plex, or Jellyfin library to import media.</p></div>
        :<div style={{ display:'flex',flexDirection:'column',gap:8 }}>
          {libs.map(lib=>(
            <div key={lib.id} style={{ display:'flex',alignItems:'center',gap:14,padding:'16px 20px',background:'var(--bg-card)',border:`1px solid ${lib.readonly?'rgba(16,185,129,0.25)':'var(--border)'}`,borderRadius:'var(--radius-lg)' }}>
              <span style={{ fontSize:24,flexShrink:0 }}>{lib.id==='orion-musicvideos'?'🎵':lib.id==='orion-music'?'🎶':lib.type==='orion'?'🎬':lib.type==='plex'?'🟡':lib.type==='jellyfin'?'🪼':'📁'}</span>
              <div style={{ flex:1,minWidth:0 }}>
                <div style={{ fontWeight:700,fontSize:14,display:'flex',alignItems:'center',gap:8 }}>
                  {lib.name}
                  {lib.readonly && <span style={{ fontSize:10,fontWeight:700,padding:'2px 7px',background:'rgba(16,185,129,0.12)',border:'1px solid rgba(16,185,129,0.3)',borderRadius:10,color:'#10b981',letterSpacing:0.5 }}>ORION</span>}
                </div>
                <div style={{ fontSize:12,color:'var(--text-muted)',marginTop:2 }}>
                  {lib.readonly ? lib.note : (lib.path||lib.url||'—')} · <strong style={{ color:'var(--text-secondary)' }}>{(lib.itemCount||0).toLocaleString()}</strong> items
                </div>
              </div>
              <div style={{ display:'flex',gap:6 }}>
                {!lib.readonly && <>
                  <button onClick={()=>scan(lib.id)} disabled={scanning[lib.id]} style={{ padding:'7px 14px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontSize:12,display:'flex',alignItems:'center',gap:5 }}><RefreshCw size={12}/>{scanning[lib.id]?'Scanning…':'Scan'}</button>
                  <button onClick={()=>del(lib.id,lib.name)} style={{ padding:'6px 10px',background:'rgba(239,68,68,0.08)',border:'1px solid rgba(239,68,68,0.2)',borderRadius:'var(--radius)',color:'#ef4444',cursor:'pointer' }}><Trash2 size={13}/></button>
                </>}
                {lib.readonly && <span style={{ fontSize:12,color:'var(--text-muted)',padding:'6px 12px' }}>Auto-synced ✓</span>}
              </div>
            </div>
          ))}
        </div>
      }
      <Modal open={modal} onClose={()=>setModal(false)} title="Add Library">
        <div style={{ display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8,marginBottom:20 }}>
          {[{id:'local',icon:'📁',label:'Local Folder'},{id:'plex',icon:'🟡',label:'Plex'},{id:'jellyfin',icon:'🪼',label:'Jellyfin'}].map(t=>(
            <div key={t.id} onClick={()=>setForm(f=>({...f,type:t.id}))} style={{ padding:'12px 14px',borderRadius:'var(--radius)',border:`2px solid ${form.type===t.id?'var(--accent)':'var(--border)'}`,background:form.type===t.id?'rgba(99,102,241,0.08)':'var(--bg-tertiary)',cursor:'pointer',textAlign:'center' }}>
              <div style={{ fontSize:22,marginBottom:4 }}>{t.icon}</div><div style={{ fontSize:12,fontWeight:600 }}>{t.label}</div>
            </div>
          ))}
        </div>
        <Field label="Library Name"><input style={inp} value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="My Movies"/></Field>
        {form.type==='local'&&<Field label="Folder Path" hint="Absolute path on this machine"><input style={inp} value={form.path} onChange={e=>setForm(f=>({...f,path:e.target.value}))} placeholder="C:\Media\Movies or \\server\media"/></Field>}
        {form.type==='plex'&&<><Field label="Plex URL"><input style={inp} value={form.url} onChange={e=>setForm(f=>({...f,url:e.target.value}))} placeholder="http://192.168.x.x:32400"/></Field><Field label="Plex Token"><input style={inp} value={form.token} onChange={e=>setForm(f=>({...f,token:e.target.value}))}/></Field><Field label="Section Key"><input style={inp} value={form.sectionKey} onChange={e=>setForm(f=>({...f,sectionKey:e.target.value}))} placeholder="1"/></Field></>}
        {form.type==='jellyfin'&&<><Field label="Jellyfin URL"><input style={inp} value={form.url} onChange={e=>setForm(f=>({...f,url:e.target.value}))} placeholder="http://192.168.x.x:8096"/></Field><Field label="API Key"><input style={inp} value={form.token} onChange={e=>setForm(f=>({...f,token:e.target.value}))}/></Field></>}
        <div style={{ display:'flex',gap:10,marginTop:8 }}><button onClick={()=>setModal(false)} style={{ flex:1,padding:'10px',background:'var(--bg-tertiary)',border:'1px solid var(--border)',borderRadius:'var(--radius)',color:'var(--text-secondary)',cursor:'pointer',fontWeight:600 }}>Cancel</button><button onClick={save} style={{ flex:2,padding:'10px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer' }}>Add Library</button></div>
      </Modal>
    </div>
  );
}

// ── Watch ─────────────────────────────────────────────────────────────────────
function Watch({ call, initialChannelId }) {
  const { API } = useApp();
  const base = API.replace('/api','');
  const [channels,setChannels]=useState([]);
  const [activeId,setActiveId]=useState(initialChannelId||'');
  const [showSplash,setShowSplash]=useState(false);
  const [activeChannel,setActiveChannel]=useState(null);
  const [nowPlaying,setNowPlaying]=useState(null);
  const [upNext,setUpNext]=useState([]);
  const [status,setStatus]=useState('idle'); // idle | loading | playing | error
  const [errMsg,setErrMsg]=useState('');
  const [muted,setMuted]=useState(false);
  const videoRef=useRef(null);
  const hlsRef=useRef(null);
  const pollRef=useRef(null);

  const fmtDur = ms => { if(!ms) return ''; const s=Math.round(ms/1000); const h=Math.floor(s/3600),m=Math.floor((s%3600)/60); return h>0?`${h}h ${m}m`:`${m}m`; };
  const fmtTime = ms => { const d=new Date(ms); const h=d.getUTCHours(),m=d.getUTCMinutes(),ap=h<12?'AM':'PM',h12=h===0?12:h>12?h-12:h; return `${h12}:${String(m).padStart(2,'0')} ${ap}`; };

  // Load channel list — single bulk now-playing request instead of N individual ones
  const loadChannels = useCallback(async () => {
    try {
      const [chs, npAll] = await Promise.all([
        call('GET', '/api/sf/channels'),
        call('GET', '/api/sf/now-playing-all').catch(() => ({})),
      ]);
      const withNp = chs.filter(c => c.active).map(ch => {
        const np = npAll[ch.id];
        const hasContent = np && np.title && np.title !== 'Nothing scheduled';
        return { ...ch, nowPlaying: hasContent ? np : null };
      });
      setChannels(withNp.sort((a,b)=>(a.num||0)-(b.num||0)));
    } catch {}
  }, [call]);

  useEffect(() => { loadChannels(); }, [loadChannels]);
  useEffect(() => { if(initialChannelId) tuneToChannel(initialChannelId); }, [initialChannelId]);

  const updateNowPlaying = useCallback(async (chId) => {
    try {
      const [np, sched] = await Promise.all([
        call('GET',`/api/sf/channels/${chId}/now-playing`),
        call('GET',`/api/sf/schedule?from=${Date.now()}&to=${Date.now()+86400000}`),
      ]);
      const hasContent = np && np.title && np.title !== 'Nothing scheduled';
      setNowPlaying(hasContent ? np : null);
      const chSched = Array.isArray(sched) ? sched.find(r=>r.channel.id===chId) : null;
      if (chSched) setUpNext(chSched.programs.filter(p=>p.start>Date.now()).slice(0,5));
    } catch {}
  }, [call]);

  const tuneToChannel = useCallback(async (chId) => {
    if (hlsRef.current) {
      try { hlsRef.current.stopLoad(); hlsRef.current.detachMedia(); hlsRef.current.destroy(); } catch {}
      hlsRef.current=null;
    }
    clearInterval(pollRef.current);
    if (activeId && activeId !== chId) call('DELETE',`/api/sf/channels/${activeId}/watch`).catch(()=>{});
    setActiveId(chId);
    setStatus('loading');
    setErrMsg('');
    setNowPlaying(null);
    setUpNext([]);
    const chMeta = channels.find(c=>c.id===chId);
    setActiveChannel(chMeta||null);
    // Show splash for at least 1.5s even if stream starts fast
    setShowSplash(true);
    setTimeout(()=>setShowSplash(false), 1500);
    try {
      const video = videoRef.current;
      if (!video) return;

      // Fetch channel directly — don't rely on channels state (may not be loaded yet)
      const chData = await call('GET', `/api/sf/channels/${chId}`).catch(() => null);
      const isLiveChannel = !!chData?.liveStreamId;

      if (false) {
        // (live-proxy direct play removed — browser can't decode MPEG-TS natively)
      } else {
        // Playout channel — use HLS pipeline (needed for scheduled media files)
        const r = await call('POST',`/api/sf/channels/${chId}/watch`,{});
        if (r.error) { setStatus('error'); setErrMsg(r.error); return; }
        const hlsUrl = base + r.hlsUrl;


        if (Hls.isSupported()) {
          const hls = new Hls({
            lowLatencyMode: false,
            liveSyncDurationCount: 6,        // start playing after just 1 segment
            liveMaxLatencyDurationCount: 50, // only jump if >100s behind (prevents mid-show skips)
            maxBufferLength: 60,             // buffer up to 60s
            maxBufferSize: 120 * 1000 * 1000,// 120MB buffer
            maxMaxBufferLength: 120,
            backBufferLength: 60,            // keep 60s of back buffer
            enableWorker: true,
            manifestLoadingTimeOut: 15000,
            manifestLoadingMaxRetry: 5,
            fragLoadingTimeOut: 15000,
            fragLoadingMaxRetry: 5,
            levelLoadingTimeOut: 15000,
            levelLoadingMaxRetry: 5,
            startPosition: -1,               // start at live edge
            nudgeMaxRetry: 5,
            highBufferWatchdogPeriod: 3,
            maxStarvationDelay: 4,
          });
          hlsRef.current = hls;
          hls.loadSource(hlsUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            setStatus('playing');
            video.muted = muted;
            video.volume = 1;
            video.play().catch(() => { video.muted=true; video.play().catch(()=>{}); });
          });

          let retries = 0;
          hls.on(Hls.Events.ERROR, async (_,data) => {
            if (data.fatal) {
              retries++;
              if (retries > 3) { setStatus('error'); setErrMsg('Stream failed after 3 retries'); hls.destroy(); return; }
              setStatus('loading'); setErrMsg(`Retrying… (${retries}/3)`);
              try { await call('DELETE',`/api/sf/channels/${chId}/watch`); } catch {}
              setTimeout(() => tuneToChannel(chId), 4000);
            }
          });
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = hlsUrl;
          video.onloadedmetadata = () => { setStatus('playing'); video.play(); };
        } else {
          setStatus('error'); setErrMsg('HLS not supported in this browser');
          return;
        }
      }

      await updateNowPlaying(chId);
      pollRef.current = setInterval(() => updateNowPlaying(chId), 15000);
    } catch(e) {
      setStatus('error'); setErrMsg('Failed to start: ' + e.message);
    }
  }, [activeId, base, call, channels, muted, updateNowPlaying]);

  // Cleanup on unmount
  useEffect(() => () => {
    if (hlsRef.current) hlsRef.current.destroy();
    clearInterval(pollRef.current);
    if (activeId) call('DELETE',`/api/sf/channels/${activeId}/watch`).catch(()=>{});
  }, []);

  // activeChannel is now state — set in tuneToChannel

  // Suppress HLS.js worker race condition error (harmless but triggers React error overlay)
  useEffect(() => {
    const handler = (e) => {
      if (e.message && e.message.includes("Cannot read properties of null") && e.filename && e.filename.includes('hls')) {
        e.preventDefault(); e.stopPropagation(); return false;
      }
    };
    window.addEventListener('error', handler, true);
    return () => window.removeEventListener('error', handler, true);
  }, []);

  return (
    <div style={{ display:'grid', gridTemplateColumns:'260px 1fr', minHeight:600, background:'#0a0a0f', borderRadius:'var(--radius-lg)', border:'1px solid var(--border)', overflow:'hidden' }}>

      {/* ── Channel list ── */}
      <div style={{ borderRight:'1px solid rgba(255,255,255,0.06)', overflowY:'auto', background:'#0d0d14' }}>
        <div style={{ padding:'10px 16px', borderBottom:'1px solid rgba(255,255,255,0.06)', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <span style={{ fontSize:11, fontWeight:700, color:'var(--text-muted)', letterSpacing:1.5 }}>CHANNELS</span>
          <button onClick={() => setChannels(prev => [...prev].sort((a,b)=>(a.num||0)-(b.num||0)))}
            title="Sort by channel number"
            style={{ background:'none', border:'none', color:'var(--text-muted)', cursor:'pointer', fontSize:11, padding:'2px 6px', borderRadius:4 }}>
            # ↑
          </button>
        </div>
        {channels.length === 0 && <div style={{ padding:24, color:'var(--text-muted)', fontSize:13, textAlign:'center' }}>No channels yet</div>}
        {channels.map(ch => (
          <div key={ch.id}
            onMouseEnter={() => {
              if (!ch.liveStreamId && ch.id !== activeId)
                call('POST',`/api/sf/channels/${ch.id}/watch`,{}).catch(()=>{});
            }}
            onClick={() => tuneToChannel(ch.id)}
            style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', cursor:'pointer', borderBottom:'1px solid rgba(255,255,255,0.03)', background:activeId===ch.id?'rgba(99,102,241,0.15)':'transparent', borderLeft:activeId===ch.id?'3px solid var(--accent)':'3px solid transparent', transition:'all 0.15s' }}
            onMouseEnter={e=>{ if(activeId!==ch.id) e.currentTarget.style.background='rgba(255,255,255,0.04)'; }}
            onMouseLeave={e=>{ if(activeId!==ch.id) e.currentTarget.style.background='transparent'; }}>
            <span style={{ fontSize:11, fontWeight:700, color:'var(--text-muted)', minWidth:22, textAlign:'right' }}>{ch.num}</span>
            {ch.logo
              ? <img src={ch.logo} alt="" style={{ width:32, height:32, objectFit:'contain', borderRadius:4, flexShrink:0 }} onError={e=>e.target.style.display='none'}/>
              : <div style={{ width:32, height:32, background:'var(--bg-tertiary)', borderRadius:4, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, flexShrink:0 }}>📺</div>
            }
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:12, fontWeight:600, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', color: activeId===ch.id?'white':'var(--text-secondary)' }}>{ch.name}</div>
              <div style={{ fontSize:10, color:'var(--text-muted)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', marginTop:1 }}>
                {ch.nowPlaying ? ch.nowPlaying.title : 'Nothing scheduled'}
              </div>
            </div>
            {ch.nowPlaying?.isLive && <span style={{ fontSize:9, fontWeight:700, color:'#ef4444', padding:'2px 5px', background:'rgba(239,68,68,0.15)', borderRadius:4, flexShrink:0 }}>🔴 LIVE</span>}
          </div>
        ))}
      </div>

      {/* ── Right side: player + info ── */}
      <div style={{ display:'flex', flexDirection:'column', background:'#000' }}>

        {/* Video player */}
        <div style={{ position:'relative', background:'#000', flex:'none' }}>
          <video ref={videoRef} style={{ width:'100%', display:'block', maxHeight:'60vh', minHeight:280, background:'#000' }} controls/>

          {/* Overlay */}
          {(status !== 'playing' || showSplash) && (
            <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', flexDirection:'column', gap:12, background:'rgba(0,0,0,0.85)', cursor: status==='loading'?'wait':'default' }}>
              {status === 'idle' && <><Monitor size={48} color="rgba(255,255,255,0.2)"/><div style={{ fontSize:15, color:'rgba(255,255,255,0.4)' }}>Select a channel to watch</div></>}
              {(status === 'loading' || showSplash) && activeChannel?.staticOnTune && <TvStatic />}
              {(status === 'loading' || showSplash) && !activeChannel?.staticOnTune && (() => {
                const splash = activeChannel?.splashUrl || activeChannel?.logo;
                return (
                  <div style={{ position:'absolute',inset:0,background:'#000',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:16 }}>
                    {/* Background blur if logo exists */}
                    {splash && <img src={splash} alt="" style={{ position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'cover',opacity:0.15,filter:'blur(12px)' }} onError={e=>e.target.style.display='none'}/>}
                    <div style={{ position:'relative',display:'flex',flexDirection:'column',alignItems:'center',gap:14 }}>
                      {/* Logo or channel number badge */}
                      {splash
                        ? <img src={splash} alt="" style={{ width:140,height:90,objectFit:'contain',filter:'drop-shadow(0 4px 16px rgba(0,0,0,0.8))' }} onError={e=>e.target.style.display='none'}/>
                        : <div style={{ width:80,height:80,borderRadius:16,background:'rgba(99,102,241,0.25)',border:'2px solid rgba(99,102,241,0.5)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:24,fontWeight:800,color:'var(--accent)' }}>
                            {activeChannel?.num||'•'}
                          </div>
                      }
                      <div style={{ fontSize:20,fontWeight:700,color:'white',textShadow:'0 2px 12px rgba(0,0,0,0.9)',textAlign:'center' }}>{activeChannel?.name||''}</div>
                      <div style={{ display:'flex',alignItems:'center',gap:8,marginTop:4 }}>
                        <div style={{ width:20,height:20,border:'2px solid rgba(255,255,255,0.15)',borderTop:'2px solid white',borderRadius:'50%',animation:'spin 0.9s linear infinite' }}/>
                        <span style={{ fontSize:11,color:'rgba(255,255,255,0.5)',letterSpacing:2 }}>CONNECTING</span>
                      </div>
                    </div>
                  </div>
                );
              })()}
              {status === 'error' && <><div style={{ fontSize:32 }}>⚠️</div><div style={{ fontSize:14, color:'#ef4444', textAlign:'center', maxWidth:300 }}>{errMsg}</div><button onClick={()=>tuneToChannel(activeId)} style={{ padding:'8px 20px', background:'var(--accent)', color:'white', border:'none', borderRadius:'var(--radius)', cursor:'pointer', fontWeight:600, marginTop:8 }}>Retry</button></>}
              <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
            </div>
          )}
        </div>

        {/* Now Playing bar */}
        <div style={{ padding:'14px 20px', background:'rgba(0,0,0,0.6)', borderTop:'1px solid rgba(255,255,255,0.06)', display:'flex', alignItems:'center', gap:16, minHeight:64 }}>
          {activeChannel && <span style={{ fontSize:11, fontWeight:700, color:'var(--accent)', background:'rgba(99,102,241,0.15)', padding:'3px 8px', borderRadius:4, flexShrink:0 }}>CH {activeChannel.num}</span>}
          <div style={{ flex:1, minWidth:0 }}>
            {nowPlaying ? (
              <>
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  {nowPlaying.isLive && <span style={{ fontSize:9, fontWeight:700, color:'#ef4444', background:'rgba(239,68,68,0.2)', padding:'2px 6px', borderRadius:3 }}>🔴 LIVE</span>}
                  <div style={{ fontSize:15, fontWeight:700, color:'white', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{nowPlaying.title||'Unknown'}</div>
                </div>
                <div style={{ fontSize:11, color:'rgba(255,255,255,0.5)', marginTop:2 }}>
                  {!nowPlaying.isLive && nowPlaying.season ? `S${String(nowPlaying.season).padStart(2,'0')}E${String(nowPlaying.episode||0).padStart(2,'0')} · ` : ''}
                  {!nowPlaying.isLive && fmtDur(nowPlaying.duration)}
                  {activeChannel && <span style={{ marginLeft:8 }}>{activeChannel.name}</span>}
                </div>
              </>
            ) : activeId ? (
              <div style={{ fontSize:13, color:'rgba(255,255,255,0.3)' }}>{status==='loading'?'Loading…':'Nothing scheduled'}</div>
            ) : (
              <div style={{ fontSize:13, color:'rgba(255,255,255,0.3)' }}>Select a channel to start watching</div>
            )}
          </div>
          {nowPlaying?.thumb && <img src={nowPlaying.thumb} alt="" style={{ width:64, height:40, objectFit:'cover', borderRadius:4, flexShrink:0 }} onError={e=>e.target.style.display='none'}/>}
        </div>

        {/* Now Playing detail + Up Next */}
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', flex:1, overflow:'hidden', borderTop:'1px solid rgba(255,255,255,0.06)' }}>
          {/* Detail */}
          <div style={{ padding:'16px 20px', borderRight:'1px solid rgba(255,255,255,0.06)', overflowY:'auto' }}>
            <div style={{ fontSize:10, fontWeight:700, color:'rgba(255,255,255,0.3)', letterSpacing:1.5, marginBottom:10 }}>NOW PLAYING</div>
            {nowPlaying ? (
              <>
                {nowPlaying.thumb && <img src={nowPlaying.thumb} alt="" style={{ width:'100%', maxWidth:200, borderRadius:6, marginBottom:12, display:'block' }} onError={e=>e.target.style.display='none'}/>}
                <div style={{ fontSize:16, fontWeight:700, color:'white', marginBottom:4 }}>{nowPlaying.title}</div>
                <div style={{ fontSize:12, color:'rgba(255,255,255,0.4)', marginBottom:10 }}>
                  {nowPlaying.season ? `Season ${nowPlaying.season}, Episode ${nowPlaying.episode}` : ''}
                  {nowPlaying.year ? ` · ${nowPlaying.year}` : ''}
                </div>
                {nowPlaying.summary && <div style={{ fontSize:12, color:'rgba(255,255,255,0.5)', lineHeight:1.6 }}>{nowPlaying.summary}</div>}
              </>
            ) : (
              <div style={{ color:'rgba(255,255,255,0.2)', fontSize:13 }}>No information available</div>
            )}
          </div>

          {/* Up Next */}
          <div style={{ overflowY:'auto' }}>
            <div style={{ padding:'16px 20px 10px', fontSize:10, fontWeight:700, color:'rgba(255,255,255,0.3)', letterSpacing:1.5 }}>UP NEXT</div>
            {upNext.length === 0 ? (
              <div style={{ padding:'0 20px', color:'rgba(255,255,255,0.2)', fontSize:13 }}>No upcoming schedule</div>
            ) : upNext.map((p,i) => (
              <div key={i} style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 20px', borderBottom:'1px solid rgba(255,255,255,0.04)' }}>
                <span style={{ fontSize:11, color:'var(--accent)', fontWeight:700, minWidth:55, flexShrink:0 }}>{fmtTime(p.start)}</span>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:12, fontWeight:600, color:'rgba(255,255,255,0.75)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{p.title}</div>
                  {p.end&&p.start&&<div style={{ fontSize:10, color:'rgba(255,255,255,0.3)', marginTop:1 }}>{fmtDur(p.end-p.start)}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Settings ──────────────────────────────────────────────────────────────────
function SFSettings({ call }) {
  const [config,setConfig]=useState(null);
  const [saving,setSaving]=useState(false);
  const [toast,notify]=useToast();
  useEffect(()=>{ call('GET','/api/sf/config').then(setConfig).catch(()=>{}); },[]);
  const save=async()=>{ setSaving(true); try{ await call('PUT','/api/sf/config',config);notify('✅ Settings saved'); }catch(e){notify(e.message,true);} setSaving(false); };
  const update=(k,v)=>setConfig(c=>({...c,[k]:v}));
  const [testingAi, setTestingAi] = useState(false);
  const testAi = async () => {
    setTestingAi(true);
    try {
      const r = await call('POST', '/api/sf/ai/test');
      notify('✅ ' + (r.message || 'AI is working'));
    } catch(e) { notify(e.message, true); }
    setTestingAi(false);
  };
  if(!config) return <div style={{ color:'var(--text-muted)',padding:40,textAlign:'center' }}>Loading…</div>;
  return (
    <div>
      <Toast {...toast}/>
      <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:20 }}>
        <div style={{ background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:20 }}>
          <div style={{ fontWeight:700,fontSize:14,marginBottom:16 }}>⚙️ General</div>
          <Field label="Base URL" hint="Your machine's IP — used in M3U output"><input style={inp} value={config.baseUrl||''} onChange={e=>update('baseUrl',e.target.value)} placeholder="http://192.168.x.x:3001"/></Field>
          <Field label="EPG Days Ahead"><input style={inp} type="number" value={config.epgDaysAhead||7} onChange={e=>update('epgDaysAhead',+e.target.value)} min={1} max={14}/></Field>
          <Field label="Xtream Username"><input style={inp} value={config.xcUser||''} onChange={e=>update('xcUser',e.target.value)}/></Field>
          <Field label="Xtream Password"><input style={inp} value={config.xcPass||''} onChange={e=>update('xcPass',e.target.value)}/></Field>
        </div>
<div style={{ background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:20 }}>
          <div style={{ fontWeight:700,fontSize:14,marginBottom:16 }}>📡 Streaming Output</div>
          <Field label={<span style={{display:'flex',alignItems:'center',gap:6}}>Output Protocol <span title={'HLS: Universal, 2-4s start, works everywhere including WiFi and internet.&#10;SRT: Low latency 1-2s, works over WiFi and internet, supported by TiviMate/VLC.&#10;RTSP: Low latency 1-2s, works over WiFi, wide player support.&#10;RTMP: 2-3s latency, universal compatibility, works everywhere.&#10;UDP Multicast: Near-instant &lt;1s, requires wired ethernet, local network only.'} style={{cursor:'help',color:'var(--accent)',fontSize:14}}>ⓘ</span></span>} hint="Choose the streaming protocol for all channels">
            <select style={inp} value={config.outputProtocol||'hls'} onChange={e=>update('outputProtocol',e.target.value)}>
              <option value="hls">HLS — Universal, works everywhere, 2-4s start</option>
              <option value="srt">SRT — Low latency 1-2s, WiFi+internet, TiviMate/VLC</option>
              <option value="rtsp">RTSP — Low latency 1-2s, WiFi, wide player support</option>
              <option value="rtmp">RTMP — 2-3s latency, universal, works everywhere</option>
              <option value="udp">UDP Multicast — Instant &lt;1s, wired ethernet only, local network</option>
            </select>
          </Field>
          {config.outputProtocol==='srt' && <Field label="SRT Port" hint="Base port for SRT streams (each channel gets port + channel number)"><input style={inp} type="number" value={config.srtPort||9000} onChange={e=>update('srtPort',+e.target.value)}/></Field>}
          {config.outputProtocol==='rtsp' && <Field label="RTSP Port"><input style={inp} type="number" value={config.rtspPort||8554} onChange={e=>update('rtspPort',+e.target.value)}/></Field>}
          {config.outputProtocol==='rtmp' && <Field label="RTMP Port"><input style={inp} type="number" value={config.rtmpPort||1935} onChange={e=>update('rtmpPort',+e.target.value)}/></Field>}
          {config.outputProtocol==='udp' && <Field label="Multicast Base Address" hint="e.g. 239.0.0.1 — each channel gets .1, .2, .3 etc"><input style={inp} value={config.udpBase||'239.0.0'} onChange={e=>update('udpBase',e.target.value)}/></Field>}
          {config.outputProtocol==='udp' && <Field label="Multicast Port"><input style={inp} type="number" value={config.udpPort||1234} onChange={e=>update('udpPort',+e.target.value)}/></Field>}
          {(!config.outputProtocol||config.outputProtocol==='hls') && <>
          <Field label="Segment Length (seconds)"><input style={inp} type="number" value={config.hlsSegmentSeconds||4} onChange={e=>update('hlsSegmentSeconds',+e.target.value)} min={1} max={30}/></Field>
          <Field label="Playlist Size (segments)"><input style={inp} type="number" value={config.hlsListSize||6} onChange={e=>update('hlsListSize',+e.target.value)} min={2} max={20}/></Field>
          <Field label="Idle Timeout (seconds)"><input style={inp} type="number" value={config.hlsIdleTimeoutSecs||60} onChange={e=>update('hlsIdleTimeoutSecs',+e.target.value)} min={10}/></Field>
          <Field label="Pre-Segment Storage Path" hint="Where to store pre-segmented HLS files. Point this to your NAS mount (e.g. /mnt/media/presegs). Leave blank to use default container storage.">
            <input style={inp} value={config.presegDir||''} onChange={e=>update('presegDir',e.target.value)} placeholder="/mnt/media/presegs (leave blank for default)"/>
          </Field>
          <Field label="Pre-buffer Mode" hint="Controls which channels are pre-buffered on server startup for instant playback">
            <select style={inp} value={config.prebufferMode||'library'} onChange={e=>update('prebufferMode',e.target.value)}>
              <option value="library">Library Only (TV shows, movies — recommended)</option>
              <option value="all">All Channels (library + live streams)</option>
              <option value="live">Live Streams Only</option>
              <option value="none">None (start on demand)</option>
            </select>
          </Field>
          </>}
        </div>
      </div>
      <div style={{ display:'flex',justifyContent:'flex-end',marginTop:20 }}>
        <button onClick={save} disabled={saving} style={{ padding:'10px 28px',background:'var(--accent)',color:'white',border:'none',borderRadius:'var(--radius)',fontWeight:700,cursor:'pointer',fontSize:14 }}>{saving?'Saving…':'Save Settings'}</button>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
// === [polish] Reusable bits for Convert + Pre-Segment pages ===
function _formatEta(seconds) {
  if (seconds == null || !isFinite(seconds) || seconds < 0) return '--';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `~${d}d ${h}h`;
  if (h > 0) return `~${h}h ${m}m`;
  if (m > 0) return `~${m}m`;
  return '<1m';
}


function _bar(value, max, accent) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const color = pct > 80 ? '#ef4444' : pct > 50 ? '#f59e0b' : (accent || '#10b981');
  return (
    <div style={{ flex: 1, height: 5, background: 'rgba(255,255,255,0.06)', borderRadius: 3, overflow: 'hidden' }}>
      <div style={{ width: `${pct}%`, height: '100%', background: color, transition: 'width 0.4s' }} />
    </div>
  );
}


function _useDoneRate(donePoll) {
  const [history, setHistory] = React.useState([]);
  React.useEffect(() => {
    if (donePoll == null) return;
    const now = Date.now();
    setHistory(h => {
      const next = [...h, { t: now, done: donePoll }];
      return next.filter(x => now - x.t < 600000); // keep last 10 min
    });
  }, [donePoll]);
  const rate = React.useMemo(() => {
    if (history.length < 2) return null;
    const oldest = history[0];
    const newest = history[history.length - 1];
    const dt = (newest.t - oldest.t) / 1000;
    const dd = newest.done - oldest.done;
    if (dt < 20) return null;
    return dd / dt; // per second
  }, [history]);
  return rate;
}


const TABS = [
  { id:'builder',   icon:<Tv2 size={14}/>,         label:'Channel Builder' },
  { id:'dashboard', icon:<Signal size={14}/>,    label:'Status'          },
  { id:'streams',   icon:<Radio size={14}/>,       label:'Live Streams'    },
  { id:'epg',       icon:<Calendar size={14}/>,    label:'EPG'             },
  { id:'libraries', icon:<Library size={14}/>,     label:'Libraries'       },
  { id:'watch',     icon:<Monitor size={14}/>,      label:'Watch'           },
  { id:'settings',  icon:<Settings size={14}/>,    label:'Settings'        },
];

export default function StreamForgePage() {
  const call = useSFApi();
  const [tab,setTab]=useState('builder');
  const [watchId,setWatchId]=useState(null);
  const [start,setStart]=useState(null);        // what the Channel Builder opens with

  const goWatch=id=>{ setWatchId(id); setTab('watch'); };
  const go=(id,first=null)=>{ setStart(first); setTab(id); };

  return (
    <div className="page">
      <div className="page-header" style={{ paddingTop:0,paddingBottom:0,marginTop:-24,display:'flex',flexWrap:'wrap',alignItems:'center' }}>
        <div title="IPTV Playout Manager — powered by Orion's transcoding engine" style={{ display:'flex',alignItems:'center',gap:12,padding:'4px 10px 4px 0' }}>
          <img
            src="https://raw.githubusercontent.com/rpoltera/streamforge/main/public/logo.png"
            alt="StreamForge"
            style={{ height:40,maxWidth:300,objectFit:'contain',mixBlendMode:'screen',flexShrink:0 }}
            onError={e=>{e.target.style.display='none';}}
          />
          <span style={{ fontSize:11,fontWeight:600,padding:'3px 8px',background:'rgba(16,185,129,0.12)',border:'1px solid rgba(16,185,129,0.3)',borderRadius:20,color:'#10b981',letterSpacing:0.5 }}>BUILT IN</span>
        </div>
        <div style={{ display:'flex',gap:2,flex:'1 1 320px',minWidth:0,borderBottom:'1px solid var(--border)',overflowX:'auto' }}>
          {TABS.map(t=>(
            <button key={t.id} onClick={()=>go(t.id)} style={{ display:'flex',alignItems:'center',gap:6,padding:'10px 16px',border:'none',cursor:'pointer',background:'transparent',whiteSpace:'nowrap',color:tab===t.id?'var(--text-primary)':'#b9bfcc',borderBottom:tab===t.id?'3px solid var(--accent)':'3px solid transparent',fontSize:15,fontWeight:600,transition:'all 0.15s',marginBottom:-1 }}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </div>
      <div style={{ marginTop:16 }}>
        {tab==='dashboard' && <Dashboard  call={call} onTabChange={go}/>}
        {tab==='builder'   && <ChannelBuilder call={call} start={start} onWatch={goWatch}/>}
        {tab==='streams'   && <LiveStreams call={call}/>}
        {tab==='epg'       && <EPGManager  call={call}/>}
        {tab==='libraries' && <Libraries   call={call}/>}
        {tab==='watch'     && <Watch       call={call} initialChannelId={watchId}/>}
        {tab==='settings'  && <SFSettings  call={call}/>}
      </div>
    </div>
  );
}
