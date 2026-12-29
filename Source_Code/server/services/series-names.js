'use strict';
/**
 * The name of a show, also for episodes filed under the name of a download ("www UIndex org Batwheels S03E05 Kitty Kong
 * 1080p ...", "Friends Season 8 (1080p BD x265 ...)"), so that every series is there once, with all its seasons.
 */
const RELEASE = /\b(?:\d{3,4}p|web|webrip|web-?dl|bluray|x26[45]|h ?26[45]|hevc)\b/i;
const SITE = /^www[\s.]+\S+[\s.]+(?:com|org|net|to|me|cc|info)[\s.]+(?:-\s*)?/i;
const FROM_EPISODE = /\s+\(?(?:S\d{1,2}(?:\s?E\d+)?|Season\s+\d+)\b.*$/i;

const LOOSE = /^(?:tv|tv shows?|shows|series|television)$/i;        // the folder of all shows: the file lies in none of its own
const EPISODE_FILE = /^(.+?)[\s.\-_]+S\d{1,2}[\s.]?E\d/i;

/** What the file's own name says for one that lies loose between the shows. */
function fromFile(item) {
  const found = String(item?.fileName || '').match(EPISODE_FILE);
  return found ? found[1].replace(/[._]/g, ' ').replace(/\s+/g, ' ').trim() : '';
}

function rawName(item) {
  const name = String(item?.seriesTitle || item?.showName || '').trim();
  return (LOOSE.test(name) && fromFile(item)) || name;
}
const squashed = name => name.toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]/gu, '');

function cleaned(name) {
  const bare = name.replace(SITE, '');
  return (RELEASE.test(bare) ? bare.replace(FROM_EPISODE, '') : bare).trim() || name;
}

/** The spelling most episodes have, for each name that differs only in signs or capitals. */
function commonSpellings(counts) {
  const best = new Map();
  for (const [name, episodes] of counts) {
    if (cleaned(name) !== name) continue;
    const key = squashed(name), known = best.get(key);
    if (!known || episodes > known.episodes) best.set(key, { name, episodes });
  }
  return best;
}

class SeriesNames {
  /** episodes: gives the library's list; its proper names are preferred ("Bob's Burgers" over "Bobs Burgers"). */
  constructor(episodes) { Object.assign(this, { episodes, size: -1, names: new Map(), spellings: new Map() }); }

  of(item) {
    const raw = rawName(item);
    const list = this.episodes() || [];
    if (list.length !== this.size) this._learn(list);
    return this.names.get(raw) || this._proper(raw);
  }

  /** Files episodes under the proper name of their show. Returns how many changed. */
  settle(items) {
    let changed = 0;
    for (const item of items || []) {
      const field = item.seriesTitle ? 'seriesTitle' : 'showName', name = rawName(item) && this.of(item);
      if (!name || name === item[field]) continue;
      item[field] = name;
      changed++;
    }
    return changed;
  }

  _proper(raw) { return this.spellings.get(squashed(cleaned(raw)))?.name || cleaned(raw); }

  _learn(list) {
    const counts = new Map();
    for (const item of list) counts.set(rawName(item), (counts.get(rawName(item)) || 0) + 1);
    this.spellings = commonSpellings(counts);
    this.names = new Map([...counts.keys()].map(name => [name, this._proper(name)]));
    this.size = list.length;
  }
}

module.exports = { SeriesNames, cleaned };
