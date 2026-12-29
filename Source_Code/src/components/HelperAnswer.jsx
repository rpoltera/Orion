import React from 'react';
import { Sparkles } from 'lucide-react';
import { BrowseGrid } from './Browse';
import MediaCard from './MediaCard';
import './HelperAnswer.css';

/** What the AI helper says to the words in the search bar, above the titles that have them in their name. */
export default function HelperAnswer({ helper: { ready, state, reply, cards, ask }, onSelect }) {
  if (!ready) return null;
  if (state === 'idle') return <p className="helper-answer"><button type="button" className="btn btn-secondary btn-sm" onClick={ask}><Sparkles size={14} /> Ask the AI</button></p>;
  return (
    <section aria-label="AI" aria-live="polite" style={{ marginBottom: 28 }}>
      <p role={state === 'failed' ? 'alert' : undefined} className="helper-answer"><Sparkles size={18} color="var(--accent)" /> {state === 'thinking' ? 'Looking…' : reply || (cards.length ? 'Here you go.' : '')}</p>
      {cards.length > 0 && <BrowseGrid>{cards.map(item => <MediaCard landscape key={item.id} item={item} onClick={onSelect} />)}</BrowseGrid>}
    </section>
  );
}
