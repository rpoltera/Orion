import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { pictureUrl } from '../utils/pictureUrl';
import { episodeLine, nameOnly, times } from '../utils/programWords';
import { useOnNow } from '../utils/useOnNow';
import { useProgramOn } from '../utils/useProgramOn';
import { useTitleWords } from '../utils/useTitleWords';
import './PlayingNow.css';

/** One layout for all of them: the cover, and beside it the title, the episode, the facts and the story. */
function Words({ cover, title, subtitle, facts = [], story }) {
  const [broken, setBroken] = useState(null);
  const picture = pictureUrl(cover);
  return (
    <div className="playing-now">
      {picture && broken !== picture && <img src={picture} alt="" onError={() => setBroken(picture)} />}
      <div>
        <strong>{title}</strong>
        {subtitle && <div>{subtitle}</div>}
        {facts.length > 0 && <div className="playing-now__facts">{facts.join(' · ')}</div>}
        {story && <p>{story}</p>}
      </div>
    </div>
  );
}

function BuiltChannel({ API, item }) {
  const program = useProgramOn(API, item.channelId);
  return program && <Words cover={program.icon || item.logo} title={nameOnly(program)} subtitle={episodeLine(program)} facts={[times(program)].filter(Boolean)} story={program.desc} />;
}

function Stream({ API, item }) {
  const { program } = useOnNow(API, item);
  return program && <Words cover={program.cover || item.logo} title={program.title} subtitle={program.episode} facts={[times(program)].filter(Boolean)} story={program.description} />;
}

function LibraryTitle({ API, item }) {
  const words = useTitleWords(API, { id: item.id });
  return words && <Words {...words} />;
}

const ABOUT = ['movies', 'movie', 'tvShows', 'custom'];

/** What is playing, in the player: a channel shows its program, a movie or an episode shows itself. */
export default function PlayingNow({ item }) {
  const { API } = useApp();
  if (!item || item.isExtra) return null;
  if (item.channelId) return <BuiltChannel API={API} item={item} />;
  if (item.url && !item.filePath) return <Stream API={API} item={item} />;
  return ABOUT.includes(item.type) && item.id ? <LibraryTitle API={API} item={item} /> : null;
}
