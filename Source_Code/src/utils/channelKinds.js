/** What a channel of the owner's own can play. One table for the whole Channel Builder: first the way that wins when a channel has more than one. */

const some = list => Array.isArray(list) && list.length > 0;

/** is(channel): it plays this way now. body: which editor changes it. */
export const KINDS = [
  { id: 'live', label: 'A live stream', help: 'Another channel or camera, passed on as it is.', is: ({ liveStreamId }) => Boolean(liveStreamId) },
  { id: 'week', label: 'A week of shows', help: 'Its own shows for every day and hour, like a real network: Saturday morning cartoons, prime time, movies at night.', is: ({ lineup }) => Boolean(lineup) },
  { id: 'turns', label: 'Shows in turn', help: 'Your picked shows one after another, all day. Any show can have a fixed time.', is: ({ seriesSchedule, timeBlocks }) => some(seriesSchedule?.showTitles) || some(timeBlocks) },
  { id: 'series', label: 'One show', help: 'One show around the clock, a season for each day.', is: ({ seriesSchedule }) => some(seriesSchedule?.episodes) },
  { id: 'queue', label: 'My own list', help: 'Exactly the episodes and movies you pick, in your order.', is: ({ playout }) => some(playout) },
  { id: 'library', label: 'A whole library', help: 'Everything in one library, over and over.', is: ({ libraryLoop }) => Boolean(libraryLoop?.libraryId) },
  { id: 'collection', label: 'Networks and genres', help: 'Everything from the networks or genres you pick.', is: ({ genreLoops, genreLoop }) => some(genreLoops) || Boolean(genreLoop?.genre) },
];
/** Not a way to play but a way to fill: the AI goes through a real TV guide, and what it makes is a list. */
export const AI = { id: 'ai', label: 'Follow a TV guide', makes: 'queue' };

export const kindOf = channel => KINDS.find(({ is }) => is(channel))?.id || null;

/** A channel that plays nothing yet. */
const NOTHING = { liveStreamId: null, lineup: null, seriesSchedule: null, timeBlocks: [], playout: [], libraryLoop: null, genreLoop: null, genreLoops: [] };

const isChange = (method, address, id) => (method === 'PUT' && address.startsWith(`/api/sf/channels/${id}`))
  || (method === 'POST' && (address === '/api/sf/ai/apply-schedule' || address.startsWith(`/api/sf/channels/${id}/programming/`)));

/**
 * The call an editor uses for a channel that played something else until now: before its first change the owner is asked,
 * and the old way is taken off, because it would win over the new one.
 */
export function switching(call, channel, kind, agree) {
  const now = kindOf(channel);
  if (!now || now === kind) return call;
  let switched = null;
  const change = async () => {
    if (!agree(`${channel.name} plays something else now: ${KINDS.find(({ id }) => id === now).label.toLowerCase()}. Replace it?`)) throw new Error('Nothing was changed.');
    await call('PUT', `/api/sf/channels/${channel.id}`, NOTHING);
  };
  return async (method, address, ...rest) => {
    if (isChange(method, address, channel.id)) {
      switched ||= change();
      try { await switched; } catch (error) { switched = null; throw error; }
    }
    return call(method, address, ...rest);
  };
}
