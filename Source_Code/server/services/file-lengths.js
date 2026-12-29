'use strict';
/** How long video files really are, in seconds: measured once and remembered until the file changes. */
const fsp = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');

const AT_ONCE = 6;

const measure = file => new Promise(resolve => execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
  { timeout: 15000 }, (error, out) => resolve(error ? 0 : Math.round(Number(out) * 10) / 10 || 0)));

class FileLengths {
  constructor({ store, look = measure }) { Object.assign(this, { store, look }); this.known = {}; }

  async load() {
    this.known = await fsp.readFile(this.store, 'utf8').then(JSON.parse).catch(() => ({}));
    return this;
  }

  /** Seconds, 0 when the file is not there, or undefined while it has not been measured. */
  of(file) { return this.known[file]?.seconds; }

  /** Measures the files that are new or changed. Answers how many there were. */
  async learn(files) {
    const waiting = [...new Set(files)];
    let learned = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let file = waiting.pop(); file; file = waiting.pop()) {
        const size = await fsp.stat(file).then(found => found.size, () => 0);
        if (this.known[file]?.size === size) continue;
        const seconds = size && await this.look(file);
        if (size && !seconds) continue;
        this.known[file] = { size, seconds };
        learned += 1;
      }
    }));
    if (learned) await this.save();
    return learned;
  }

  async save() {
    await fsp.mkdir(path.dirname(this.store), { recursive: true });
    await fsp.writeFile(`${this.store}.part`, JSON.stringify(this.known));
    await fsp.rename(`${this.store}.part`, this.store);
  }
}

module.exports = { FileLengths };
