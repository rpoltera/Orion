'use strict';
/**
 * Posters lying beside the media, for the Roku's cards.
 *
 * The cards used to look for them with blocking reads inside the request, one folder per title. After a restart that
 * stopped the whole server for over a minute when Movies was opened, and the loop watchdog killed it (2026-12-27).
 *
 * Repository: find(filePath) answers from memory and never touches a disk. refresh() reads the folders in the
 * background, two at a time (Node has four file threads and playback needs them), and only the ones that changed. The
 * result is kept on disk, so a restart starts with everything already known. locate() is for the one picture being sent.
 */
const fsp = require('fs/promises');
const path = require('path');

const IMAGE = /\.(?:jpe?g|png|webp)$/i;
const TYPES = ['.jpg', '.jpeg', '.png', '.webp'];
const all = stem => TYPES.map(type => stem + type);

/** File names to look for in a folder, best first. */
function wantedNames(folder, stem) {
  const folderName = path.basename(folder);
  return [
    ...all(stem), ...all('poster'), ...all('folder'), ...all(folderName),
    `${stem}-poster.jpg`, `${folderName}-poster.jpg`, ...all('cover'),
    'movie.jpg', 'movie.png', 'tvshow.jpg', 'tvshow.png', ...all('fanart'),
  ].map(name => name.toLowerCase());
}

const entryOf = (mtime, names) => ({ mtime, names, byLower: new Map(names.map(name => [name.toLowerCase(), name])) });

class FolderArtwork {
  constructor({ file = null, parallel = 2, log = () => {} } = {}) {
    Object.assign(this, { file, parallel, log });
    this.folders = new Map();
    this.running = null;
  }

  /** Folders that can hold a media file's picture: its own, and the show's when it lies in a season folder. */
  static foldersOf(filePath) {
    if (!filePath) return [];
    const own = path.dirname(filePath);
    return /season|series|disc|^s\d+/i.test(path.basename(own)) ? [own, path.dirname(own)] : [own];
  }

  /** The picture known for a media file, or ''. Memory only. */
  find(filePath) {
    const folders = FolderArtwork.foldersOf(filePath).filter(folder => this.folders.get(folder)?.names.length);
    if (!folders.length) return '';
    const stem = path.basename(filePath, path.extname(filePath));
    for (const folder of folders) {
      const { byLower } = this.folders.get(folder);
      for (const name of wantedNames(folder, stem)) if (byLower.has(name)) return path.join(folder, byLower.get(name));
    }
    return '';
  }

  /** The title drawn as a logo, or ''. Memory only. */
  findLogo(filePath) {
    for (const folder of FolderArtwork.foldersOf(filePath)) {
      const names = this.folders.get(folder)?.byLower;
      const logo = ['clearlogo.png', 'logo.png', `${path.basename(filePath, path.extname(filePath)).toLowerCase()}-clearlogo.png`]
        .map(name => names?.get(name)).find(Boolean);
      if (logo) return path.join(folder, logo);
    }
    return '';
  }

  /** The same, reading folders not known yet. */
  async locate(filePath) {
    for (const folder of FolderArtwork.foldersOf(filePath)) if (!this.folders.has(folder)) await this._readFolder(folder);
    return this.find(filePath);
  }

  async load() {
    if (!this.file) return;
    try {
      const saved = JSON.parse(await fsp.readFile(this.file, 'utf8'));
      this.folders = new Map(saved.map(([folder, mtime, names]) => [folder, entryOf(mtime, names)]));
    } catch (error) { if (error.code !== 'ENOENT') this.log(`pictures not loaded: ${error.message}`); }
  }

  async save() {
    if (!this.file) return;
    const temp = `${this.file}.tmp`;
    await fsp.writeFile(temp, JSON.stringify([...this.folders].map(([folder, { mtime, names }]) => [folder, mtime, names])));
    await fsp.rename(temp, this.file);
  }

  /** Brings the folders of these media files up to date. One run at a time; a second caller shares it. */
  refresh(filePaths) {
    if (!this.running) this.running = this._refresh(filePaths).finally(() => { this.running = null; });
    return this.running;
  }

  async _refresh(filePaths) {
    const wanted = new Set(filePaths.flatMap(FolderArtwork.foldersOf));
    let changed = 0;
    for (const folder of this.folders.keys()) if (!wanted.has(folder)) { this.folders.delete(folder); changed++; }
    const queue = wanted.values();
    const worker = async () => { for (const folder of queue) if (await this._readFolder(folder)) changed++; };
    await Promise.all(Array.from({ length: this.parallel }, worker));
    if (changed) await this.save();
    return { folders: wanted.size, changed };
  }

  /** True if the folder was new or different. */
  async _readFolder(folder) {
    try {
      const mtime = (await fsp.stat(folder)).mtimeMs;
      if (this.folders.get(folder)?.mtime === mtime) return false;
      this.folders.set(folder, entryOf(mtime, (await fsp.readdir(folder)).filter(name => IMAGE.test(name))));
      return true;
    } catch (error) {
      return error.code === 'ENOENT' && this.folders.delete(folder);   // busy or unreadable: keep what is known
    }
  }
}

module.exports = { FolderArtwork };
