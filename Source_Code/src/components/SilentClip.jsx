import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';

const CLIP_START = 20;             // seconds: past the opening titles
const PLAYS_AS_IT_IS = /\.(mp4|m4v)$/i;

/** Whether a file can be shown without the server converting it. */
export const hasClip = item => PLAYS_AS_IT_IS.test(item?.filePath || '');

/** The video itself, silent, over the picture of a banner. */
export default function SilentClip({ video }) {
  const { API } = useApp();
  const [playing, setPlaying] = useState(false);
  return (
    <video className={playing ? 'is-playing' : ''} muted autoPlay loop playsInline aria-hidden="true"
      src={`${API}/stream?preview=1&path=${encodeURIComponent(video.filePath)}#t=${CLIP_START}`} onPlaying={() => setPlaying(true)} />
  );
}
