'use strict';
/** What each viewer wants to watch later: movies by their id, shows as "show:<name>". Kept in one small file. */
const fsp = require('fs/promises');

const showKey = name => `show:${name}`;

class Watchlist {
  constructor({ file, log = () => {} }) {
    Object.assign(this, { file, log });
    this.lists = null;                  // user -> { key: when it was added }
    this.saving = Promise.resolve();
  }

  async load() {
    this.lists ??= await fsp.readFile(this.file, 'utf8').then(JSON.parse).catch(error => {
      if (error.code !== 'ENOENT') this.log(`not loaded: ${error.message}`);
      return {};
    });
    return this.lists;
  }

  /** The keys, the latest added first. */
  keys(user) {
    const list = this.lists?.[user] || {};
    return Object.keys(list).sort((a, b) => list[b] - list[a]);
  }

  has(user, key) { return Boolean(this.lists?.[user]?.[key]); }

  async set(user, key, wanted) {
    const lists = await this.load();
    lists[user] ??= {};
    if (wanted) lists[user][key] ??= Date.now();
    else delete lists[user][key];
    // One after the other, so that two at once cannot spoil the file.
    this.saving = this.saving.then(async () => {
      await fsp.writeFile(`${this.file}.part`, JSON.stringify(lists));
      await fsp.rename(`${this.file}.part`, this.file);
    }).catch(error => this.log(`not saved: ${error.message}`));
    return this.saving;
  }
}

module.exports = { Watchlist, showKey };
