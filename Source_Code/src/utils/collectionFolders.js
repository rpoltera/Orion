const NAME_ALIASES = new Map([
  ['amazon prime video', 'Prime Video'], ['amazon prime', 'Prime Video'], ['prime video', 'Prime Video'],
  ['apple tv plus', 'Apple TV+'], ['apple tv+', 'Apple TV+'],
  ['disney plus', 'Disney+'], ['disney+', 'Disney+'],
  ['netflix', 'Netflix'], ['netflix standard', 'Netflix'], ['netflix basic', 'Netflix'],
  ['hbo max', 'HBO Max'], ['max', 'HBO Max'],
  ['hulu', 'Hulu'], ['peacock', 'Peacock'], ['peacock premium', 'Peacock'], ['peacock premium plus', 'Peacock'],
  ['paramount plus', 'Paramount+'], ['paramount+', 'Paramount+'], ['paramount+ essential', 'Paramount+'],
  ['paramount+ premium', 'Paramount+'], ['paramount+ with showtime', 'Paramount+'],
  ['discovery plus', 'Discovery+'], ['discovery+', 'Discovery+'],
  ['tubi tv', 'Tubi'], ['tubi', 'Tubi'],
]);

const AD_TIER = /(?:\s*\((?:with ads|ad[- ]supported)\)|[\s-]+(?:free with ads|with ads|ad[- ]supported|ads))$/i;

function providerName(value) {
  const name = String(value || '').trim().replace(/\s+/g, ' ');
  const base = name.replace(AD_TIER, '').trim();
  return NAME_ALIASES.get(base.toLowerCase()) || base || name;
}

const FOLDERS = [
  ['streaming', 'Streaming Services'],
  ['holiday', 'Holidays'],
  ['decade', 'Decades'],
  ['franchise', 'Franchises'],
  ['genre', 'Genres'],
  ['year', 'Years'],
  ['rating', 'Ratings'],
  ['network', 'Networks'],
  ['studio', 'Studios'],
  ['director', 'Directors'],
  ['actor', 'Actors'],
  ['country', 'Countries'],
  ['language', 'Languages'],
  ['manual', 'Manual Collections'],
  ['other', 'Other Collections'],
];

function folderOf(collection) {
  const type = String(collection?.type || '').toLowerCase().replace(/^auto-/, '');
  if (type === 'network' && NAME_ALIASES.has(providerName(collection.name).toLowerCase())) return 'streaming';
  return FOLDERS.some(([id]) => id === type) ? type : 'other';
}

function mergeStreaming(collections) {
  const groups = new Map();
  for (const collection of collections) {
    const name = providerName(collection.name);
    const key = `${String(collection.mediaType || '')}\0${name.toLowerCase()}`;
    const group = groups.get(key);
    if (group) group.items.push(collection);
    else groups.set(key, { name, items: [collection] });
  }
  return [...groups.values()].map(({ name, items }) => {
    const primary = items.find(item => String(item.name || '').toLowerCase() === name.toLowerCase()) || items[0];
    if (items.length === 1) return { ...primary, name };
    const artwork = items.find(item => item.thumbnail || item.poster);
    const mediaIds = [...new Map(items.flatMap(item => item.mediaIds || []).map(id => [String(id), id])).values()];
    return {
      ...primary, name, mediaIds, count: mediaIds.length,
      thumbnail: primary.thumbnail || artwork?.thumbnail || artwork?.poster,
      sourceCollectionIds: items.map(item => item.id),
    };
  });
}

/** The newest years and decades first. */
const BY_TIME = new Set(['decade', 'year']);
const yearOf = collection => parseInt(collection.name, 10) || 0;

export function collectionFolders(collections) {
  const groups = new Map();
  for (const collection of collections || []) {
    if (!collection?.id) continue;
    const folder = folderOf(collection);
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push(collection);
  }
  return FOLDERS.filter(([id]) => groups.has(id)).map(([id, name]) => {
    const items = groups.get(id);
    if (BY_TIME.has(id)) items.sort((a, b) => yearOf(b) - yearOf(a));
    return { id, name, items: id === 'streaming' ? mergeStreaming(items) : items };
  });
}

export async function loadCollectionItems(api, collection) {
  const ids = collection.sourceCollectionIds || [collection.id];
  const lists = await Promise.all(ids.map(async id => {
    const response = await fetch(`${api}/collections/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error('Could not load collection');
    const data = await response.json();
    return data.items || [];
  }));
  return [...new Map(lists.flat().filter(item => item?.id != null).map(item => [String(item.id), item])).values()];
}
