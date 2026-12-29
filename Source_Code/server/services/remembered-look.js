'use strict';
/**
 * Something about a video file that takes a while to work out: looked for once, one file at a time, and remembered
 * until the file changes. Kept as { <file>: { stamp, <field>: answer } }.
 */
const fsp = require('fs/promises');
const path = require('path');

class RememberedLook {
  /** look(file, extra) works it out. field is the answer's name in the store. */
  constructor({ store, field, look }) {
    Object.assign(this, { store, field, look });
    this.looking = new Map();           // file -> the look under way
    this.line = Promise.resolve();
  }

  async remembered() {
    this.known ??= fsp.readFile(this.store, 'utf8').then(JSON.parse).catch(() => ({}));
    return this.known;
  }

  async of(file, extra) {
    const known = await this.remembered();
    const { size, mtimeMs } = await fsp.stat(file);
    const stamp = `${size}-${Math.round(mtimeMs)}`;
    if (known[file]?.stamp === stamp) return known[file][this.field];
    if (!this.looking.has(file)) {
      const look = this.line.then(() => this.look(file, extra)).then(async answer => {
        if (answer === undefined) return null;          // nothing learned: look again another time
        known[file] = { stamp, [this.field]: answer };
        await this.save(known);
        return answer;
      }).finally(() => this.looking.delete(file));
      this.line = look.catch(() => {});
      this.looking.set(file, look);
    }
    return this.looking.get(file);
  }

  /** The same, or null when it takes longer than the viewer would wait; the look goes on for next time. */
  async soon(file, patience, extra) {
    let timer;
    const late = new Promise(done => { timer = setTimeout(done, patience, null); });
    const answer = await Promise.race([this.of(file, extra).catch(() => null), late]);
    clearTimeout(timer);
    return answer;
  }

  async save(known) {
    await fsp.mkdir(path.dirname(this.store), { recursive: true });
    await fsp.writeFile(`${this.store}.part`, JSON.stringify(known));
    await fsp.rename(`${this.store}.part`, this.store);
  }
}

module.exports = { RememberedLook };
