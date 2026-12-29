'use strict';
/**
 * An episode's own name and story. Orion's list often carries only the show's: they are in the info file beside the
 * episode, and the name is usually in the file's name as well.
 */
const fsp = require('fs/promises');
const path = require('path');

const CODE = /\bS\d{1,3}E\d{1,3}(?:[-\s]*E\d{1,3})*\b/i;
const RELEASE = /[\s.[(-]*\b(?:WEB(?:[ .-]?(?:DL|Rip))?|Blu-?Ray|BDRip|HDTV|SDTV|DVD(?:Rip)?|REMUX|\d{3,4}p)\b.*$/i;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const plain = text => text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(x?)([\da-f]+);/gi, (_, hex, code) => String.fromCodePoint(parseInt(code, hex ? 16 : 10)))
  .replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name]).trim();

const tag = (xml, name) => plain(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i').exec(xml)?.[1] || '');

function nameInFile(filePath) {
  const stem = path.basename(filePath, path.extname(filePath));
  const code = CODE.exec(stem);
  return code ? stem.slice(code.index + code[0].length).replace(RELEASE, '').replace(/^[\s.-]+|[\s.-]+$/g, '') : '';
}

/** Shows numbered differently elsewhere have info files about another episode; the file's own name is the right one. */
function sameName(a, b) {
  const [x, y] = [a, b].map(name => name.toLowerCase().normalize('NFKD').replace(/&/g, 'and').replace(/[^a-z\d]/g, ''));
  return !x || !y || x.includes(y) || y.includes(x);
}

async function episodeInfo(filePath) {
  const nfo = path.join(path.dirname(filePath), `${path.basename(filePath, path.extname(filePath))}.nfo`);
  const xml = await fsp.readFile(nfo, 'utf8').catch(() => '');
  const [title, fromFile] = [tag(xml, 'title'), nameInFile(filePath)];
  if (title && fromFile && !sameName(title, fromFile)) return { name: fromFile, plot: '', runtime: 0 };
  return { name: title || fromFile, plot: tag(xml, 'plot'), runtime: Number(tag(xml, 'runtime')) || 0 };
}

module.exports = { episodeInfo, nameInFile, sameName };
