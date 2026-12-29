import React, { useMemo } from 'react';
import { Trash2 } from 'lucide-react';
import { BrowseGrid, BrowseHead, BrowseTile, BrowseTitles, counted } from './Browse';
import { collectionPicture, folderPictures } from '../utils/collectionPicture';

const sizeOf = collection => collection.showCount || collection.count || collection.mediaIds?.length || 0;

/** The collections of a library in folders. browser: from useCollectionBrowser. onDelete(collection): only for who may. */
export default function CollectionBrowser({ browser, one, many, renderItem, onDelete }) {
  const { folders, folder, openFolder, collection, items, loading, open, close } = browser;
  const pictures = useMemo(() => folderPictures(folders), [folders]);

  if (collection) return (
    <>
      <BrowseHead name={collection.name} count={loading ? '' : counted(items.length, one, many)} onBack={close} back={folder?.name || 'All Collections'}>
        {onDelete && !collection.sourceCollectionIds && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDelete(collection)}><Trash2 size={13} /> Delete</button>
        )}
      </BrowseHead>
      <BrowseTitles items={items} loading={loading} empty="Nothing in this collection yet." renderItem={renderItem} />
    </>
  );
  if (folder) return (
    <>
      <BrowseHead name={folder.name} count={counted(folder.items.length, 'collection')} onBack={() => openFolder(null)} back="All Folders" />
      <BrowseGrid>
        {folder.items.map(item => (
          <BrowseTile key={item.id} name={item.name} picture={collectionPicture(item)}
            count={item.mediaType === 'tvShows' && !item.showCount ? '' : counted(sizeOf(item), one, many)} onClick={() => open(item)} />
        ))}
      </BrowseGrid>
    </>
  );
  if (!folders.length) return <div className="empty-state"><p>There are no collections here yet.</p></div>;
  return (
    <BrowseGrid>
      {folders.map(({ id, name, items: inside }) => (
        <BrowseTile key={id} name={name} count={counted(inside.length, 'collection')} picture={pictures.get(id)} onClick={() => openFolder(id)} />
      ))}
    </BrowseGrid>
  );
}
