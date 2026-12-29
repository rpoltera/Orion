import React from 'react';
import { Plus } from 'lucide-react';
import { RequestCover, STATES } from './RequestList';
import '../pages/RequestsPage.css';

/** Titles from outside the library, each with a button to ask for it or how it stands. */
export default function AskForTitles({ titles, busy, onAsk }) {
  return (
    <div className="requests-found">
      {titles.map(title => (
        <article key={`${title.type}${title.tmdbId}`}>
          <RequestCover title={title} />
          <b>{title.title}</b>
          <span>{[title.year, title.type === 'tv' ? 'TV show' : 'Movie'].filter(Boolean).join(' · ')}</span>
          {title.state ? <em>{title.state === 'asked' ? 'Requested' : STATES[title.state]}</em>
            : <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => onAsk(title)} aria-label={`Request ${title.title}`}><Plus size={14} /> Request</button>}
        </article>
      ))}
    </div>
  );
}
