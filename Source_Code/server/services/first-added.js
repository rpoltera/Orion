'use strict';
// When each movie first came into the library. A movie that is downloaded again, moved or replaced by a better copy
// keeps the date it first arrived, so Recent Movies shows only what is really new.
const fs = require('fs');
const path = require('path');
const { identity } = require('./library-adder');

const asFolder = file => path.basename(path.dirname(file)).replace(/\./g, ' ');
const hasYear = key => /\|\d{4}$/.test(key) && !key.startsWith('|');

/** The names a movie file goes by: its own, and its folder's. Without a year two movies could share a name. */
function namesOf(file) {
  return [...new Set([identity('movies', file), identity('movies', `${asFolder(file)}.mkv`)])].filter(hasYear);
}

function createFirstAdded({ file, fsp = fs, log = console }) {
  let dates = null;

  function load() {
    if (dates) return dates;
    try { dates = new Map(Object.entries(JSON.parse(fsp.readFileSync(file, 'utf8')))); }
    catch (e) {
      if (e.code !== 'ENOENT') throw e;       // an unreadable record is never replaced by an empty one
      dates = new Map();
    }
    return dates;
  }

  function save() {
    fsp.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(dates)));
    fsp.renameSync(`${file}.tmp`, file);
  }

  return {
    /** Gives every movie the date it first arrived, and remembers the ones not seen before. Returns how many changed. */
    settle(movies) {
      try {
        const known = load();
        let learned = 0, corrected = 0;
        for (const movie of movies || []) {
          if (!movie.filePath || !movie.addedAt) continue;
          const names = namesOf(movie.filePath);
          const first = names.map(name => known.get(name)).filter(Boolean).concat(movie.addedAt).sort()[0];
          for (const name of names) if (known.get(name) !== first) { known.set(name, first); learned++; }
          if (movie.addedAt !== first) { movie.addedAt = first; corrected++; }
        }
        if (learned) save();
        return corrected;
      } catch (e) {
        log.error('[FirstAdded] dates left as they are:', e.message);
        return 0;
      }
    },
  };
}

module.exports = { createFirstAdded, namesOf };
