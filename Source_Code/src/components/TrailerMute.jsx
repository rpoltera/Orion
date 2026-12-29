import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { setTrailerSound, useTrailerSound } from '../utils/trailerSound';
import './TrailerMute.css';

/** The one button for the sound of trailers, the same on every page. small: only the speaker, for the little previews. */
export default function TrailerMute({ small = false }) {
  const sound = useTrailerSound();
  const words = sound ? 'Mute Trailer' : 'Enable Trailer Sound', Icon = sound ? Volume2 : VolumeX;
  return (
    <button type="button" className={small ? 'orion-trailer-mute' : 'btn btn-secondary'} aria-pressed={!sound} {...(small && { 'aria-label': words, title: words })}
      onClick={event => { event.stopPropagation(); setTrailerSound(!sound); }}>
      <Icon size={16} />{!small && ` ${words}`}
    </button>
  );
}
