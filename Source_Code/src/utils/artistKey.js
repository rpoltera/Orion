// Filenames frequently spell the same artist with different punctuation or
// Unicode characters (*NSYNC/#NSYNC, 98° with invisible variants, AC/DC).
// Use the normalized value only as the grouping key; keep a real name to show.
export const musicVideoArtistKey = (artist) => {
  const value = String(artist || 'Unknown Artist').trim()
    .replace(/[°ºª]/g, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return value || 'unknownartist';
};
