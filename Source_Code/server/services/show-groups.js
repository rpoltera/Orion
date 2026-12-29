'use strict';
/**
 * Which episodes belong to a show on the website. The website shows one card for a show that is in more than one folder,
 * so whoever is given that card is given the episodes of all of its folders.
 */
const QUALITY = /[\s.]+(?:(?:S\d{1,2}[\s.]+)?(?:\d{3,4}[pi]\b|UHD|SDR|HDR(?:10\+?)?|REMUX|PROPER|REPACK|EXTENDED|UNRATED|REMASTERED|DC)[\s\S]*|(?:WEB(?:Rip|DL|-DL)|BluRay|BDRip|DVDRip|HDTV|HDRip|AMZN|DSNP|NF|HMAX|MAX|ATVP|PCOK|iT)[\s\S]*)$/i;

/** A show's name without what a download adds: "American Dad S04 1080p WEBRip" is American Dad. */
function showNameFrom(name) { return name ? name.replace(QUALITY, '').trim() || name : name; }

/** The show an episode is filed under when it does not say so itself: the folder above its season's. */
function folderName(filePath) {
  const parts = String(filePath || '').replace(/\\/g, '/').split('/');
  for (let i = parts.length - 3; i >= 0; i--)
    if (parts[i] && !/^S\d+$/i.test(parts[i]) && !/Season/i.test(parts[i])) return parts[i].replace(/[._]/g, ' ').replace(/\s*\(?(19|20)\d{2}\)?\s*$/, '').replace(/\s+/g, ' ').trim();
  return '';
}

const idFrom = name => 'show_' + name.replace(/[^a-zA-Z0-9]/g, '_');
const nameOf = episode => showNameFrom(episode.seriesTitle || episode.showName || folderName(episode.filePath) || episode.title || 'Unknown Show');
/** The id the website gives the show of this episode. */
const showIdOf = episode => idFrom(nameOf(episode));
const likeness = name => name.toLowerCase().replace(/^(a|an|the|disney'?s?)\s+/i, '').replace(/[^a-z0-9]/g, '');

class ShowGroups {
  constructor(episodes) { Object.assign(this, { episodes, size: -1, groups: new Map() }); }

  /** Every id that is the same show as this one. */
  of(id) {
    const list = this.episodes() || [];
    if (list.length !== this.size) this._learn(list);
    return this.groups.get(id) || new Set([id]);
  }

  _learn(list) {
    const shows = new Map();
    for (const episode of list) {
      const name = nameOf(episode), id = idFrom(name);
      if (!shows.has(id)) shows.set(id, { name, films: new Map() });
      if (episode.tmdbId) { const { films } = shows.get(id); films.set(episode.tmdbId, (films.get(episode.tmdbId) || 0) + 1); }
    }
    this.groups = new Map([...shows.keys()].map(id => [id, new Set([id])]));
    const join = keyOf => {
      const first = new Map();
      for (const [id, show] of shows) {
        const key = keyOf(show); if (!key) continue;
        const known = first.get(key); if (!known) { first.set(key, id); continue; }
        const all = this.groups.get(known), mine = this.groups.get(id);
        if (all !== mine) for (const other of mine) { all.add(other); this.groups.set(other, all); }
      }
    };
    join(({ films }) => [...films].sort((a, b) => b[1] - a[1])[0]?.[0]);
    join(({ name }) => likeness(name));
    this.size = list.length;
  }
}

module.exports = { ShowGroups, showIdOf, showNameFrom };
