import React, { Suspense, useState, useEffect } from 'react';
import { AppProvider, useApp } from './contexts/AppContext';
import Sidebar from './components/Sidebar';
import PhoneBar, { useSideMenu } from './components/PhoneBar';
import AppUpdate from './components/AppUpdate';
import NewVersion from './components/NewVersion';
import TitleBar from './components/TitleBar';
import ToastStack from './components/ToastStack';
import WatchTimeGuard from './components/WatchTimeGuard';
import WatchTogether from './components/WatchTogether';
import InvitationPage from './components/InvitationPage';
import { invited, forgetInvitation } from './utils/invitation';
import useBack from './hooks/useBack';
import useFreshVersion from './hooks/useFreshVersion';
import SearchResults from './components/SearchResults';
import MediaDetailModal from './components/MediaDetailModal';
import MovieDetailPage from './pages/MovieDetailPage';
import EpisodeDetails from './components/EpisodeDetails';
import { TitleMenuProvider } from './components/TitleMenu';
import HomePage from './pages/HomePage';
import MoviesPage from './pages/MoviesPage';
import TVShowsPage from './pages/TVShowsPage';

import sendJson from './utils/sendJson';
import lazyPage, { preloadPages } from './utils/lazyPage';
import SearchBar from './components/SearchBar';
import LoginScreen from './components/LoginScreen';
import OrionSplash from './components/OrionSplash';
import ServerGate from './components/ServerGate';
import ServerOnly from './components/ServerOnly';
import { here } from './utils/site';
import reportProblems from './utils/reportProblems';
import './modern.css';
import { TrailerPreviewProvider, useCardTrailerPlaying } from './components/TrailerPreviews';
import './index.css';
import './phone.css';

// Home, Movies and TV Shows come with the first file, everything else when it is opened or when the browser has time.
const MusicPage = lazyPage(() => import('./pages/MediaPages'), 'MusicPage');
const MusicVideosPage = lazyPage(() => import('./pages/MediaPages'), 'MusicVideosPage');
const DiscoverPage = lazyPage(() => import('./pages/DiscoverPage'));
const CustomLibraryPage = lazyPage(() => import('./pages/CustomLibraryPage'));
const IPTVPage = lazyPage(() => import('./pages/IPTVPage'));
const GuidePage = lazyPage(() => import('./pages/GuidePage'));
const AssistantPage = lazyPage(() => import('./pages/AssistantPage'));
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'));
const AutoCollectionsPage = lazyPage(() => import('./pages/AutoCollectionsPage'));
const CollectionsPage = lazyPage(() => import('./pages/CollectionsPage'));
const UsersPage = lazyPage(() => import('./pages/UsersPage'));
const DashboardPage = lazyPage(() => import('./pages/DashboardPage'));
const RequestsPage = lazyPage(() => import('./pages/RequestsPage'));
const SafetyPage = lazyPage(() => import('./pages/SafetyPage'));
const YourYearPage = lazyPage(() => import('./pages/YourYearPage'));
const DownloadsPage = lazyPage(() => import('./pages/DownloadsPage'));
const StreamForgePage = lazyPage(() => import('./pages/StreamForgePage'));
const EncoderPage = lazyPage(() => import('./pages/EncoderPage'));
const MoviePlayer = lazyPage(() => import('./components/MoviePlayer'));
const PAGES = [MoviePlayer, GuidePage, CollectionsPage, DiscoverPage, MusicPage, RequestsPage, DownloadsPage, SafetyPage, CustomLibraryPage];
const SERVER_PAGES = [DashboardPage, SettingsPage, StreamForgePage, UsersPage, IPTVPage, EncoderPage, AssistantPage, AutoCollectionsPage, YourYearPage];

function ClearlogoTitle({ title, section }) {
  const [imgOk, setImgOk] = React.useState(true);
  const [id, setId] = React.useState(null);

  React.useEffect(() => {
    setImgOk(true); setId(null);
    if (!title) return;
    // Find the item id to get clearlogo
    fetch(`${window.location.origin}/api/tmdb/search?q=${encodeURIComponent(title)}&type=${section === 'home' ? 'movie' : 'tv'}`)
      .then(r => r.json())
      .then(d => { if (d.results?.[0]?.id) setId(d.results[0].id); })
      .catch(() => {});
  }, [title, section]);

  const logoUrl = section === 'home'
    ? `${window.location.origin}/api/clearlogo-movie/${id}`
    : `${window.location.origin}/api/clearlogo-show/${encodeURIComponent(title)}`;

  if (imgOk && (id || section === 'tvshows')) {
    return (
      <img
        src={section === 'tvshows' ? logoUrl : `${window.location.origin}/api/clearlogo-movie/${id}`}
        alt={title}
        onError={() => setImgOk(false)}
        style={{ maxWidth:320, maxHeight:110, objectFit:'contain', display:'block',
          filter:'drop-shadow(0 2px 12px rgba(0,0,0,0.99))' }}
      />
    );
  }
  return (
    <div style={{ fontSize:28, fontWeight:900, color:'white',
      textShadow:'0 2px 16px rgba(0,0,0,0.99), 0 0 40px rgba(0,0,0,0.8)',
      maxWidth:400, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
      {title}
    </div>
  );
}

function GlobalBackground() {
  const { activeSection, library, covered } = useApp();
  const cardTrailerPlaying = useCardTrailerPlaying();
  const [videoUrl, setVideoUrl] = React.useState(null);
  const [faded, setFaded] = React.useState(false);
  const [title, setTitle] = React.useState(null);
  const videoRef = React.useRef(null);

  React.useEffect(() => {
    setVideoUrl(null); setFaded(false); setTitle(null);

    if (activeSection === 'home') {
      const movies = library.movies || [];
      if (!movies.length) return;
      const shuffled = [...movies].sort(() => Math.random() - 0.5).slice(0, 30);
      (async () => {
        for (const m of shuffled) {
          try {
            const r = await fetch(`${window.location.origin}/api/trailers/${m.id}`);
            const d = await r.json();
            if (d.trailers?.length) {
              setVideoUrl(`${window.location.origin}${d.trailers[0].url}`);
              setTitle(m.title);
              return;
            }
          } catch {}
        }
      })();
    }
  }, [activeSection, library.movies?.length]);

  // Pause background video when player is open — prevents audio bleed
  React.useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (covered || cardTrailerPlaying) {
      v.pause();
    } else {
      v.play().catch(() => {});
    }
  }, [covered, cardTrailerPlaying, videoUrl]);

  if (activeSection !== 'home') return null;

  return (
    <div style={{ position:'fixed', inset:0, zIndex:0, pointerEvents:'none' }}>
      {videoUrl && (
        <video
          ref={videoRef}
          key={videoUrl}
          src={videoUrl}
          autoPlay muted loop playsInline
          style={{ position:'absolute', top:0, left:100, right:0, bottom:0,
            width:'calc(100% - 100px)', height:'100%', objectFit:'cover',
            opacity: faded ? 0.55 : 0, transition:'opacity 2s ease' }}
          onCanPlay={() => setFaded(true)}
          onLoadedData={() => setFaded(true)}
          onError={e => console.warn('[BGVideo] error', e.nativeEvent)}
        />
      )}
      {/* Now Playing badge — positioned below titlebar, after sidebar */}
      {faded && title && (
        <div style={{ position:'absolute', top:44, left:240, zIndex:2,
          pointerEvents:'none', userSelect:'none' }}>
          <div style={{ fontSize:10, fontWeight:700, letterSpacing:2, textTransform:'uppercase',
            color:'var(--accent)', marginBottom:8, textShadow:'0 1px 4px rgba(0,0,0,0.9)' }}>
            ▶ NOW PLAYING
          </div>
          <ClearlogoTitle title={title} section={activeSection} />
        </div>
      )}
      <div style={{ position:'absolute', top:'65%', left:0, right:0, bottom:0, background:'linear-gradient(to bottom, rgba(10,10,18,0.2) 0%, rgba(10,10,18,0.95) 40%)' }} />
    </div>
  );
}

class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(e) { return { error: e }; }
  render() {
    if (this.state.error) return (
      <div style={{ padding: 40, color: 'white', fontFamily: 'monospace', background: '#040714', minHeight: '100vh' }}>
        <div style={{ color: '#f87171', fontSize: 20, marginBottom: 16 }}>⚠️ Orion crashed on startup</div>
        <pre style={{ color: '#fca5a5', whiteSpace: 'pre-wrap', fontSize: 13 }}>{this.state.error?.toString()}</pre>
        <pre style={{ color: '#6b7280', whiteSpace: 'pre-wrap', fontSize: 11, marginTop: 12 }}>{this.state.error?.stack}</pre>
      </div>
    );
    return this.props.children;
  }
}

/** A mistake on one page: the menu and everything else stay usable. */
class PageBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" style={{ padding: 48 }}>
        <h2 style={{ marginBottom: 8 }}>This page didn’t open</h2>
        <p style={{ marginBottom: 16, color: 'var(--text-muted)' }}>The rest of Orion still works. If Orion was just updated, restart the server and load this page again.</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Load again</button>
      </div>
    );
  }
}

function LibrarySplash() {
  const { library } = useApp();
  const ready = Boolean(library.movies?.length || library.tvShows?.length);
  const [minimumShown, setMinimumShown] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [gone, setGone] = useState(false);
  const leaving = timedOut || (ready && minimumShown);

  useEffect(() => {
    const minimum = setTimeout(() => setMinimumShown(true), 1500);
    const limit = setTimeout(() => setTimedOut(true), 20000);
    // A new Orion has no folders yet, so there is nothing to wait for. Only admins get an answer.
    Promise.all(['movies', 'tvShows'].map(type => sendJson(`/library/paths/${type}`, 'GET')))
      .then(answers => { if (answers.every(({ paths }) => Array.isArray(paths) && !paths.length)) setTimedOut(true); }).catch(() => {});
    return () => { clearTimeout(minimum); clearTimeout(limit); };
  }, []);
  useEffect(() => {
    if (!leaving) return undefined;
    const timer = setTimeout(() => setGone(true), 550);
    return () => clearTimeout(timer);
  }, [leaving]);

  return gone ? null : <OrionSplash leaving={leaving} />;
}

/** Pages of the server itself. The server refuses what they ask, too. */
const ADMIN_PAGES = /^(media-|encoder-|streamforge$|dashboard$|year$|users(:|$)|settings:|autocollections$|updates$)/;

function AccessDenied({ onHome }) {
  return (
    <div className="empty-state" role="alert" style={{ minHeight: '70vh' }}>
      <div className="empty-state-icon">🔒</div>
      <h3>Access denied</h3>
      <p>The server is for admins only.</p>
      <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={onHome}>Back to Home</button>
    </div>
  );
}

function AppContent() {
  const { activeSection, setActiveSection, playerOpen, searchQuery, search, currentUser, isAdmin, setCurrentUser, playMedia, closePlayer, customLibraries, episode, openEpisode, closeEpisode } = useApp();
  const version = useFreshVersion(activeSection, playerOpen);
  const [menuOpen, setMenuOpen] = useSideMenu(activeSection);
  const [invitation, setInvitation] = useState(invited);
  const [detailItem, setDetailItem] = useState(null);
  useBack(activeSection !== 'home', () => setActiveSection('home'));
  useBack(Boolean(detailItem), () => setDetailItem(null));
  useBack(menuOpen, () => setMenuOpen(false));
  useBack(Boolean(episode), closeEpisode);
  useBack(playerOpen, closePlayer);
  const [detailList, setDetailList] = useState([]);
  const [selectedTVShow, setSelectedTVShow] = useState(null);

  useEffect(() => (currentUser ? preloadPages(isAdmin ? [...PAGES, ...SERVER_PAGES] : PAGES) : undefined), [currentUser, isAdmin]);

  // Clear detail state when navigating away via sidebar
  useEffect(() => {
    setDetailItem(null);
    setDetailList([]);
    setSelectedTVShow(null);
  }, [activeSection]);

  // Somebody who was invited to the library joins first
  if (invitation) {
    return <InvitationPage token={invitation} signedInAs={currentUser?.name} onJoined={setCurrentUser} onDone={() => { forgetInvitation(); setInvitation(''); }} />;
  }

  // Show login screen if not logged in
  if (!currentUser || new URLSearchParams(window.location.search).has('reset')) {
    return <LoginScreen onLogin={(user) => setCurrentUser(user)} />;
  }

  if (here().isServer && !isAdmin) return <ServerOnly onLeave={() => setCurrentUser(null)} />;

  // All media cards call this — routes by type
  const handleMediaSelect = (item, actionOrList = null) => {
    const type = item?.type || item?.mediaType;
    const action = actionOrList === 'play' ? 'play' : null;
    const list = Array.isArray(actionOrList) ? actionOrList : [];

    // Play button clicked — always play directly
    if (action === 'play') {
      if (item?.filePath || item?.url) playMedia(item);
      return;
    }
    // Show-level card — navigate into show detail
    if (type === 'tvShows' && item?.showName && !item?.filePath) {
      setSelectedTVShow(item);
      setActiveSection('tvshows');
      if (searchQuery) search('');
    // TV episode — first what it is about
    } else if (type === 'tvShows' && item?.filePath) {
      openEpisode(item, list);
    // Movie — open detail page
    } else if (type === 'movies' && item?.filePath) {
      setDetailItem(item);
      setDetailList(list);
    } else if (item?.filePath) {
      playMedia(item);
    } else {
      setDetailItem(item);
      setDetailList(list);
    }
  };

  // Only movies have a detail page here; the page must not be rebuilt for anything else.
  const showingDetail = Boolean(detailItem) && (detailItem.type === 'movies' || (!detailItem.type && Boolean(detailItem.filePath)));

  const renderPage = () => {
    if (searchQuery) return <SearchResults onSelect={handleMediaSelect} />;
    if (!isAdmin && ADMIN_PAGES.test(activeSection)) return <AccessDenied onHome={() => setActiveSection('home')} />;
    const [page, tab] = String(activeSection).split(':');      // such as users:times, a tab of a page
    switch (page) {
      case 'home':         return <HomePage onSelect={handleMediaSelect} />;
      case 'assistant':    return <AssistantPage />;
      case 'movies':       return <MoviesPage onSelect={handleMediaSelect} />;
      case 'tvshows':      return <TVShowsPage onSelect={handleMediaSelect} initialShow={selectedTVShow} onInitialShowConsumed={() => setSelectedTVShow(null)} />;
      case 'discover':     return <DiscoverPage onSelect={handleMediaSelect} />;
      case 'music':        return <MusicPage onSelect={handleMediaSelect} />;
      case 'musicvideos':  return <MusicVideosPage onSelect={handleMediaSelect} />;
      case 'livetv':       return isAdmin ? <IPTVPage /> : <GuidePage />;      // the streams channels are made from
      case 'guide':        return <GuidePage />;
      case 'media-library':   return <SettingsPage mode="media" initialTab="library" />;
      case 'media-metadata':  return <SettingsPage mode="media" initialTab="metadata" />;
      case 'encoder-video':   return <EncoderPage initialTab="video" />;
      case 'encoder-convert': return <EncoderPage initialTab="convert" />;
      case 'encoder-preseg':  return <EncoderPage initialTab="preseg" />;
      case 'streamforge':  return <StreamForgePage />;
      case 'settings':     return <SettingsPage initialTab={tab} />;
      case 'updates':      return <SettingsPage initialTab="updates" />;
      case 'users':        return <UsersPage initialTab={tab} />;
      case 'dashboard':    return <DashboardPage />;
      case 'requests':     return <RequestsPage key={activeSection} initialWords={activeSection.slice('requests:'.length)} />;
      case 'safety':       return <SafetyPage />;
      case 'downloads':    return <DownloadsPage />;
      case 'year':         return <YourYearPage onSelect={handleMediaSelect} />;
      case 'autocollections':       return <AutoCollectionsPage />;
      case 'collections':   return <CollectionsPage onSelect={handleMediaSelect} />;
      default:
        if (activeSection?.startsWith('custom:')) {
          const libId = activeSection.replace('custom:', '');
          const lib = customLibraries?.find(l => l.id === libId);
          return <CustomLibraryPage library={lib} />;
        }
        return <HomePage onSelect={handleMediaSelect} />;
    }
  };

  return (
    <div className="app-layout">
      <LibrarySplash />
      {!playerOpen && (version.outdated ? <NewVersion onReload={version.reload} /> : <AppUpdate />)}
      {activeSection !== 'home' && <GlobalBackground />}
      <Sidebar menuOpen={menuOpen} setMenuOpen={setMenuOpen} />
      <div className="main-content">
        <TitleBar />
        {activeSection === 'home' && !showingDetail && (
          <SearchBar className="home-search" />
        )}
        <div className="fade-in" key={activeSection + (showingDetail ? 'detail' : '')}>
          <PageBoundary><Suspense fallback={<p role="status" style={{ padding: 48, color: 'var(--text-muted)' }}>Loading…</p>}>{showingDetail ? (() => {
            const idx = detailList.findIndex(m => m.id === detailItem.id);
            const prev = idx > 0 ? detailList[idx-1] : null;
            const next = idx < detailList.length-1 ? detailList[idx+1] : null;
            return (
              <div style={{ height:'100%' }}>
                <MovieDetailPage
                  key={detailItem.id}
                  item={detailItem}
                  list={detailList}
                  prev={prev}
                  next={next}
                  onNavigate={setDetailItem}
                  onClose={() => setDetailItem(null)}
                />
              </div>
            );
          })() : renderPage()}</Suspense></PageBoundary>
        </div>
      </div>

      <PhoneBar menuOpen={menuOpen} onMenu={setMenuOpen} />

      {episode && <EpisodeDetails episode={episode.item} list={episode.list} onOpen={item => openEpisode(item, episode.list)} onClose={closeEpisode} />}
      {playerOpen && <Suspense fallback={null}><MoviePlayer /></Suspense>}
      <WatchTimeGuard />
      <WatchTogether />
      <ToastStack />
    </div>
  );
}

reportProblems();

export default function App() {
  return (
    <ErrorBoundary>
      <ServerGate>
        <AppProvider>
          <TitleMenuProvider><TrailerPreviewProvider>
            <AppContent />
          </TrailerPreviewProvider></TitleMenuProvider>
        </AppProvider>
      </ServerGate>
    </ErrorBoundary>
  );
}
