'use strict';
/**
 * The name of a show, also for episodes filed under the name of a download ("www UIndex org Batwheels S03E05 Kitty Kong
 * 1080p ...", "Friends Season 8 (1080p BD x265 ...)"), so that a TV shows every series once, with all its seasons.
 */
const RELEASE = /\b(?:\d{3,4}p|web|webrip|web-?dl|bluray|x26[45]|h ?26[45]|hevc)\b/i;
const SITE = /^www[\s.]+\S+[\s.]+(?:com|org|net|to|me|cc|info)[\s.]+(?:-\s*)?/i;
const FROM_EPISODE = /\s+\(?(?:S\d{1,2}(?:\s?E\d+)?|Season\s+\d+)\b.*$/i;

const rawName = item => String(item?.seriesTitle || item?.showName || '').trim();
const squashed = name => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function cleaned(name) {
  const bare = name.replace(SITE, '');
  return (RELEASE.test(bare) ? bare.replace(FROM_EPISODE, '') : bare).trim() || name;
}

class SeriesNames {
  /** episodes: gives the library's list; its proper names are preferred ("Bob's Burgers" over "Bobs Burgers"). */
  constructor(episodes) { Object.assign(this, { episodes, size: -1, names: new Map() }); }

  of(item) {
    const raw = rawName(item);
    const list = this.episodes() || [];
    if (list.length !== this.size) this._learn(list);
    return this.names.get(raw) || cleaned(raw);
  }

  _learn(list) {
    const raw = [...new Set(list.map(rawName))], proper = new Map();
    for (const name of raw) if (cleaned(name) === name) proper.set(squashed(name), name);
    this.names = new Map(raw.map(name => [name, cleaned(name) === name ? name : proper.get(squashed(cleaned(name))) || cleaned(name)]));
    this.size = list.length;
  }
}

module.exports = { SeriesNames, cleaned };
