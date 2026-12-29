import React from 'react';
import { Bookmark } from 'lucide-react';
import useWatchlist from '../hooks/useWatchlist';

/** Puts a title on the watchlist, or takes it off. listKey: a movie's id, or showKey(name). */
export default function WatchlistButton({ listKey }) {
  const { has, toggle } = useWatchlist();
  const listed = has(listKey);
  return (
    <button type="button" aria-pressed={listed} title={listed ? 'Remove from your watchlist' : 'Add to your watchlist'} onClick={() => toggle(listKey)}
      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '11px 22px', backdropFilter: 'blur(8px)', borderRadius: 6, cursor: 'pointer',
        fontSize: 14, fontWeight: 600, color: 'white', background: listed ? 'var(--accent)' : 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)' }}>
      <Bookmark size={16} fill={listed ? 'white' : 'none'} /> WATCHLIST
    </button>
  );
}
