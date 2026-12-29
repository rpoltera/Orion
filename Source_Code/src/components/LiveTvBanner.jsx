import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import usePageVisible from '../hooks/usePageVisible';
import Banner, { BannerWords, LibraryHead } from './Banner';
import NowBar from './NowBar';
import { channelName, showNamed, showOf, showsByName } from '../utils/channelShow';
import { times } from '../utils/programWords';
import { useOnNow } from '../utils/useOnNow';
import { useSettled } from '../utils/useSettled';
import './LiveTvBanner.css';

const TRIES = 5;                          // channels that may fail before the banner stays without a video
const PATIENCE = 45000;                   // some link services take half a minute
const OFTEN_SILENT = /geo-blocked|not 24\/7|radio/i;

const CLOSED = 'This address was switched off, so there is nothing to play here.';

/** Channels to begin with, in chance order. Those about a show of the library come first: they have a picture and a story. */
function firstChannels(channels, shows) {
  const likely = channels.filter(({ name, group }) => !OFTEN_SILENT.test(`${name} ${group}`));
  const mixed = likely.map(channel => ({ channel, place: (showOf(channel, shows) ? 0 : channel.logo ? 1 : 2) + Math.random() }));
  return mixed.sort((a, b) => a.place - b.place).slice(0, TRIES).map(({ channel }) => channel);
}

/** Channels that surely have a show on, or an empty list when the server knows of none. null: not answered yet. */
function useOnAir(API) {
  const [ids, setIds] = useState(null);
  useEffect(() => {
    let current = true;
    fetch(`${API}/iptv/on-now`).then(r => (r.ok ? r.json() : null)).catch(() => null).then(found => { if (current) setIds(found?.channels || []); });
    return () => { current = false; };
  }, [API]);
  return ids;
}

/** The channel itself, silent. Leaving it closes the stream. */
function LivePicture({ address, onFailed }) {
  const video = useRef(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const player = video.current;
    player.src = address;
    player.play().catch(() => {});
    return () => { player.removeAttribute('src'); player.load(); };
  }, [address]);
  useEffect(() => {
    if (playing) return;
    const timer = setTimeout(onFailed, PATIENCE);
    return () => clearTimeout(timer);
  }, [playing, onFailed]);
  return <video ref={video} className={playing ? 'is-playing' : ''} muted autoPlay playsInline aria-hidden="true"
    onPlaying={() => setPlaying(true)} onError={() => { if (video.current?.getAttribute('src')) onFailed(); }} onEnded={onFailed} />;
}

/** The banner of the IPTV streams: the channel under the pointer, or one to begin with. */
export default function LiveTvBanner({ count, pointed }) {
  const { API, iptvChannels, library, covered, playMedia } = useApp();
  const shows = useMemo(() => showsByName(library.tvShows || []), [library.tvShows]);
  const onAir = useOnAir(API);
  const first = useMemo(() => {
    if (!onAir) return [];
    const known = onAir.map(id => iptvChannels.find(channel => channel.id === id)).filter(Boolean);
    return known.length ? known : firstChannels(iptvChannels, shows);
  }, [onAir, iptvChannels, shows]);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(null);
  const visible = usePageVisible();
  const chosen = useSettled(pointed);
  const channel = chosen || first[Math.min(attempt, first.length - 1)];
  const { program, closed } = useOnNow(API, channel);
  const onFailed = useCallback(() => { setFailed(channel?.id); if (!chosen) setAttempt(number => number + 1); }, [channel, chosen]);

  const head = <LibraryHead title="IPTV Streams" count={count} />;
  if (!channel) return <Banner name="IPTV Streams" head={head} />;
  const show = program ? showNamed(program.title, shows) : showOf(channel, shows), name = channelName(channel.name);
  const title = program?.title || show?.showName || show?.title || name;
  const plays = visible && !covered && !closed && failed !== channel.id;
  return (
    <Banner name="IPTV Streams" head={head} artwork={[show?.backdrop, program?.picture, show?.thumbnail, program?.cover]}
      media={plays && <LivePicture key={channel.id} address={`${API}/stream/live/proxy?preview=1&url=${encodeURIComponent(`iptv:${channel.id}`)}`} onFailed={onFailed} />}>
      <BannerWords cover={show?.thumbnail || program?.cover} logo={channel.logo} label={title !== name ? name : null} title={title} subtitle={program?.episode}
        facts={[times(program), channel.group !== 'Undefined' && channel.group]} description={closed ? CLOSED : program?.description || show?.overview}>
        {!closed && <button type="button" className="btn btn-primary" onClick={() => playMedia({ ...channel, title: channel.name, filePath: null })}><Play size={16} fill="white" /> Watch</button>}
        {program && <NowBar start={program.start} end={program.end} />}
      </BannerWords>
    </Banner>
  );
}
