import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import sendJson from '../utils/sendJson';
import './IptvGuide.css';

const HALF = 30 * 60 * 1000, HOUR = 2 * HALF;
const ROWS = 40;                         // channels added at a time
const clock = time => new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const startOf = time => Math.floor(time / HALF) * HALF;
const hoursShown = () => (window.innerWidth < 700 ? 1.5 : 3);

function Show({ program, from, to, now, onPlay }) {
  const { title, episode, description, start, end } = program, share = time => ((Math.min(Math.max(time, from), to) - from) / (to - from)) * 100;
  return (
    <button type="button" className={`iptv-guide-show${start <= now && end > now ? ' now' : ''}`} onClick={onPlay} title={[title, episode, `${clock(start)} – ${clock(end)}`, description].filter(Boolean).join('\n')}
      style={{ left: `${share(start)}%`, width: `calc(${share(end) - share(start)}% - 3px)` }}>
      <b>{title}</b><small>{episode || clock(start)}</small>
    </button>
  );
}

/** What the IPTV channels show in the next hours. channels are the ones to list; onPoint(channel) puts one in the banner. */
export default function IptvGuide({ channels, onPlay, onPoint }) {
  const [known, setKnown] = useState(null);            // the channels that are in a guide
  const [all, setAll] = useState(false);
  const [rows, setRows] = useState(ROWS);
  const [from, setFrom] = useState(() => startOf(Date.now()));
  const [shows, setShows] = useState(new Map());       // of the channels on the page
  const [now, setNow] = useState(Date.now);
  const [problem, setProblem] = useState('');
  const [hours] = useState(hoursShown);
  const to = from + hours * HOUR;

  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    sendJson('/iptv/guide', 'GET').then(answer => setKnown(new Set(answer.channels.map(({ id }) => id)))).catch(error => setProblem(error.message));
  }, []);
  const listed = useMemo(() => (all || !known ? channels : channels.filter(({ id }) => known.has(id))), [channels, known, all]);
  const shown = useMemo(() => listed.slice(0, rows), [listed, rows]);
  useEffect(() => { setRows(ROWS); }, [channels, all]);
  useEffect(() => {
    if (!known || !shown.length) return undefined;
    let current = true;
    const parts = Array.from({ length: Math.ceil(shown.length / ROWS) }, (_, part) => shown.slice(part * ROWS, (part + 1) * ROWS));
    Promise.all(parts.map(part => sendJson(`/iptv/guide?hours=${Math.ceil(hours)}&from=${from}&ids=${part.map(({ id }) => encodeURIComponent(id)).join(',')}`, 'GET')))
      .then(answers => { if (current) { setShows(new Map(answers.flatMap(answer => answer.channels.map(({ id, programs }) => [id, programs])))); setProblem(''); } })
      .catch(error => { if (current) setProblem(error.message); });
    return () => { current = false; };
  }, [known, shown, from, hours]);

  if (!known) return <p className="iptv-guide-none" role={problem ? 'alert' : 'status'}>{problem || 'Getting the guide…'}</p>;
  const current = startOf(now);
  return (
    <>
      <div className="iptv-guide-bar">
        <button type="button" className="btn btn-secondary btn-sm" aria-label="Earlier" disabled={from <= current} onClick={() => setFrom(Math.max(current, from - hours * HOUR))}><ChevronLeft size={14} /></button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={from === current} onClick={() => setFrom(current)}>Now</button>
        <button type="button" className="btn btn-secondary btn-sm" aria-label="Later" onClick={() => setFrom(from + hours * HOUR)}><ChevronRight size={14} /></button>
        <button type="button" className={`filter-chip ${all ? '' : 'active'}`} onClick={() => setAll(false)}>With a guide</button>
        <button type="button" className={`filter-chip ${all ? 'active' : ''}`} onClick={() => setAll(true)}>All channels</button>
        <span>{listed.length.toLocaleString()} channels{problem && ` · ${problem}`}</span>
      </div>
      {listed.length > 0 && (
        <div className="iptv-guide">
          <div className="iptv-guide-row">
            <span />
            <div className="iptv-guide-time iptv-guide-times">{Array.from({ length: hours * 2 }, (_, slot) => <span key={slot} style={{ left: `${(slot / (hours * 2)) * 100}%` }}>{clock(from + slot * HALF)}</span>)}</div>
          </div>
          {shown.map(channel => {
            const programs = shows.get(channel.id);
            return (
              <div key={channel.id} className="iptv-guide-row" onMouseEnter={() => onPoint(channel)} onFocus={() => onPoint(channel)}>
                <button type="button" className="iptv-guide-channel" onClick={() => onPlay(channel)}>
                  {channel.logo && <img src={channel.logo} alt="" loading="lazy" onError={event => { event.target.style.display = 'none'; }} />}<span>{channel.name}</span>
                </button>
                <div className="iptv-guide-time">
                  {programs?.map(program => <Show key={program.start} program={program} from={from} to={to} now={now} onPlay={() => onPlay(channel)} />)}
                  {programs && !programs.length && <div className="iptv-guide-none">Nothing in the guide for this time</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {!listed.length && <p className="iptv-guide-none">None of these channels are in a guide.</p>}
      {listed.length > rows && <div className="iptv-guide-bar"><button type="button" className="btn btn-secondary btn-sm" onClick={() => setRows(rows + ROWS)}>Show more channels</button></div>}
    </>
  );
}
