'use strict';
/** Keeps who watched what across restarts. db.watchHistory itself lives in memory only. */
const fsp = require('fs/promises');

class WatchHistory {
  constructor({ db, file, wait = 5000, log = () => {} }) { Object.assign(this, { db, file, wait, log, timer: null }); }

  /** What happened since the start wins over the file. */
  async load() {
    try {
      const saved = JSON.parse(await fsp.readFile(this.file, 'utf8')), now = this.db.watchHistory || {};
      this.db.watchHistory = Object.fromEntries([...new Set([...Object.keys(saved), ...Object.keys(now)])]
        .map(user => [user, { ...saved[user], ...now[user] }]));
    } catch (error) { if (error.code !== 'ENOENT') this.log(`not loaded: ${error.message}`); }
  }

  changed() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.save(); }, this.wait);
  }

  async save() {
    const temp = `${this.file}.tmp`;
    try { await fsp.writeFile(temp, JSON.stringify(this.db.watchHistory || {})); await fsp.rename(temp, this.file); }
    catch (error) { this.log(`not saved: ${error.message}`); }
  }
}

module.exports = { WatchHistory };
