/** The name of a channel without what lists add to it: "Bluey 24/7 (1080p) [Geo-blocked]" is "Bluey". */
export const channelName = name => {
  const short = String(name || '').split(/["|]/)[0].replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  return short || String(name || '');
};

const key = name => String(name || '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');

/** The shows of the library by name, to find the one that a channel is about. */
export const showsByName = shows => new Map(shows.map(show => [key(show.showName || show.seriesTitle || show.title), show]));
export const showNamed = (name, byName) => byName.get(key(name));
export const showOf = (channel, byName) => byName.get(key(channelName(channel.name).replace(/\b24\s*\/\s*7\b/g, ' ')));
