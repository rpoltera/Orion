// ORION_MUSIC_QUEUE_V1
export function buildPlaybackQueue(item, suppliedQueue = [], music = []) {
  const isMusic = item.type === 'music' || item.mediaType === 'music' ||
    music.some(track => track.id === item.id);
  const catalog = new Map(music.map(track => [track.id, track]));
  const hydrate = track => {
    if (!isMusic) return track;
    const saved = catalog.get(track.id) || {};
    return { ...saved, ...track, type: 'music', thumbnail: track.thumbnail || saved.thumbnail || null };
  };
  const source = suppliedQueue.length ? suppliedQueue : isMusic && music.length ? music : [item];
  const seen = new Set();
  const queue = source.filter(track => {
    if (!track || seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  }).map(hydrate);
  let index = queue.findIndex(track => track.id === item.id);
  if (index < 0) {
    queue.unshift(hydrate(item));
    index = 0;
  } else {
    queue[index] = hydrate({ ...queue[index], ...item });
  }
  return { queue, index };
}
