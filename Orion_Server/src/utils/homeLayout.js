const DEFAULT_HOME_SECTIONS = [
  { id: 'continueWatching',       label: '⏯ Continue Watching' },
  { id: 'holidayCollections',     label: 'Seasonal Collections' },
  { id: 'recentMovies',           label: '🎬 Recent Movies' },
  { id: 'tvSeries',               label: '📺 TV Series' },
  { id: 'collections',            label: '📚 Collections' },
  { id: 'music',                  label: '🎵 Music' },
  { id: 'musicVideos',            label: '🎞 Music Videos' },
  { id: 'recentlyReleasedMovies', label: '🆕 Recently Released Movies' },
  { id: 'newEpisodes',            label: '📡 Recently Added Episodes' },
  { id: 'recommendedMovies',      label: '⭐ Recommended Movies' },
  { id: 'recommendedShows',       label: '📺 Recommended Shows' },
];

export function normalizeHomeLayout(layout) {
  const remaining = new Map(DEFAULT_HOME_SECTIONS.map(section => [section.id, section]));
  const ordered = [];
  for (const saved of Array.isArray(layout) ? layout : []) {
    const section = remaining.get(saved?.id);
    if (!section) continue;
    ordered.push({ ...section, visible: saved.visible !== false });
    remaining.delete(section.id);
  }
  const seasonal = remaining.get('holidayCollections');
  if (seasonal && ordered.length) {
    const continueIndex = ordered.findIndex(section => section.id === 'continueWatching');
    ordered.splice(continueIndex + 1, 0, { ...seasonal, visible: true });
    remaining.delete(seasonal.id);
  }
  return ordered.concat([...remaining.values()].map(section => ({ ...section, visible: true })));
}
