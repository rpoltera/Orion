import React, { useMemo, useState } from 'react';
import { pictureUrl } from '../utils/pictureUrl';
import { similarTo } from '../utils/similar';
import './Suggested.css';

function Poster({ title, onOpen }) {
  const [broken, setBroken] = useState(false);
  const name = title.showName || title.title, rating = parseFloat(title.rating);
  return (
    <button type="button" className="suggested__title" onClick={() => onOpen(title)}>
      <span className="suggested__poster">
        {broken ? <b>{name}</b> : <img src={pictureUrl(title.thumbnail)} alt="" loading="lazy" onError={() => setBroken(true)} />}
        {rating > 0 && <i>★ {rating.toFixed(1)}</i>}
      </span>
      <span className="suggested__name">{name}</span>
    </button>
  );
}

/** More like this: on the page of a movie and of a show. */
export default function Suggested({ title, library, onOpen }) {
  const titles = useMemo(() => similarTo(title, library), [title, library]);
  if (!titles.length) return <p className="suggested__none">Nothing like it in the library yet.</p>;
  return (
    <>
      <div className="suggested__label">More like this · {(title.genres || []).slice(0, 3).join(', ')}</div>
      <div className="suggested">{titles.map(it => <Poster key={it.id} title={it} onOpen={onOpen} />)}</div>
    </>
  );
}
