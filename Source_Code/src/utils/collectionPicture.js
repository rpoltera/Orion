import { seasonalCollectionArtwork } from './seasonalCollectionArtwork';

/** What stands for a collection: its holiday picture, the one its owner chose, or that of one of its titles. */
export function collectionPicture(collection) {
  const own = collection.thumbnail || collection.poster;
  return seasonalCollectionArtwork(collection.id) || (collection.type === 'manual' && own) || collection.backdrop || own || null;
}

/** A picture for each folder of collections that no folder before it shows already. */
export function folderPictures(folders) {
  const used = new Set();
  return new Map(folders.map(({ id, items }) => {
    const pictures = items.map(collectionPicture).filter(Boolean);
    const picture = pictures.find(address => !used.has(address)) || pictures[0] || null;
    used.add(picture);
    return [id, picture];
  }));
}
