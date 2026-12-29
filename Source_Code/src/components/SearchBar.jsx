import React from 'react';
import { useApp } from '../contexts/AppContext';

/** The search field. Enter asks the AI helper what is meant. */
export default function SearchBar({ className, ...more }) {
  const { searchQuery, search, askHelper } = useApp();
  return <input className={className} type="search" aria-label="Search or ask" placeholder="Search or ask…" title="Type a title, or say what you want: “something funny from the 90s”, “play Shrek”. Press Enter to ask."
    value={searchQuery} onChange={event => search(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') askHelper(); }} {...more} />;
}
