import React, { useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import Notice from '../components/Notice';
import RequestList, { RequestCover, requestActions } from '../components/RequestList';
import useOrionList from '../hooks/useOrionList';
import sendJson from '../utils/sendJson';
import '../components/WatchTimes.css';
import './RequestsPage.css';

const PAUSE = 400;          // ms without typing before Orion looks

/** Asking for a movie or show Orion does not have. initialWords: what somebody searched for and did not find. */
export default function RequestsPage({ initialWords = '' }) {
  const { isAdmin } = useApp();
  const { state, change, busy, notice, closeNotice } = useOrionList('/requests');
  const [words, setWords] = useState(initialWords);
  const [found, setFound] = useState({ titles: [], words: '', problem: '' });

  useEffect(() => {
    const wanted = words.trim();
    if (!wanted) { setFound({ titles: [], words: '', problem: '' }); return undefined; }
    let gone = false;
    const timer = setTimeout(() => {
      sendJson(`/requests/find?q=${encodeURIComponent(wanted)}`, 'GET')
        .then(({ titles }) => { if (!gone) setFound({ titles, words: wanted, problem: '' }); })
        .catch(error => { if (!gone) setFound({ titles: [], words: wanted, problem: error.message }); });
    }, PAUSE);
    return () => { gone = true; clearTimeout(timer); };
  }, [words]);

  const askFor = async title => {
    if (await change('/requests', 'POST', { type: title.type, tmdbId: title.tmdbId }, `You asked for ${title.title}.`)) {
      setFound(now => ({ ...now, titles: now.titles.map(other => (other === title ? { ...other, state: 'asked' } : other)) }));
    }
  };
  const requests = state?.requests || [];

  return (
    <div className="page requests">
      <Notice notice={notice} onClose={closeNotice} />
      <div className="page-header">
        <div className="page-title">Requests</div>
        <div className="page-subtitle">Ask for a movie or show that isn’t here yet</div>
      </div>
      <section>
        <input className="search-input requests-search" type="search" aria-label="Movie or show" placeholder="Movie or show…" autoFocus value={words} onChange={event => setWords(event.target.value)} />
        {found.problem && <p className="watch-hint" role="alert">{found.problem}</p>}
        {!found.problem && found.words && !found.titles.length && <p className="watch-hint">Nothing found for “{found.words}”.</p>}
        <div className="requests-found">
          {found.titles.map(title => (
            <article key={`${title.type}${title.tmdbId}`}>
              <RequestCover title={title} />
              <b>{title.title}</b>
              <span>{[title.year, title.type === 'tv' ? 'TV show' : 'Movie'].filter(Boolean).join(' · ')}</span>
              {title.state === 'ready' ? <em>In the library</em>
                : title.state === 'asked' ? <em>Asked for</em>
                  : <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => askFor(title)}>Ask for it</button>}
            </article>
          ))}
        </div>
      </section>
      <section>
        <h2>{isAdmin ? 'What people asked for' : 'Your requests'}</h2>
        {state && !requests.length && <p className="watch-hint">Nothing yet.</p>}
        <RequestList requests={requests} isAdmin={isAdmin} busy={busy} {...requestActions(change)} />
      </section>
    </div>
  );
}
