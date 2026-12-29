'use strict';
/**
 * Studio and network names from the info files (.nfo) beside the media.
 *
 * The Roku "Networks" lists used to open these files with blocking reads inside the request, up to four per title.
 * With the drives busy that stopped the whole server for over a minute, and the loop watchdog killed it (2026-12-27).
 *
 * Repository: names(filePath) answers from memory and never touches a disk. refresh() reads the folders in the
 * background, two at a time (Node has four file threads and playback needs them), and only the ones that changed since last time. The result is kept on disk, so a
 * restart starts with everything already known.
 */
const fsp = require('fs/promises');
const path = require('path');

const TAG = /<(?:studio|network|productioncompany)>\s*([^<]+?)\s*<\/(?:studio|network|productioncompany)>/gi;
const NONE = Object.freeze([]);

function namesIn(xml) {
  const names = [];
  for (const match of xml.matchAll(TAG)) {
    const name = match[1].trim();
    if (name && !names.some(known => known.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  return names;
}

class NfoNetworks {
  constructor({ file = null, parallel = 2, log = () => {} } = {}) {
    Object.assign(this, { file, parallel, log });
    this.folders = new Map();      // folder -> { mtime, files: { 'movie.nfo': [names] } }, only files that name one
    this.running = null;
  }

  /** The info files that describe one media file, nearest first. */
  static sources(filePath) {
    const folder = path.dirname(filePath);
    const stem = path.basename(filePath, path.extname(filePath));
    return [[folder, `${stem}.nfo`], [folder, 'movie.nfo'], [folder, 'tvshow.nfo'], [path.dirname(folder), 'tvshow.nfo']];
  }

  /** Names known for a media file. Memory only. */
  names(filePath) {
    if (!filePath) return NONE;
    const found = [];
    for (const [folder, name] of NfoNetworks.sources(filePath)) {
      const names = this.folders.get(folder)?.files[name];
      if (names) found.push(...names);
    }
    return found;
  }

  async load() {
    if (!this.file) return;
    try { this.folders = new Map(JSON.parse(await fsp.readFile(this.file, 'utf8'))); }
    catch (error) { if (error.code !== 'ENOENT') this.log(`info-file names not loaded: ${error.message}`); }
  }

  async save() {
    if (!this.file) return;
    const temp = `${this.file}.tmp`;
    await fsp.writeFile(temp, JSON.stringify([...this.folders]));
    await fsp.rename(temp, this.file);
  }

  /** Brings the folders of these media files up to date. One run at a time; a second caller shares it. */
  refresh(filePaths) {
    if (!this.running) this.running = this._refresh(filePaths).finally(() => { this.running = null; });
    return this.running;
  }

  async _refresh(filePaths) {
    const wanted = new Set();
    for (const filePath of filePaths) {
      if (filePath) for (const [folder] of NfoNetworks.sources(filePath)) wanted.add(folder);
    }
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
      const files = {};
      for (const name of await fsp.readdir(folder)) {
        if (!name.endsWith('.nfo')) continue;
        const names = namesIn(await fsp.readFile(path.join(folder, name), 'utf8').catch(() => ''));
        if (names.length) files[name] = names;
      }
      this.folders.set(folder, { mtime, files });
      return true;
    } catch (error) {
      return error.code === 'ENOENT' && this.folders.delete(folder);   // busy or unreadable: keep what is known
    }
  }
}

module.exports = { NfoNetworks, namesIn };
