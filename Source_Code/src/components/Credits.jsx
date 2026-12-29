import React from 'react';

/** Settings > About: whose information and software Orion uses. The wording and logo for TMDB are the ones TMDB asks for. */

const TMDB_LOGO = 'https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg';
const SOURCES = [
  ['OMDb', 'https://www.omdbapi.com'], ['TVmaze', 'https://www.tvmaze.com'], ['Fanart.tv', 'https://fanart.tv'], ['Last.fm', 'https://www.last.fm'], ['MusicBrainz', 'https://musicbrainz.org'], ['the Cover Art Archive', 'https://coverartarchive.org'], ['OpenSubtitles', 'https://www.opensubtitles.com'],
  ['Wikipedia', 'https://en.wikipedia.org'], ['Internet Archive', 'https://archive.org'],
];
const LICENSES = 'https://github.com/rpoltera/Orion/blob/main/THIRD_PARTY_LICENSES.md';

const Away = ({ to, children }) => <a href={to} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }}>{children}</a>;

export default function Credits() {
  return (
    <section style={{ marginTop: 28, fontSize: 13, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
      <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 12, color: 'var(--text-primary)' }}>Credits</h4>
      <Away to="https://www.themoviedb.org"><img src={TMDB_LOGO} alt="TMDB" style={{ height: 14, marginBottom: 8 }} /></Away>
      <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      <p style={{ marginTop: 10 }}>
        Information can also come from {SOURCES.map(([name, address], index) => (
          <React.Fragment key={name}>{index > 0 && (index === SOURCES.length - 1 ? ' and ' : ', ')}<Away to={address}>{name}</Away></React.Fragment>
        ))}. Text from Wikipedia is under CC BY-SA.
      </p>
      <p style={{ marginTop: 10 }}>Names and logos of networks, services and shows belong to their owners. Orion is not connected to them.</p>
      <p style={{ marginTop: 10 }}>Orion is built with other people's software: <Away to={LICENSES}>list and licenses</Away>.</p>
    </section>
  );
}
