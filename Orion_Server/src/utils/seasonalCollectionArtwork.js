const HOLIDAYS = [
  'new-year', 'valentine', 'easter', 'independence-day', 'halloween', 'thanksgiving', 'christmas',
];

const HOLIDAY_COVERS = new Map(HOLIDAYS.flatMap(holiday => [
  [`holiday-${holiday}-movies`, holiday],
  [`holiday-${holiday}-tvShows`, holiday === 'thanksgiving' ? 'thanksgiving-tv' : holiday],
]));

const artworkUrl = name => `${process.env.PUBLIC_URL || ''}/seasonal-art/${name}.webp`;

export function seasonalCollectionArtwork(id) {
  const cover = HOLIDAY_COVERS.get(id);
  return cover ? artworkUrl(cover) : null;
}

export const defaultSeasonalArtwork = artworkUrl('seasonal');
