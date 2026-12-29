import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import Notice from '../components/Notice';
import AskForTitles from '../components/AskForTitles';
import RequestList, { requestActions } from '../components/RequestList';
import useAskFor from '../hooks/useAskFor';
import useOrionList from '../hooks/useOrionList';
import '../components/WatchTimes.css';
import './RequestsPage.css';

/** Asking for a movie or show Orion does not have. initialWords: what somebody searched for and did not find. */
export default function RequestsPage({ initialWords = '' }) {
  const { isAdmin } = useApp();
  const { state, change, busy, notice, closeNotice } = useOrionList('/requests');
  const [words, setWords] = useState(initialWords);
  const found = useAskFor(words);

  const askFor = async title => {
    if (await change('/requests', 'POST', { type: title.type, tmdbId: title.tmdbId }, `You requested ${title.title}.`)) found.settle(title, 'asked');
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
        <AskForTitles titles={found.titles} busy={busy} onAsk={askFor} />
      </section>
      <section>
        <h2>{isAdmin ? 'What people asked for' : 'Your requests'}</h2>
        {state && !requests.length && <p className="watch-hint">Nothing yet.</p>}
        <RequestList requests={requests} isAdmin={isAdmin} busy={busy} {...requestActions(change)} />
      </section>
    </div>
  );
}
