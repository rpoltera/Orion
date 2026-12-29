'use strict';
const fs = require('fs');
const path = require('path');

/** A small JSON file only Orion may read, written in one go so a crash never leaves half of it. */
class KeptFile {
  constructor(file, empty) { Object.assign(this, { file, empty }); }

  read() {
    try { return { ...this.empty, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; }
    catch (error) { if (error.code === 'ENOENT') return { ...this.empty }; throw error; }          // a damaged file must not look like an empty one
  }

  write(value) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.part`, JSON.stringify(value), { mode: 0o600 });
    fs.renameSync(`${this.file}.part`, this.file);
  }
}

module.exports = { KeptFile };
