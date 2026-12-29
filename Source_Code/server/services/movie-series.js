'use strict';
/** Which series a movie belongs to ("Shrek Collection"), from the info file kept beside it. */
const fsp = require('fs/promises');
const path = require('path');

const AT_ONCE = 6;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = text => String(text || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&(\w+);/g, (whole, name) => ENTITY[name] || whole).replace(/\s+/g, ' ').trim();

/** <set><name>Shrek Collection</name></set>, or the older <set>Shrek Collection</set>. */
function seriesIn(nfo) {
  const [, set = ''] = /<set\b[^>]*>([\s\S]*?)<\/set>/i.exec(nfo) || [];
  return plain(/<name>([\s\S]*?)<\/name>/i.exec(set)?.[1] ?? (set.includes('<overview') ? '' : set));
}

async function seriesOf({ filePath }) {
  const folder = path.dirname(filePath), stem = path.basename(filePath, path.extname(filePath));
  for (const name of [`${stem}.nfo`, 'movie.nfo']) {
    const nfo = await fsp.readFile(path.join(folder, name), 'utf8').catch(() => '');
    if (nfo) return seriesIn(nfo);
  }
  return '';
}

/** Gives every movie without a series the one its info file names. */
async function fillSeries(movies) {
  const open = movies.filter(movie => movie.filePath && !movie.collection && !movie.tmdbCollection);
  const work = async () => { for (let movie = open.pop(); movie; movie = open.pop()) { const name = await seriesOf(movie); if (name) movie.collection = name; } };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
}

module.exports = { fillSeries, seriesIn };
