import React, { useEffect, useState } from 'react';
import { artColor, QUIET_COLOR } from '../utils/artColor';
import { pictureUrl } from '../utils/pictureUrl';
import './Banner.css';

/** The style that paints a page in the colour of its picture. */
export function useArtColor(picture) {
  const [color, setColor] = useState(QUIET_COLOR);
  useEffect(() => {
    if (!picture) return;
    let current = true;
    artColor(picture).then(found => { if (current) setColor(found); });
    return () => { current = false; };
  }, [picture]);
  return { '--art-color': color };
}

/** The picture at the upper right; `children` is the video that plays over it. A picture that will not load gives way to the next. */
export function BannerStage({ artwork, children }) {
  const [broken, setBroken] = useState([]);
  const picture = artwork.find(address => !broken.includes(address));
  return (
    <div className="orion-banner__stage">
      {picture && <img key={picture} src={picture} alt="" onError={() => setBroken(list => [...list, picture])} />}
      {children}
    </div>
  );
}

/** The cover of a title, like the front of its DVD case, else the logo of its channel. One that will not load gives way to the next and leaves no gap. */
function Cover({ cover, logo }) {
  const [broken, setBroken] = useState([]);
  const choices = [[cover, 'orion-banner__cover'], [logo, 'orion-banner__cover is-logo']].map(([address, look]) => ({ picture: pictureUrl(address), look }));
  const found = choices.find(({ picture }) => picture && !broken.includes(picture));
  return found ? <img key={found.picture} className={found.look} src={found.picture} alt="" onError={() => setBroken(list => [...list, found.picture])} /> : null;
}

/** What a banner says: { cover, logo (of the channel, when there is no cover), label, title, subtitle, facts, rating, description, people }, with the buttons as children. */
export function BannerWords({ cover, logo, label, title, subtitle, facts = [], rating, description, people = [], children }) {
  const known = facts.filter(Boolean);
  return (
    <div className="orion-banner__words">
      <Cover key={`${cover} ${logo}`} cover={cover} logo={logo} />
      {label && <div className="orion-banner__label">{label}</div>}
      <h2>{title}</h2>
      {subtitle && <div className="orion-banner__subtitle">{subtitle}</div>}
      {(known.length > 0 || rating) && (
        <div className="orion-banner__facts">
          {known.map((fact, index) => <span key={index}>{fact}</span>)}
          {rating && <span className="is-boxed">{rating}</span>}
        </div>
      )}
      {description && <p>{description}</p>}
      {people.length > 0 && <div className="orion-banner__people">{people.join(', ')}</div>}
      {children && <div className="orion-banner__actions">{children}</div>}
    </div>
  );
}

/** head: what stands above the words. media: the video over the picture. */
export default function Banner({ name, artwork = [], head, media, children }) {
  const pictures = artwork.map(pictureUrl).filter(Boolean);
  return (
    <section className="orion-banner" aria-label={name} style={useArtColor(pictures[0])}>
      <BannerStage artwork={pictures}>{media}</BannerStage>
      {head}
      {children}
    </section>
  );
}

/** The name of a library with its tabs: [{ id, label }], and its buttons as children. */
export function LibraryHead({ title, count, tabs = [], tab, onTab, children }) {
  return (
    <div className="orion-library-head">
      <div className="orion-library-head__name"><h1>{title}</h1><span>{count}</span></div>
      {tabs.length > 0 && (
        <nav className="orion-library-head__tabs" aria-label={`${title} sections`}>
          {tabs.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => onTab(id)}>{label}</button>
          ))}
        </nav>
      )}
      {children && <div className="orion-library-head__actions">{children}</div>}
    </div>
  );
}
