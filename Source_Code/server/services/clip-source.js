'use strict';
/**
 * Where Orion gets clips that are not in the library: nowhere, unless a source is installed next to this file as
 * clip-downloads.js. Without one, titles that have no trailer show scenes from their own video.
 */
const fs = require('fs');
const path = require('path');

const INSTALLED = path.join(__dirname, 'clip-downloads.js');

/** Answers what the apps ask for, with nothing. */
const NO_SOURCE = {
  open({ router }) {
    router.get('/home-trailer/:movieId', (req, res) => res.json({ url: null }));
    router.post('/tv-trailers/download-all', (req, res) => res.json({ ok: true, status: 'no clip source' }));
    return { find: async () => null, addressOf: () => null };
  },
  streamOf: async () => null,
};

module.exports = fs.existsSync(INSTALLED) ? require(INSTALLED) : NO_SOURCE;
