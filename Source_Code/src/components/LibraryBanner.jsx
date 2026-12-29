import React, { useMemo } from 'react';
import { Play } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import Banner, { BannerWords } from './Banner';
import SilentClip, { hasClip } from './SilentClip';

const itself = item => item;

/**
 * The banner of a library without trailers: one of its titles, another one at each visit, with a silent clip.
 * clipOf(item): the video that goes with a title. Titles that have one come before those with only a picture.
 */
export default function LibraryBanner({ name, items, head, onPlay, clipOf = itself }) {
  const { covered } = useApp();
  const luck = useMemo(() => Math.random(), []);
  const featured = useMemo(() => {
    const pictured = items.filter(item => item.thumbnail), moving = pictured.filter(item => hasClip(clipOf(item)));
    const pool = moving.length ? moving : pictured;
    return pool[Math.floor(luck * pool.length)] || items[0];
  }, [items, luck, clipOf]);
  const clip = featured && clipOf(featured);
  return (
    <Banner name={name} head={head} artwork={[featured?.backdrop, featured?.artistImage, featured?.thumbnail]}
      media={!covered && hasClip(clip) && <SilentClip key={clip.filePath} video={clip} />}>
      {featured && (
        <BannerWords cover={featured.thumbnail} title={featured.title} subtitle={featured.artist} facts={[featured.year, featured.album]} description={featured.overview}>
          <button className="btn btn-primary" onClick={() => onPlay(featured)}><Play size={16} fill="white" /> Play</button>
        </BannerWords>
      )}
    </Banner>
  );
}
