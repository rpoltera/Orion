'use strict';
/** Settings > Updates, the notice in the menu of the server's pages, and what the apps ask about themselves. */
const express = require('express');
const { adminOnly } = require('../auth');

module.exports = ({ updates }) => {
  const router = express.Router();

  router.get('/apps/newest', (_, res) => res.json(updates.apps));               // for every app

  router.get('/updates', adminOnly, async (_, res) => res.json(await updates.shown()));

  router.post('/updates/check', adminOnly, async (_, res) => {
    try { await updates.check(); res.json(await updates.shown()); } catch (error) { res.status(502).json({ error: `Orion could not ask GitHub: ${error.message}` }); }
  });

  return router;
};
