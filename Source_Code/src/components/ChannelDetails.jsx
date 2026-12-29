import React, { useEffect, useState } from 'react';
import { holderOf } from '../utils/channelNumbers';
import ChannelNumber from './ChannelNumber';
import { FIELD, HELP, Line } from './LineupParts';

/** Channel Builder: the channel's name and number, how it looks in the guide, and the live stream it passes on. */

const PICTURE = { height: 40, maxWidth: 90, objectFit: 'contain' };
const FIELDS = ({ name = '', num = '', group = '', logo = '', splashUrl = '', epgChannelId = '', liveStreamId = '' }) =>
  ({ name, num, group, logo, splashUrl: splashUrl || '', epgChannelId: epgChannelId || '', liveStreamId: liveStreamId || '' });

/** onPick(stream) after a channel from Orion's IPTV list became a stream here. */
function IptvPicker({ call, streams, onPick, notify }) {
  const [channels, setChannels] = useState(null), [wish, setWish] = useState('');
  useEffect(() => { call('GET', '/api/iptv/channels').then(({ channels: all = [] }) => setChannels(all)).catch(() => setChannels([])); }, [call]);
  const pick = async ({ name, url, group = '', logo = '' }) => {
    try { onPick(streams.find(stream => stream.url === url) || await call('POST', '/api/sf/streams', { name, url, group, logo })); } catch (error) { notify(error.message, true); }
  };
  const words = wish.trim().toLowerCase(), found = (channels || []).filter(({ name, group }) => `${name} ${group || ''}`.toLowerCase().includes(words));
  return (
    <div style={{ display: 'grid', gap: 6, width: '100%', maxWidth: 520 }}>
      <input aria-label="Search your IPTV channels" placeholder="Search your IPTV channels" value={wish} onChange={event => setWish(event.target.value)} style={FIELD} />
      <div style={{ maxHeight: 220, overflowY: 'auto', display: 'grid', gap: 4 }}>
        {found.slice(0, 50).map(channel => <button key={channel.id} type="button" onClick={() => pick(channel)} style={{ ...FIELD, cursor: 'pointer', textAlign: 'left' }}>{channel.name} <span style={HELP}>{channel.group}</span></button>)}
        {channels && !found.length && <span style={HELP}>No channel has that name.</span>}
      </div>
    </div>
  );
}

/** channel: nothing for a new one. channels: all there are, null until they are known. kind: 'live' asks for the stream, 'week' leaves out what the week's own form asks. onSaved(channel). */
export default function ChannelDetails({ call, channel, kind, channels, onSaved, notify }) {
  const [form, setForm] = useState(() => FIELDS(channel || {}));
  const [streams, setStreams] = useState([]), [guide, setGuide] = useState([]);
  const [isPicking, setIsPicking] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => {
    call('GET', '/api/sf/streams').then(setStreams).catch(() => {});
    call('GET', '/api/sf/epg?enabledOnly=1').then(({ channels = [] }) => setGuide(channels)).catch(() => {});
  }, [call]);
  const set = some => setForm(now => ({ ...now, ...some })), isLive = kind === 'live', isWeek = kind === 'week';
  const field = (key, label, style) => <input aria-label={label} placeholder={label} value={form[key]} onChange={event => set({ [key]: event.target.value })} style={{ ...FIELD, ...style }} />;

  const save = async () => {
    setBusy(true);
    try {
      const { name, group, logo, splashUrl, epgChannelId, liveStreamId } = form;
      const shared = { logo, epgChannelId, splashUrl: splashUrl || null }, own = isWeek ? {} : { name: name.trim(), group, num: Number(form.num) || undefined, ...(isLive && { liveStreamId }) };
      const made = channel || await call('POST', '/api/sf/channels', { ...shared, ...own });
      const saved = await call('PUT', `/api/sf/channels/${made.id}`, { ...shared, ...own });
      notify(channel ? `${saved.name} is saved.` : `${saved.name} is channel ${saved.num}.`);
      onSaved(saved);
    } catch (error) { notify(error.message, true); }
    setBusy(false);
  };

  return (
    <>
      {!isWeek && (
        <Line label="Channel">{field('name', 'Name', { flex: 1, minWidth: 180 })}{field('group', 'Group', { width: 170 })}</Line>
      )}
      {!isWeek && (
        <Line label="Number" help="The next available one, one from the list, or type your own.">
          <ChannelNumber value={form.num} channels={channels} own={channel?.id} onChange={num => set({ num })} />
        </Line>
      )}
      {isLive && (
        <Line label="Live stream" help="From your IPTV channels, or a stream from the Live Streams tab.">
          <select aria-label="Live stream" value={form.liveStreamId} onChange={event => set({ liveStreamId: event.target.value })} style={{ ...FIELD, minWidth: 260 }}>
            <option value="">Choose a stream</option>
            {streams.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsPicking(!isPicking)}>From IPTV</button>
          {isPicking && <IptvPicker call={call} streams={streams} notify={notify} onPick={stream => { setStreams(now => (now.some(({ id }) => id === stream.id) ? now : [...now, stream])); set({ liveStreamId: stream.id }); setIsPicking(false); }} />}
        </Line>
      )}
      <Line label="Picture in the guide" help="The address of the channel's logo for the TV guide and the channel list.">
        {field('logo', 'https://…', { flex: 1, minWidth: 220 })}{form.logo && <img src={form.logo} alt="" style={PICTURE} />}
      </Line>
      <Line label="Splash screen" help="The picture people see while the channel starts.">
        {field('splashUrl', 'https://… (jpg, png, gif)', { flex: 1, minWidth: 220 })}{form.splashUrl && <img src={form.splashUrl} alt="" style={PICTURE} />}
      </Line>
      <Line label="TV guide" help="Only when the guide should come from an imported one.">
        <select aria-label="TV guide" value={form.epgChannelId} onChange={event => set({ epgChannelId: event.target.value })} style={{ ...FIELD, maxWidth: 360 }}>
          <option value="">Orion's own</option>
          {guide.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </Line>
      <button type="button" className="btn btn-primary" style={{ marginTop: 16 }} disabled={busy || (!isWeek && (!form.name.trim() || Boolean(form.num && holderOf(channels || [], form.num, channel?.id)))) || (isLive && !form.liveStreamId)} onClick={save}>{channel ? 'Save these' : 'Create the channel'}</button>
    </>
  );
}
