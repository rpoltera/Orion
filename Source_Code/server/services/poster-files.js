'use strict';
/**
 * Posters beside the media, under the names other media programs know, too: poster.jpg and fanart.jpg in a title's own
 * folder, "<file>-poster.jpg" where several titles share one. What lies there already is used and never replaced.
 */
const fsp = require('fs/promises');
const path = require('path');
const { FolderArtwork } = require('./folder-artwork');

const PICTURE = /\.(jpe?g|png|webp)$/i;
const MOST_BYTES = 20 * 1024 * 1024;
const isJpeg = bytes => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
const addressOf = file => `/api/localimage?path=${encodeURIComponent(file)}`;

class PosterFiles {
  /** wanted() says whether pictures are saved; roots() are the library folders, which belong to no title. */
  constructor({ db, wanted = () => false, roots = () => [], get = url => fetch(url, { signal: AbortSignal.timeout(20000) }), log = console.log }) {
    Object.assign(this, { db, wanted, roots, get, log });
  }

  /** Where the pictures of a title belong: { folder, own, stem }. A show's lie above its seasons. */
  placeOf(type, item) {
    const folders = FolderArtwork.foldersOf(item.filePath), folder = folders[folders.length - 1];
    const stem = path.basename(item.filePath, path.extname(item.filePath));
    const isRoot = this.roots(type).some(root => path.resolve(root) === path.resolve(folder));
    const shared = type === 'movies' && (this.db.movies || []).some(other => other.filePath !== item.filePath && other.title !== item.title && path.dirname(other.filePath || '') === folder);
    return { folder, own: !isRoot && !shared, stem };
  }

  /** What lies there already, as addresses: { poster, fanart }. */
  async known(type, item) {
    const { folder, own, stem } = this.placeOf(type, item);
    const names = (await fsp.readdir(folder).catch(() => [])).filter(name => PICTURE.test(name));
    const find = kind => names.find(name => path.parse(name).name.toLowerCase() === `${stem}-${kind}`.toLowerCase()) || (own && names.find(name => path.parse(name).name.toLowerCase() === kind));
    const at = name => (name ? addressOf(path.join(folder, name)) : null);
    return { poster: at(find('poster')), fanart: at(find('fanart')) };
  }

  /** Saves a picture and answers with its address here, or null when it stays where it is. */
  async save(type, item, kind, url) {
    if (!this.wanted() || !url) return null;
    const { folder, own, stem } = this.placeOf(type, item);
    if (type !== 'movies' && !own) return null;
    const file = path.join(folder, own ? `${kind}.jpg` : `${stem}-${kind}.jpg`);
    try {
      const response = await this.get(url);
      if (!response.ok) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!isJpeg(bytes) || bytes.length > MOST_BYTES) return null;
      await fsp.writeFile(file, bytes, { flag: 'wx' });                      // never over a picture that is there
      return addressOf(file);
    } catch (error) {
      if (error.code === 'EEXIST') return addressOf(file);
      this.log(`[Posters] not saved beside ${path.basename(folder)}: ${error.code || error.message}`);
      return null;
    }
  }
}

module.exports = { PosterFiles };
