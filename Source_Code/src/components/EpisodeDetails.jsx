import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import Banner, { BannerWords } from './Banner';
import SilentClip, { hasClip } from './SilentClip';
import { useTitleWords } from '../utils/useTitleWords';
import './Episodes.css';

const nothing = {};

/** What an episode, or a video of somebody's own library, is about, before it plays. list: the ones it stands among. */
export default function EpisodeDetails({ episode, list, onOpen, onClose }) {
  const { API, playMedia, playerOpen } = useApp();
  const isEpisode = (episode.type || episode.mediaType || 'tvShows') === 'tvShows', kind = isEpisode ? 'episode' : 'video';
  const words = useTitleWords(API, isEpisode ? { id: episode.id } : nothing);
  const start = useRef(null);
  const at = list.findIndex(({ id }) => id === episode.id), before = list[at - 1], after = at < 0 ? null : list[at + 1];

  useEffect(() => { start.current?.focus(); }, [episode.id]);
  useEffect(() => {
    if (playerOpen) return undefined;
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playerOpen, onClose]);

  return (
    <div className="episode-details" role="dialog" aria-modal="true" aria-label={isEpisode ? 'Episode' : 'Video'}>
      <Banner name={isEpisode ? 'Episode' : 'Video'} artwork={[words?.picture, episode.backdrop, episode.thumbnail]}
        head={<button type="button" className="btn btn-secondary episode-details__back" onClick={onClose}><ChevronLeft size={18} /> Back</button>}
        media={!playerOpen && hasClip(episode) && <SilentClip key={episode.id} video={episode} />}>
        <BannerWords cover={words?.cover || episode.thumbnail} title={words?.title || episode.seriesTitle || episode.title} subtitle={words?.subtitle}
          facts={words?.facts || episode.facts} rating={episode.contentRating} description={words?.story || episode.overview} people={words?.people}>
          <button ref={start} type="button" className="btn btn-primary" onClick={() => playMedia(isEpisode ? { ...episode, type: 'tvShows' } : episode)}><Play size={16} fill="white" /> Play</button>
          {before && <button type="button" className="btn btn-secondary" onClick={() => onOpen(before)}><ChevronLeft size={16} /> Previous {kind}</button>}
          {after && <button type="button" className="btn btn-secondary" onClick={() => onOpen(after)}>Next {kind} <ChevronRight size={16} /></button>}
        </BannerWords>
      </Banner>
    </div>
  );
}
