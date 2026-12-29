import React, { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { pictureUrl } from '../utils/pictureUrl';
import './Browse.css';

/** A card that leads to titles. picture: wide, of one of them. logo: { src, bg, color } of a company instead. Without either, its name in large letters. */
export function BrowseTile({ name, count, picture, logo, onClick }) {
  const [failed, setFailed] = useState(null);
  const wanted = logo ? logo.src : pictureUrl(picture) || picture;
  const shown = wanted && wanted !== failed ? wanted : null;
  const colors = logo ? { background: shown ? '#fff' : logo.bg || '#1a1a1a', color: logo.color || '#fff' } : undefined;
  return (
    <button type="button" className="media-card media-card--landscape browse-tile" title={name} onClick={onClick}>
      <span className={`browse-tile__stage${logo ? ' is-logo' : ''}`} style={colors}>
        {shown ? <img src={shown} alt="" loading="lazy" onError={() => setFailed(wanted)} /> : <span className="browse-tile__letters">{name}</span>}
      </span>
      <span className="browse-tile__bar"><strong>{name}</strong>{count && <small>{count}</small>}</span>
    </button>
  );
}

export function BrowseGrid({ children }) {
  return <div className="landscape-card-grid browse-grid">{children}</div>;
}

/** What is open, with the way back. */
export function BrowseHead({ name, count, back = 'Back', onBack, children }) {
  return (
    <div className="browse-head">
      {onBack && <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}><ChevronLeft size={16} /> {back}</button>}
      <h2>{name}</h2>
      {count && <span>{count}</span>}
      {children && <div className="browse-head__actions">{children}</div>}
    </div>
  );
}

/** The titles of what is open: cards, a sign that they are on their way, or a word that there are none. */
export function BrowseTitles({ items, loading, empty = 'Nothing here yet.', renderItem }) {
  if (loading) return <div className="browse-wait" role="status" aria-label="Loading" />;
  if (!items.length) return <div className="empty-state"><p>{empty}</p></div>;
  return <BrowseGrid>{items.map(renderItem)}</BrowseGrid>;
}

export const counted = (number, one, many = `${one}s`) => `${Number(number || 0).toLocaleString()} ${number === 1 ? one : many}`;
