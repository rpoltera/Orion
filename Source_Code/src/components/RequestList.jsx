import React from 'react';
import { Film, Tv } from 'lucide-react';
import '../pages/RequestsPage.css';

export const STATES = { asked: 'Waiting for an answer', coming: 'On its way', declined: 'Not coming', ready: 'In the library' };
const when = time => new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function RequestCover({ title }) {
  const Icon = title.type === 'tv' ? Tv : Film;
  return title.picture ? <img src={title.picture} alt="" loading="lazy" /> : <div className="request-blank"><Icon size={26} /></div>;
}

/** The requests, with what an admin can answer. onAnswer(request, state) and onRemove(request). */
export default function RequestList({ requests, isAdmin, busy, onAnswer, onRemove }) {
  return requests.map(request => (
    <div className="watch-card request-row" key={request.id}>
      <RequestCover title={request} />
      <div className="watch-words">
        <b>{request.title}{request.year ? ` (${request.year})` : ''}</b>
        <span>{[request.type === 'tv' ? 'TV show' : 'Movie', request.people && `asked by ${request.people.join(', ')}`, when(request.at)].filter(Boolean).join(' · ')}</span>
        <em className={`request-state is-${request.state}`}>{STATES[request.state]}{request.state === 'coming' && request.sentTo && ` · ${request.sentTo} has it`}{request.note && `: ${request.note}`}</em>
        {request.problem && <span className="request-problem">{request.problem} Orion tries again by itself.</span>}
      </div>
      {isAdmin && request.state !== 'ready' && <>
        {request.sendTo && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => onAnswer(request, 'coming')}>Send to {request.sendTo}</button>}
        {request.state !== 'coming' && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => onAnswer(request, 'coming')}>It’s coming</button>}
        {request.state !== 'declined' && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onAnswer(request, 'declined')}>No</button>}
      </>}
      <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onRemove(request)}>{isAdmin ? 'Remove' : 'Take back'}</button>
    </div>
  ));
}

/** What the buttons of the list do. */
export const requestActions = change => ({
  onAnswer: (request, state) => change(`/requests/${request.id}`, 'PUT', { state }, state === 'coming' ? `${request.title} is marked as on its way.` : `${request.title}: no.`),
  onRemove: request => change(`/requests/${request.id}`, 'DELETE', {}, `${request.title} removed.`),
});
