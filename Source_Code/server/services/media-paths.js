'use strict';
/** The one place that decides which files a player may ask for by path. */
const path = require('path');

const STREAM_EXTS = ['.m3u8', '.m4s', '.vtt'];

/**
 * @param {object} options
 * @param {() => string[]} options.roots  folders that may hold media, asked every time because libraries change
 * @param {string[]} options.extensions   file kinds Orion can play
 */
function createMediaPaths({ roots, extensions }) {
  const playable = new Set([...extensions, ...STREAM_EXTS]);

  function isPlayable(filePath) {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || filePath.includes('\0')) return false;
    const resolved = path.resolve(filePath);                 // no way out through ".." or "//"
    if (!playable.has(path.extname(resolved).toLowerCase())) return false;
    return roots().some(root => {
      const within = path.relative(root, resolved);
      return Boolean(within) && within !== '..' && !within.startsWith('..' + path.sep) && !path.isAbsolute(within);
    });
  }

  return { isPlayable };
}

module.exports = { createMediaPaths };
