'use strict';
/** Who is in a title, for the Cast & Crew row: from the library, or else from the info file kept beside the media. */
const fsp = require('fs/promises');
const path = require('path');

const MOST = 24;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = text => String(text || '').replace(/<!\[CDATA\[|\]\]>/g, '')
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, number, hex, name) =>
    (number || hex ? String.fromCodePoint(parseInt(number || hex, hex ? 16 : 10)) : ENTITY[name] || whole)).trim();
const field = (xml, name) => plain(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i').exec(xml)?.[1]);

// The faces are drawn small: TMDB's 185-wide picture is enough and arrives sooner.
const smallPhoto = url => url.replace(/(image\.tmdb\.org\/t\/p\/)(?:original|h632|w\d+)\//, '$1w185/');

function peopleIn(nfo) {
  const cast = [...nfo.matchAll(/<actor>([\s\S]*?)<\/actor>/gi)].map(([, actor]) => {
    const image = field(actor, 'thumb');
    return { name: field(actor, 'name'), role: field(actor, 'role'), image: /^https?:\/\//.test(image) ? smallPhoto(image) : '' };
  });
  const directors = [...nfo.matchAll(/<director[^>]*>([\s\S]*?)<\/director>/gi)].map(([, name]) => ({ name: plain(name), role: 'Director', image: '' }));
  return { cast: cast.filter(person => person.name), directors: directors.filter(person => person.name) };
}

async function infoFile(item, isEpisode) {
  const folder = path.dirname(item.filePath), stem = path.basename(item.filePath, path.extname(item.filePath));
  const places = isEpisode ? [path.join(folder, 'tvshow.nfo'), path.join(path.dirname(folder), 'tvshow.nfo')]
    : [path.join(folder, `${stem}.nfo`), path.join(folder, 'movie.nfo')];
  for (const place of places) {
    const text = await fsp.readFile(place, 'utf8').catch(() => '');
    if (text) return text;
  }
  return '';
}

async function castAndCrew(item, isEpisode) {
  const listed = (Array.isArray(item.cast) ? item.cast : []).filter(Boolean)
    .map(person => (typeof person === 'string' ? { name: person, role: '', image: '' }
      : { name: person.name || '', role: person.character || '', image: person.image || '' })).filter(person => person.name);
  const director = [item.director].flat().filter(name => name && typeof name === 'string').map(name => ({ name, role: 'Director', image: '' }));
  if (listed.some(person => person.image)) return [...listed.slice(0, MOST), ...director];
  const { cast, directors } = item.filePath ? peopleIn(await infoFile(item, isEpisode)) : { cast: [], directors: [] };
  return [...(cast.length ? cast : listed).slice(0, MOST), ...(director.length ? director : directors)];
}

module.exports = { castAndCrew, peopleIn };
