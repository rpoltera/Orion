'use strict';
// The one place new files become library items: used by the nightly scan and
// by the folder watcher.
const fs = require('fs');
const path = require('path');
const { cleanTitle, extractYear, extractShowName, getQualityScore } = require('./scanner');

// Trailers, samples, extras and the converter's 8-bit copies are not titles.
const EXTRA_FILE = /(^trailer[-_. ])|([-_. ](trailer|sample)\.[^.]+$)|([(\[]sample[)\]]\.[^.]+$)|(\.8bit\.[^.]+$)/i;
const EXTRA_FOLDER = /^(extras?|featurettes?|trailers?|samples?([,&+ ].*)?|behind the scenes|deleted scenes|interviews)$/i;

const isExtra = file => EXTRA_FILE.test(path.basename(file)) || EXTRA_FOLDER.test(path.basename(path.dirname(file)));

const squash = text => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** What a file is, from its name: two files with the same answer are the same title. */
function identity(type, file) {
  const name = path.basename(file);
  if (type === 'movies') return `${squash(cleanTitle(name))}|${extractYear(name)}`;
  const episode = name.match(/s(\d{1,3})\s*e(\d{1,4})/i);
  return episode ? `${squash(extractShowName(file))}|${+episode[1]}x${+episode[2]}` : file;
}

/** Old merges can list another episode as a "version", so only a true copy may stand in. */
function isCopyOf(type, main, other) {
  if (identity(type, main) === identity(type, other)) return true;
  // A movie's own folder: the lost file sat beside the copy or in a folder under it.
  return type === 'movies' && (path.dirname(main) + path.sep).startsWith(path.dirname(other) + path.sep);
}

/** Every file the library already holds, including alternate versions. */
function knownPaths(items) {
  const paths = new Set();
  for (const item of items || []) {
    paths.add(item.filePath);
    for (const version of item.versions || []) paths.add(version.filePath);
  }
  return paths;
}

const versionOf = ({ filePath, fileName, size, id }) => ({ filePath, fileName, size, id, quality: getQualityScore(fileName) });

// A renamed or upgraded file: keep the item (and its id) and point it at the new file.
function repoint(item, found) {
  const { filePath, fileName, size, ext } = found;
  Object.assign(item, { filePath, fileName, size, ext, versions: [versionOf({ ...found, id: item.id })] });
}

function createLibraryAdder({ db, saveDB, queueMetadata, exists = fs.existsSync, settleDates = () => {}, onAdded = () => {} }) {
  return {
    known: type => knownPaths(db[type]),
    // The file an item plays was deleted but another copy of it remains: play that one.
    heal(type, files) {
      if (!files.length) return 0;
      const present = new Set(files);
      let healed = 0;
      for (const item of db[type] || []) {
        const other = (item.versions || []).find(v =>
          v.filePath !== item.filePath && present.has(v.filePath) && !isExtra(v.filePath)
          && isCopyOf(type, item.filePath, v.filePath));
        if (!other || exists(item.filePath)) continue;
        const { filePath, fileName, size } = other;
        Object.assign(item, { filePath, fileName, size });
        healed++;
      }
      if (healed) { saveDB(true, type); onAdded(type, []); }
      return healed;
    },
    add(type, scanned) {
      const known = knownPaths(db[type]);
      const held = new Map((db[type] || []).map(item => [identity(type, item.filePath), item]));
      const fresh = new Map();
      let repointed = 0;

      for (const found of scanned) {
        if (known.has(found.filePath) || isExtra(found.filePath)) continue;
        const key = identity(type, found.filePath);
        const current = held.get(key);
        if (current) {
          if (!exists(current.filePath)) { repoint(current, found); repointed++; }
          continue; // already in the library
        }
        const twin = fresh.get(key);
        if (!twin) fresh.set(key, { ...found, versions: [versionOf(found)] });
        else {
          const versions = [...twin.versions, versionOf(found)];
          fresh.set(key, { ...(found.size > twin.size ? found : twin), versions });
        }
      }

      const added = [...fresh.values()];
      settleDates(type, added); // one that was here before keeps its first date
      if (!added.length && !repointed) return added;
      db[type] = [...(db[type] || []), ...added];
      saveDB(true, type);
      if (added.length) queueMetadata(added, type);
      onAdded(type, added);
      return added;
    },
  };
}

module.exports = { createLibraryAdder, identity, isExtra, knownPaths };
