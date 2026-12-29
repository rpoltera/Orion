'use strict';
const express = require('express');

/** The owner's Radarr and Sonarr for requests. Admins only, by the user rules. */
module.exports = function requestLinkRoutes({ links }) {
  const router = express.Router();
  const answer = work => async (req, res) => { try { res.set('Cache-Control', 'no-store').json(await work(req)); } catch (error) { res.status(400).json({ error: error.message }); } };
  router.get('/request-links', answer(() => links.settings()));
  router.put('/request-links', answer(req => links.save(req.body || {})));
  router.post('/request-links/choices', answer(req => links.choices(String(req.body?.type || ''), req.body)));
  return router;
};
