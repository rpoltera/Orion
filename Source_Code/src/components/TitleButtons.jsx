import React from 'react';
import { Info, Play } from 'lucide-react';

/** The buttons of a title on a banner, the same on every page. onOpen shows its page; onPlay starts a movie at once. */
export default function TitleButtons({ isShow, onOpen, onPlay }) {
  if (isShow) return <button className="btn btn-primary" onClick={onOpen}><Info size={16} /> View Show</button>;
  return (
    <>
      <button className="btn btn-primary" onClick={onPlay}><Play size={16} fill="white" /> Play</button>
      <button className="btn btn-secondary" onClick={onOpen}><Info size={16} /> View Movie</button>
    </>
  );
}
