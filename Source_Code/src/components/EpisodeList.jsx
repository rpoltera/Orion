import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { pictureUrl } from '../utils/pictureUrl';
import { useSeasonWords } from '../utils/useTitleWords';
import { useTitleMenu } from './TitleMenu';
import './Episodes.css';

function Still({ address }) {
  const [broken, setBroken] = useState(null);
  return address && broken !== address
    ? <img src={address} alt="" loading="lazy" onError={() => setBroken(address)} /> : <span className="episode-row__empty" />;
}

/** The episodes of a season. A click tells what one is about; its round button starts it at once. */
export default function EpisodeList({ show, season, episodes, onOpen, onPlay }) {
  const { API } = useApp();
  const titleMenu = useTitleMenu();
  const known = useSeasonWords(API, show, season);
  return (
    <ul className="episode-list">
      {episodes.map(episode => {
        const words = known?.[episode.id];
        const name = words?.name || episode.episodeTitle || episode.title || episode.fileName;
        return (
          <li key={episode.id} className="episode-row" {...titleMenu({ title: name, onPlay: () => onPlay(episode), onOpen: () => onOpen(episode) })}>
            <button type="button" className="episode-row__open" onClick={() => onOpen(episode)}>
              <Still address={pictureUrl(words?.picture || episode.thumbnail)} />
              <span>
                <strong>{episode.episode ? `${episode.episode}. ` : ''}{name}</strong>
                {words?.length && <small>{words.length}</small>}
                {words?.story && <span className="episode-row__story">{words.story}</span>}
              </span>
            </button>
            <button type="button" className="episode-row__play" aria-label={`Play ${name}`} title="Play" onClick={() => onPlay(episode)}><Play size={16} fill="currentColor" /></button>
          </li>
        );
      })}
    </ul>
  );
}
