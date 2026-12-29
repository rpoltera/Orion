import React from 'react';
import { useApp } from '../contexts/AppContext';
import useHelper from '../hooks/useHelper';
import useSettled from '../hooks/useSettled';
import AskInSearch from './AskInSearch';
import { LibraryHead } from './Banner';
import { BrowseGrid, counted } from './Browse';
import HelperAnswer from './HelperAnswer';
import MediaCard from './MediaCard';
import { IdleTrailerRotation } from './TrailerPreviews';

export default function SearchResults({ onSelect }) {
  const { searchQuery, searchResults, currentUser } = useApp();
  const mayAsk = currentUser && !currentUser.kid && !currentUser.maxRating;
  const helper = useHelper(searchResults.length), helped = helper.state === 'thinking' || helper.cards.length > 0;
  const featured = useSettled(searchResults.length ? searchResults : helper.cards);
  const nothing = searchResults.length || helped ? null : (
    <div className="empty-state">
      <div className="empty-state-icon">🔍</div>
      <h3>No results found</h3>
      <p>Try a different search term.</p>
    </div>
  );
  return (
    <div className="page library-page orion-banner-page">
      <IdleTrailerRotation items={featured} viewKey="search" hero onOpen={item => onSelect?.(item)} onPlay={movie => onSelect?.(movie, 'play')}
        head={<LibraryHead title="Search Results" count={`${counted(searchResults.length || helper.cards.length, 'result')} for "${searchQuery}"`} />} />
      <HelperAnswer helper={helper} onSelect={onSelect} />
      {searchResults.length > 0 && <BrowseGrid>{searchResults.map(item => <MediaCard landscape key={item.id} item={item} onClick={onSelect} />)}</BrowseGrid>}
      {mayAsk ? <AskInSearch words={searchQuery}>{nothing}</AskInSearch> : nothing}
    </div>
  );
}
