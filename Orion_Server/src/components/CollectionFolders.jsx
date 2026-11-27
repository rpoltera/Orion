import React, { useMemo } from 'react';
import { ChevronLeft, FolderOpen } from 'lucide-react';
import { collectionFolders } from '../utils/collectionFolders';

export default function CollectionFolders({ collections, folder, onFolderChange, renderCollections }) {
  const folders = useMemo(() => collectionFolders(collections), [collections]);
  const selected = folders.find(item => item.id === folder);
  if (selected) return (
    <>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 20 }}>
        <button className="btn btn-secondary btn-sm" onClick={() => onFolderChange(null)}><ChevronLeft size={16} /> All Folders</button>
        <h2 style={{ margin: 0, fontSize: 20 }}>{selected.name}</h2>
      </div>
      {selected.items.length ? renderCollections(selected.items) :
        <div className="empty-state"><p>{selected.id === 'holiday' ? 'No holiday collections are available.' : 'This folder is empty.'}</p></div>}
    </>
  );
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 16 }}>
      {folders.map(item => (
        <button key={item.id} className="btn btn-secondary" onClick={() => onFolderChange(item.id)}
          style={{ display: 'flex', justifyContent: 'flex-start', gap: 12, padding: '20px 16px', minHeight: 82, textAlign: 'left' }}>
          <FolderOpen size={24} style={{ flexShrink: 0 }} />
          <span><strong>{item.name}</strong><small style={{ display: 'block', marginTop: 4, color: 'var(--text-muted)' }}>
            {item.items.length} {item.items.length === 1 ? 'collection' : 'collections'}
          </small></span>
        </button>
      ))}
    </div>
  );
}
