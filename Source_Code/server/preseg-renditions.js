// The sizes a ready-made copy can be made in, and where each size is kept.
// Every size is a Rendition with the same shape, so the queue and the workers in
// preseg-service.js treat them alike. The playout engine reads the two lists:
//   854x480   preseg.json     by library id, copies sit beside the show
//   1280x720  preseg720.json  by file path, copies sit in one folder
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SAVE_DELAY_MS = 2000;

// A JSON list on disk with one write at a time. A change made during a write
// causes another write after it, so the file always catches up.
class SavedList {
  constructor(file) {
    this.file = file;
    this.items = {};
    this._timer = null;
    this._writing = false;
    this._changed = false;
  }

  load() {
    try { this.items = JSON.parse(fs.readFileSync(this.file, 'utf8')); }
    catch (e) {
      this.items = {};
      if (e.code !== 'ENOENT') {   // keep a list that cannot be read, for repair, and start again
        console.error('[List] ' + path.basename(this.file) + ' cannot be read: ' + e.message);
        fs.renameSync(this.file, this.file + '.unreadable');
      }
    }
    return this.items;
  }

  save() {
    this._changed = true;
    if (this._timer || this._writing) return;
    this._timer = setTimeout(() => this._write(), SAVE_DELAY_MS);
  }

  async _write() {
    this._timer = null;
    this._writing = true;
    this._changed = false;
    try {
      await fs.promises.writeFile(this.file + '.tmp', JSON.stringify(this.items));
      await fs.promises.rename(this.file + '.tmp', this.file);
    } catch (e) {
      console.error('[List] could not save ' + path.basename(this.file) + ':', e.message);
      this._changed = true;
    }
    this._writing = false;
    if (this._changed) this.save();
  }

  flushSync() {
    clearTimeout(this._timer);
    this._timer = null;
    try {
      fs.writeFileSync(this.file + '.exit', JSON.stringify(this.items));
      fs.renameSync(this.file + '.exit', this.file);
    } catch (e) { console.error('[List] could not save ' + path.basename(this.file) + ':', e.message); }
  }
}

const hasPlaylist = dir => !!dir && fs.existsSync(path.join(dir, 'index.m3u8'));

class Rendition {
  constructor({ name, fmt, frame, list }) {
    Object.assign(this, { name, fmt, frame, list });
  }

  // Merge fields into the record of one job.
  note(job, fields) {
    this.set(job.mediaId, { ...(this.entry(job.mediaId) || {}), filePath: job.filePath, ...fields });
  }

  noteBuilt(job, hlsDir) {
    const { error, failedAt, ...rest } = this.entry(job.mediaId) || {};
    this.set(job.mediaId, { ...rest, filePath: job.filePath, status: 'done', doneAt: Date.now(), hlsDir, fmt: this.fmt });
  }
}

class StandardRendition extends Rendition {
  // Folders under centralPaths cannot hold their own copies (music video folders
  // are not writable, and their scanner would list the pieces as videos).
  constructor(options) {
    super({ name: '480p', fmt: 'channel-480p-v1', frame: { width: 854, height: 480, maxrate: '4M', bufsize: '8M' }, ...options });
    this.centralDir = options.centralDir;
    this.centralPaths = options.centralPaths;
  }

  entry(mediaId) { return this.list.items[mediaId]; }
  entries() { return Object.entries(this.list.items); }
  set(mediaId, entry) { this.list.items[mediaId] = entry; this.list.save(); }
  tempName(job) { return job.mediaId; }

  folder(job) {
    return this.centralPaths.some(part => job.filePath.includes(part))
      ? path.join(this.centralDir, job.mediaId)
      : path.join(path.dirname(job.filePath), '.hls', job.mediaId);
  }

  isBuilt(job) {
    const cur = this.entry(job.mediaId);
    return !!cur && cur.status === 'done' && cur.fmt === this.fmt && hasPlaylist(cur.hlsDir);
  }
}

class HdRendition extends Rendition {
  constructor(options) {
    super({ name: '720p', fmt: 'channel-720p-v1', frame: { width: 1280, height: 720, maxrate: '5M', bufsize: '10M' }, ...options });
    this.dir = options.dir;
    this.jobs = new Map();   // waiting, building and failed; the saved list holds finished copies only
  }

  entry(mediaId) { return this.jobs.get(mediaId); }
  entries() { return [...this.jobs]; }
  set(mediaId, entry) { this.jobs.set(mediaId, entry); }
  tempName(job) { return job.mediaId + '-720p'; }

  folder(job) {
    return path.join(this.dir, crypto.createHash('md5').update(job.filePath).digest('hex'));
  }

  isBuilt(job) {
    const saved = this.list.items[job.filePath];
    return !!saved && saved.fmt === this.fmt && hasPlaylist(saved.hlsDir);
  }

  // Drop the notes about items that are no longer planned.
  forgetOthers(planned) {
    for (const [mediaId, { status }] of this.entries()) {
      if (!planned.has(mediaId) && status !== 'processing') this.jobs.delete(mediaId);
    }
  }

  noteBuilt(job, hlsDir) {
    super.noteBuilt(job, hlsDir);
    this.list.items[job.filePath] = { hlsDir, doneAt: Date.now(), fmt: this.fmt };
    this.list.save();
  }
}

module.exports = { SavedList, StandardRendition, HdRendition };
