import LeaveKid from './LeaveKid';
import SearchBar from './SearchBar';
import { canKeep } from '../hooks/useDownloads';
import './WatchTimes.css';
import React, { useMemo, useState, useEffect } from 'react';
import { useApp } from '../contexts/AppContext';
import { groupEpisodesToShows } from '../utils/helpers';
import { useAssistant } from '../hooks/useAssistant';
import useUpdates from '../hooks/useUpdates';
import useWaiting from '../hooks/useWaiting';
import { here } from '../utils/site';
import {
  Home, Film, Tv, Music, Video, Radio, Tv2, Settings,
  Search, Zap, HardDrive, Plus, Users, FolderOpen, Tag,
  LayoutDashboard, MoonStar, Cpu, RefreshCw, Layers, Mic, Server, ArrowUpCircle, PlusCircle, ShieldCheck, Download } from 'lucide-react';

/** Tabs with a line of their own in the menu; any other tab, such as users:passwords, lights up its page. */
const OWN_LINE = ['users:times'];
const isHere = (id, section = '') => section === id || (section.startsWith(`${id}:`) && !OWN_LINE.includes(section));

export default function Sidebar({ menuOpen, setMenuOpen }) {
  const { activeSection, setActiveSection, library, customLibraries, iptvChannels, search, searchQuery, hardwareInfo, currentUser, isAdmin, setCurrentUser, scanStatus, API } = useApp();
  const assistant = useAssistant(API);
  const waiting = useWaiting(isAdmin, activeSection);
  const hasUpdate = Boolean(useUpdates(isAdmin).news?.isNew);

  // [services_toggle] read /api/services to know which features are enabled
  const [orionServices, setOrionServices] = useState({});
  const [mediaOpen, setMediaOpen] = useState(true);
  const [encoderOpen, setEncoderOpen] = useState(true);
  useEffect(() => {
    const load = () => fetch('/api/services').then(r => r.json()).then(arr => {
      const m = {};
      for (const s of (arr || [])) m[s.name] = s;
      setOrionServices(m);
    }).catch(() => {});
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);
  const streamforgeEnabled = orionServices.streamforge ? orionServices.streamforge.configEnabled !== false : true;
  // If user is currently viewing streamforge but it's been disabled, redirect away
  useEffect(() => {
    if (!streamforgeEnabled && activeSection === 'streamforge') {
      setActiveSection('home');
    }
  }, [streamforgeEnabled, activeSection, setActiveSection]);

  const hasMovies      = (library.movies?.length      || 0) > 0;
  const hasTVShows     = (library.tvShows?.length     || 0) > 0;
  const hasMusic       = (library.music?.length       || 0) > 0;
  const hasMusicVideos = (library.musicVideos?.length || 0) > 0;
  const hasAnyLibrary  = hasMovies || hasTVShows || hasMusic || hasMusicVideos || customLibraries.length > 0;

  // Show series count not episode count
  const tvSeriesCount = useMemo(() =>
    groupEpisodesToShows(library.tvShows || []).length,
  [library.tvShows]);

  const navItem = (id, Icon, label, badge) => (
    <div key={id}
      className={`sidebar-item ${isHere(id, activeSection) ? 'active' : ''}`}
      title={label}
      onClick={() => { setActiveSection(id); search(""); if (activeSection === id) setMenuOpen(false); }}>
      <Icon size={16} />
      <span>{label}</span>
      {badge != null && badge > 0 && (
        <span className="badge">{badge.toLocaleString()}</span>
      )}
    </div>
  );

  return (
    <nav className={`sidebar${menuOpen ? ' is-open' : ''}`} onMouseLeave={() => setMenuOpen(false)}>
      <button type="button" className="sidebar-toggle" aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)}>
        {menuOpen ? '✕ Close' : '☰ Menu'}
      </button>
      {/* Logo */}
      <div className="sidebar-logo" style={{ padding: '12px 14px' }}>
        <img src={process.env.PUBLIC_URL + '/logo.png'} alt="Orion" style={{ width: 170, maxWidth: '100%', display: 'block', mixBlendMode: 'screen' }} />
      </div>

      {/* Search */}
      <div className="search-container">
        <Search size={14} className="search-icon" />
        <SearchBar className="search-input" type="text" onFocus={() => setMenuOpen(true)} />
        {searchQuery && (
          <div onClick={() => search('')}
            style={{ position:'absolute', right:8, top:'50%', transform:'translateY(-50%)',
              cursor:'pointer', color:'var(--text-muted)', fontSize:14, lineHeight:1,
              padding:'2px 4px' }}>×</div>
        )}
      </div>

      <div className="sidebar-nav">

        {/* ── ADMIN: first, because an admin comes here to run things ───── */}
        {isAdmin && (
          <>
            <div className="sidebar-section">ADMIN</div>
            {navItem('dashboard', LayoutDashboard, 'Admin page', waiting)}
            {navItem('users', Users, 'Users', null)}
            {navItem('users:times', MoonStar, 'Bedtimes & limits', null)}
          </>
        )}

        {/* ── BROWSE ─────────────────────────────────────────────────────── */}
        <div className="sidebar-section" style={{ marginTop: isAdmin ? 8 : 0 }}>BROWSE</div>
        {hasUpdate && navItem('updates', ArrowUpCircle, 'Update available', null)}
        {navItem('home', Home, 'Home', null)}
        {!currentUser?.kid && !currentUser?.maxRating && navItem('requests', PlusCircle, 'Requests', null)}
        {canKeep && navItem('downloads', Download, 'Downloads', null)}
        {assistant.ready && !here().isServer && navItem('assistant', Mic, assistant.name, null)}

        {/* ── MEDIA ──────────────────────────────────────────────────────── */}
        <div className="sidebar-section" style={{ marginTop: 8 }}>
          <div
            onClick={() => setMediaOpen(o => !o)}
            style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, userSelect: 'none' }}
          >
            <span>MEDIA</span>
            <span style={{ fontSize: 10, opacity: 0.6 }}>{mediaOpen ? '▾' : '▸'}</span>
          </div>
        </div>
        {mediaOpen && (
          <>
            {hasMovies      && navItem('movies',      Film,  'Movies',       library.movies?.length)}
            {hasTVShows     && navItem('tvshows',      Tv,    'TV Shows',     tvSeriesCount)}
            {hasMusic       && navItem('music',        Music, 'Music',        library.music?.length)}
            {hasMusicVideos && navItem('musicvideos',  Video, 'Music Videos', library.musicVideos?.length)}
            {customLibraries.map(({ id, name, items }) => navItem(`custom:${id}`, FolderOpen, name, items?.length))}
            {!hasAnyLibrary && !isAdmin && (
              <div style={{ padding: '6px 14px', fontSize: 12, color: 'var(--text-muted)' }}>Nothing is shared with you yet. Ask the owner of this Orion.</div>
            )}
            {!hasAnyLibrary && isAdmin && (
              <div className="sidebar-item" onClick={() => { setActiveSection('media-library'); search(''); }}
                style={{ color: 'var(--text-muted)', border: '1px dashed var(--border)', marginTop: 4 }}>
                <Plus size={16} />
                <span style={{ fontSize: 13 }}>Add Library</span>
              </div>
            )}
            {isAdmin && (
              <>
                <div style={{ height: 1, background: 'var(--border)', margin: '6px 14px', opacity: 0.5 }} />
                {navItem('media-library',  FolderOpen, 'Library',           null)}
                {navItem('media-metadata', Tag,        'Metadata',          null)}
              </>
            )}
          </>
        )}

        {/* ── MEDIA MANAGEMENT ───────────────────────────────────────────── */}
        {isAdmin && <div className="sidebar-section" style={{ marginTop: 8 }}>MEDIA MANAGEMENT</div>}
        {isAdmin && navItem('livetv', Radio, 'IPTV Streams', iptvChannels?.length || null)}
        {navItem('guide', Tv, 'Live TV', null)}
{isAdmin && streamforgeEnabled && navItem('streamforge', Tv2, 'Channels', null)}
        {/* ── ENCODER ────────────────────────────────────────────────────── */}
        {isAdmin && <div className="sidebar-section" style={{ marginTop: 8 }}>
          <div onClick={() => setEncoderOpen(o => !o)}
            style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, userSelect: 'none' }}>
            <span>ENCODER</span>
            <span style={{ fontSize: 10, opacity: 0.6 }}>{encoderOpen ? '▾' : '▸'}</span>
          </div>
        </div>}
        {isAdmin && encoderOpen && (
          <>
            {navItem('encoder-video',   Film,      'Encoder',           null)}
            {navItem('encoder-convert', RefreshCw, '10-bit Converter',  null)}
            {navItem('encoder-preseg',  Layers,    'Pre-segmenter',     null)}
          </>
        )}

        {/* ── SYSTEM ─────────────────────────────────────────────────────── */}
        <div className="sidebar-section" style={{ marginTop: 8 }}>SYSTEM</div>
        {navItem('settings', Settings, 'Settings', null)}
        {/* Orion's phone apps put this in the page. */}
        {window.OrionApp && (
          <div className="sidebar-item" onClick={() => window.OrionApp.changeServer()}><Server size={16} /><span>Change server</span></div>
        )}

      </div>

      {/* Current user */}
      <div className="sidebar-user" style={{ padding:'8px 14px', borderTop:'1px solid var(--border)', marginTop:'auto' }}>
        <div style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 0' }}>
          <div style={{ width:32, height:32, borderRadius:'50%', background:'linear-gradient(135deg,#1a1a3e,#2d1b69)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:16, flexShrink:0 }}>
            {currentUser?.avatar || '👤'}
          </div>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontSize:13, fontWeight:600, color:'var(--text-primary)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{currentUser?.name}</div>
            <div style={{ fontSize:10, color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:1 }}>{currentUser?.role}</div>
          </div>
          <button type="button" title="Sign-in safety" aria-label="Sign-in safety" onClick={() => setActiveSection('safety')} style={{ display:'flex', background:'none', border:'none', color:'var(--text-muted)', cursor:'pointer', padding:4 }}><ShieldCheck size={16} /></button>
          <LeaveKid onLeave={() => setCurrentUser(null)} style={{ background:'none', border:'none', color:'var(--text-muted)', cursor:'pointer', fontSize:11, padding:'4px 6px', borderRadius:'var(--radius)', flexShrink:0 }} />
        </div>
      </div>

      {/* Hardware badge */}
      <div className="sidebar-bottom">
        {hardwareInfo && (
          <div style={{ padding: '8px 14px', borderRadius: 'var(--radius)', background: 'var(--bg-tertiary)', border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <HardDrive size={12} color="var(--text-muted)" />
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, letterSpacing: '0.5px' }}>TRANSCODING</span>
            </div>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px',
              borderRadius: 12, fontSize: 11, fontWeight: 700,
              background: hardwareInfo.isHardware ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.15)',
              color: hardwareInfo.isHardware ? '#34d399' : '#fbbf24',
              border: `1px solid ${hardwareInfo.isHardware ? 'rgba(16,185,129,0.3)' : 'rgba(245,158,11,0.3)'}`
            }}>
              {hardwareInfo.isHardware ? '⚡' : '🖥'} {hardwareInfo.type}
            </div>
          </div>
        )}
      </div>

      {/* Scan Status Bar */}
      {scanStatus && (
        <div className="sidebar-scan" style={{ padding:'10px 12px', borderTop:'1px solid var(--border)',
          background:'rgba(99,102,241,0.12)' }}>
          <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:4 }}>
            <div style={{ width:12, height:12, border:'2px solid var(--accent)',
              borderTopColor:'transparent', borderRadius:'50%', flexShrink:0,
              animation:'spin 0.8s linear infinite' }} />
            <span style={{ fontSize:11, fontWeight:600, color:'var(--accent)', textTransform:'uppercase', letterSpacing:0.5 }}>
              Scanning Library
            </span>
          </div>
          <div style={{ fontSize:11, color:'rgba(255,255,255,0.6)', lineHeight:1.4 }}>
            {scanStatus.message}
          </div>
          {scanStatus.count > 0 && (
            <div style={{ fontSize:10, color:'rgba(255,255,255,0.4)', marginTop:2 }}>
              {scanStatus.count.toLocaleString()} files found
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
