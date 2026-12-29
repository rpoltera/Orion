import React, { useEffect, useState } from 'react';
import Notice from '../components/Notice';
import sendJson from '../utils/sendJson';
import { cardsOf } from '../utils/titleCards';
import { useApp } from '../contexts/AppContext';
import './YourYearPage.css';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const NOTHING = { text: '', failed: false };
const timeOf = minutes => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60).toLocaleString()} h ${minutes % 60 ? `${minutes % 60} min` : ''}`.trim());
const counted = (number, word) => `${number.toLocaleString()} ${word}${number === 1 ? '' : 's'}`;
const dayOf = value => new Date(`${value}T12:00`).toLocaleDateString([], { month: 'long', day: 'numeric' });

function Top({ heading, entries, kind, onOpen }) {
  if (!entries.length) return null;
  return (
    <section className="year-card">
      <h2>{heading}</h2>
      <ol>{entries.map(({ id, name, minutes, episodes }, place) => (
        <li key={name}><em>{place + 1}</em>{id ? <button type="button" onClick={() => onOpen({ kind, id: kind === 'shows' ? `show_${name}` : id })}>{name}</button> : <strong>{name}</strong>}<span>{episodes ? counted(episodes, 'episode') : timeOf(minutes)}</span></li>
      ))}</ol>
    </section>
  );
}

function Told({ told, name, onOpen }) {
  const most = Math.max(...told.months, 1), startedLate = new Date(told.since).getMonth() > 0;
  return (
    <>
      <div className="year-cards">
        <div className="year-card big">
          <span>{name}, in {told.year} you watched</span><b>{timeOf(told.minutes)}</b>
          <span>on {counted(told.daysWatched, 'day')}{startedLate && ` · counted since ${new Date(told.since).toLocaleDateString([], { month: 'long', day: 'numeric' })}`}</span>
        </div>
        <div className="year-card"><b>{told.movies.toLocaleString()}</b><span>{told.movies === 1 ? 'movie' : 'movies'}</span></div>
        <div className="year-card"><b>{told.episodes.toLocaleString()}</b><span>{told.episodes === 1 ? 'episode' : 'episodes'} of {counted(told.shows, 'show')}</span></div>
        {told.longestDay && <div className="year-card"><b>{timeOf(told.longestDay.minutes)}</b><span>on your biggest day, {dayOf(told.longestDay.day)}</span></div>}
      </div>
      <div className="year-lists">
        <Top heading="Your shows" entries={told.topShows} kind="shows" onOpen={onOpen} />
        <Top heading="Your movies" entries={told.topMovies} kind="movies" onOpen={onOpen} />
        <Top heading="What you like" entries={told.topGenres} onOpen={onOpen} />
      </div>
      <section className="year-card">
        <h2>Month by month</h2>
        <div className="year-months">{told.months.map((minutes, month) => <div key={month} title={`${new Date(told.year, month).toLocaleDateString([], { month: 'long' })}: ${timeOf(minutes)}`}><i style={{ height: `${(minutes / most) * 100}%` }} />{MONTHS[month]}</div>)}</div>
      </section>
    </>
  );
}

/** What a person watched this year. Only they can see it; it opens from the Admin page. */
export default function YourYearPage({ onSelect }) {
  const { currentUser, library } = useApp();
  const [state, setState] = useState(null);
  const [notice, setNotice] = useState(NOTHING);
  const settle = (work, text = '') => work.then(answer => { setState(answer); setNotice({ text, failed: false }); }).catch(error => setNotice({ text: error.message, failed: true }));
  useEffect(() => { settle(sendJson('/your-year', 'GET')); }, []);
  const open = title => { const [card] = cardsOf(library, [title]); if (card) onSelect(card); };
  return (
    <div className="page">
      <Notice notice={notice} onClose={() => setNotice(NOTHING)} />
      <div className="page-header">
        <div className="page-title">Your year on Orion</div>
        <div className="page-subtitle">Only you can see this. It stays on this server.</div>
      </div>
      {state?.years.length > 1 && <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>{state.years.map(year => <button key={year} type="button" className={`filter-chip ${state.told.year === year ? 'active' : ''}`} onClick={() => settle(sendJson(`/your-year?year=${year}`, 'GET'))}>{year}</button>)}</div>}
      {state && (state.told?.minutes ? <Told told={state.told} name={currentUser?.name || 'You'} onOpen={open} /> : <p style={{ color: 'var(--text-muted)' }}>Nothing yet. Watch something, and it adds up here from now on.</p>)}
    </div>
  );
}
