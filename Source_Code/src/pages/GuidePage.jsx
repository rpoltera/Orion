import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Hls from 'hls.js';
import { useApp } from '../contexts/AppContext';
import { Play } from 'lucide-react';
import Banner, { BannerWords } from '../components/Banner';
import NowBar from '../components/NowBar';
import { pictureUrl } from '../utils/pictureUrl';
import { clock as fmtClock, episodeLine, nameOnly, seLabel, times } from '../utils/programWords';
import './GuidePage.css';

// Talks to Orion's own server. Mirrors the pattern used elsewhere in the app.
const BASE = `${window.location.origin}`;
const API = `${BASE}/api`;
const authHeaders = () => {
  const t = (() => { try { return localStorage.getItem('orion_auth_token'); } catch { return null; } })();
  return t ? { Authorization: `Bearer ${t}` } : {};
};
const getJSON = (path) => fetch(`${API}${path}`, { headers: { ...authHeaders() } }).then(r => (r.ok ? r.json() : null)).catch(() => null);

// ── grid geometry ──
const GRID_HOURS = 4;              // visible window length
const SLOT_MIN = 30;              // ruler tick spacing
const DEFAULT_PX_PER_MIN = 7;    // fallback scale before the width is measured
const CHAN_COL = 226;            // sticky channel column width
const NARROW = 760;
const ROW_H = 78;                // channel row height

const floorTo = (ts, min) => ts - (ts % (min * 60000));

/** The one show a channel plays, if it is a channel for one show. */
const onlyShow = programs => {
  const titles = new Set(programs.map(nameOnly));
  return programs.length > 1 && titles.size === 1 && programs.every(({ season }) => season != null) ? nameOnly(programs[0]) : null;
};

/** The logo of the station; a channel for one show has the logo of that show. */
function ChannelLogo({ channel, programs }) {
  const show = onlyShow(programs || []);
  const choices = [show && `${API}/clearlogo-show/${encodeURIComponent(show)}`, channel.logo].filter(Boolean);
  const [broken, setBroken] = useState([]);
  const logo = choices.find(address => !broken.includes(address));
  return logo ? <img src={logo} alt={channel.name} className="guide-logo" onError={() => setBroken(known => [...known, logo])} /> : <span className="guide-logo-txt">{channel.name}</span>;
}

export default function GuidePage() {
  const { playMedia } = useApp();
  const [rows, setRows] = useState([]);            // [{channel:{id,num,name,logo}, programs:[...]}]
  const [winStart, setWinStart] = useState(() => floorTo(Date.now(), SLOT_MIN));
  const [focusId, setFocusId] = useState(null);
  const [hlsUrl, setHlsUrl] = useState('');
  const [livePicture, setLivePicture] = useState('');  // the stream that is really moving
  const [tick, setTick] = useState(Date.now());
  const [laneW, setLaneW] = useState(0);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const scrollRef = useRef(null);

  const winEnd = winStart + GRID_HOURS * 3600000;
  // fill the available width: the whole visible window spans the page, no dead space
  // (a phone scrolls sideways instead: four hours would not be readable on it)
  const chanCol = laneW && laneW < NARROW ? 112 : CHAN_COL;
  const pxPerMin = laneW >= NARROW ? (laneW - chanCol) / (GRID_HOURS * 60) : laneW ? 4 : DEFAULT_PX_PER_MIN;
  const gridW = GRID_HOURS * 60 * pxPerMin;

  // ── measure the grid width so it fills the page and reflows on resize ──
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setLaneW(el.clientWidth);
    measure();
    let ro;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(measure); ro.observe(el); }
    else { window.addEventListener('resize', measure); }
    return () => { if (ro) ro.disconnect(); else window.removeEventListener('resize', measure); };
  }, []);

  // ── load the authoritative multi-hour schedule (one call, all channels) ──
  const loadSchedule = useCallback(async () => {
    const start = floorTo(Date.now(), SLOT_MIN);
    const end = start + GRID_HOURS * 3600000;
    const data = await getJSON(`/sf/schedule?from=${start}&to=${end}`);
    if (!Array.isArray(data)) return;
    const sorted = data
      .filter(r => r && r.channel)
      .sort((a, b) => (a.channel.num || 9999) - (b.channel.num || 9999));
    setWinStart(start);
    setRows(sorted);
    setFocusId(prev => prev || (sorted[0] && sorted[0].channel.id) || null);
  }, []);

  useEffect(() => {
    let alive = true;
    loadSchedule();
    const sched = setInterval(() => { if (alive) loadSchedule(); }, 5 * 60000);
    const clock = setInterval(() => { if (alive) setTick(Date.now()); }, 20000);
    return () => { alive = false; clearInterval(sched); clearInterval(clock); };
  }, [loadSchedule]);

  // ── background live video for the focused channel (best-effort, needs auth) ──
  useEffect(() => {
    if (!focusId) return;
    let alive = true;
    setHlsUrl('');
    fetch(`${API}/sf/channels/${focusId}/watch`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() } })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive && d && d.hlsUrl) setHlsUrl(d.hlsUrl.startsWith('http') ? d.hlsUrl : `${BASE}${d.hlsUrl}`); })
      .catch(() => {});
    return () => { alive = false; };
  }, [focusId]);

  useEffect(() => {
    const v = videoRef.current;
    if (hlsRef.current) { try { hlsRef.current.destroy(); } catch {} hlsRef.current = null; }
    if (!v || !hlsUrl) return;
    if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = hlsUrl; v.play().catch(() => {});
    } else if (Hls.isSupported()) {
      const hls = new Hls({ liveSyncDurationCount: 3, enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(hlsUrl); hls.attachMedia(v);
      hls.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => {}));
      hls.on(Hls.Events.ERROR, (_e, data) => { if (data && data.fatal) { try { hls.destroy(); } catch {} hlsRef.current = null; } });
    }
    return () => { if (hlsRef.current) { try { hlsRef.current.destroy(); } catch {} hlsRef.current = null; } };
  }, [hlsUrl]);

  const now = tick;
  const focusRow = useMemo(() => rows.find(r => r.channel.id === focusId) || null, [rows, focusId]);
  const focusCh = focusRow ? focusRow.channel : null;
  const currentProg = useMemo(() => {
    if (!focusRow) return null;
    return (focusRow.programs || []).find(p => p.start <= now && p.end > now) || (focusRow.programs || [])[0] || null;
  }, [focusRow, now]);

  const watch = useCallback((ch) => { if (ch) playMedia({ ...ch, channelId: ch.id, title: ch.name, filePath: null }); }, [playMedia]);

  // ── ruler slots ──
  const slots = [];
  for (let m = 0; m <= GRID_HOURS * 60; m += SLOT_MIN) slots.push(winStart + m * 60000);
  const nowX = Math.max(0, Math.min(gridW, ((now - winStart) / 60000) * pxPerMin));
  const inWindow = now >= winStart && now <= winEnd;

  return (
    <div className="guide-root">
      {/* ── What the highlighted channel shows right now, with its live picture ── */}
      <Banner name="On now" artwork={[currentProg?.backdrop, currentProg?.icon, currentProg?.thumb, focusCh?.splashUrl]}
        media={hlsUrl && <video ref={videoRef} key={hlsUrl} className={livePicture === hlsUrl ? 'is-playing' : ''} muted playsInline autoPlay
          onPlaying={() => setLivePicture(hlsUrl)} />}
      >
        {focusCh && (
          <BannerWords cover={currentProg?.icon} logo={focusCh.logo} title={nameOnly(currentProg) || focusCh.name} subtitle={episodeLine(currentProg)} description={currentProg?.desc || currentProg?.summary}
            facts={[times(currentProg)]}>
            <button className="btn btn-primary" onClick={() => watch(focusCh)}><Play size={16} fill="white" /> Watch</button>
            {currentProg && <NowBar start={currentProg.start} end={currentProg.end} now={now} />}
          </BannerWords>
        )}
      </Banner>

      {/* ── EPG TIME GRID ── */}
      <div className="guide-grid-scroll" ref={scrollRef}>
        <div className="guide-grid-inner" style={{ width: chanCol + gridW }}>
          {/* ruler header */}
          <div className="guide-ruler-row" style={{ height: 34 }}>
            <div className="guide-corner" style={{ width: chanCol }}>
              {inWindow ? <span className="guide-nowtime">{fmtClock(now)}</span> : 'Guide'}
            </div>
            <div className="guide-ruler" style={{ width: gridW }}>
              {slots.map((s, i) => (
                <div key={i} className="guide-slot" style={{ left: ((s - winStart) / 60000) * pxPerMin }}>
                  {fmtClock(s)}
                </div>
              ))}
            </div>
          </div>

          {/* channel rows */}
          {rows.length === 0 && <div className="guide-empty">Loading schedule…</div>}
          {rows.map(({ channel: ch, programs }) => (
            <div
              key={ch.id}
              className={`guide-chrow ${ch.id === focusId ? 'focused' : ''}`}
              style={{ height: ROW_H }}
              onMouseEnter={() => setFocusId(ch.id)}
            >
              <div className="guide-chcell" style={{ width: chanCol }} onClick={() => setFocusId(ch.id)} onDoubleClick={() => watch(ch)}>
                <span className="guide-num">{ch.num}</span>
                <ChannelLogo channel={ch} programs={programs} />
                <button className="guide-chplay" title={`Watch ${ch.name}`} onClick={e => { e.stopPropagation(); watch(ch); }}><Play size={13} /></button>
              </div>
              <div className="guide-lane" style={{ width: gridW }}>
                {(programs || []).map((p, i) => {
                  const left = Math.max(0, ((p.start - winStart) / 60000) * pxPerMin);
                  const right = Math.min(gridW, ((p.end - winStart) / 60000) * pxPerMin);
                  const w = Math.max(2, right - left);
                  if (right <= 0 || left >= gridW) return null;
                  const live = p.start <= now && p.end > now;
                  return (
                    <div
                      key={i}
                      className={`guide-prog ${live ? 'live' : ''}`}
                      style={{ left, width: w }}
                      title={`${p.title}${seLabel(p) ? ' · ' + seLabel(p) : ''}\n${fmtClock(p.start)}–${fmtClock(p.end)}${p.desc ? '\n\n' + p.desc : ''}`}
                      onClick={() => setFocusId(ch.id)}
                      onDoubleClick={() => watch(ch)}
                    >
                      {live && pictureUrl(p.icon) && <img className="guide-prog-cover" src={pictureUrl(p.icon)} alt="" loading="lazy" onError={e => { e.target.style.display = 'none'; }} />}
                      <div className="guide-prog-words">
                        <div className="guide-prog-title">{p.title}</div>
                        <div className="guide-prog-sub">{seLabel(p) || fmtClock(p.start)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {/* now line */}
          {inWindow && rows.length > 0 && (
            <div className="guide-nowline" style={{ left: chanCol + nowX }} />
          )}
        </div>
      </div>
    </div>
  );
}
