import React from 'react';
import { SERVICE_LOGOS } from '../edition';
import { BrowseGrid, BrowseHead, BrowseTile, BrowseTitles, counted } from './Browse';

/** Networks and streaming services, and the titles of one. groups: [{ label, count, svc }]. */
export default function NetworkBrowser({ groups, opened, items, loading, one, many, onOpen, onClose, renderItem, isAdmin }) {
  if (opened) return (
    <>
      <BrowseHead name={opened} count={loading ? '' : counted(items.length, one, many)} onBack={onClose} back="All Networks" />
      <BrowseTitles items={items} loading={loading} renderItem={renderItem} />
    </>
  );
  if (!groups.length) return (
    <div className="empty-state">
      <div className="empty-state-icon">📡</div>
      <h3>No networks yet</h3>
      {isAdmin && <p>Add a <strong>TMDB API key</strong> in Settings → Library, then run <strong>Refresh Metadata</strong> and <strong>Refresh Provider Data</strong> in Auto Collections.</p>}
    </div>
  );
  return (
    <BrowseGrid>
      {groups.map(group => (
        <BrowseTile key={group.label} name={group.label} count={counted(group.count, one, many)}
          logo={{ src: SERVICE_LOGOS[group.svc?.label], bg: group.svc?.bg, color: group.svc?.color }} onClick={() => onOpen(group)} />
      ))}
    </BrowseGrid>
  );
}
