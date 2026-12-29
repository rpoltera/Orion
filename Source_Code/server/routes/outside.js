'use strict';
/** Settings > Outside Access and the last step of the first set-up: can Orion be reached from outside, and why not. */
const express = require('express');
const { adminOnly } = require('../auth');

module.exports = ({ outsideCheck }) => {
  const router = express.Router();

  router.get('/outside', adminOnly, (_, res) => res.json(outsideCheck.shown()));

  router.put('/outside', adminOnly, (req, res) => {
    try { outsideCheck.setAddress(req.body.address); res.json(outsideCheck.shown()); } catch (error) { res.status(400).json({ error: error.message }); }
  });

  router.post('/outside/check', adminOnly, async (_, res) => {
    try { res.json(await outsideCheck.check()); } catch (error) { res.status(500).json({ error: `The check did not work: ${error.message}` }); }
  });

  return router;
};
