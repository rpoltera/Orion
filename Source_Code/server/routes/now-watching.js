'use strict';
const express = require('express');

/** Who is watching, and stopping one of them; for admins. */
module.exports = function nowWatchingRoutes({ nowWatching, watchTimes, userOf, people }) {
  const router = express.Router();
  const adminOnly = (req, res, next) => (userOf(req)?.role === 'admin' ? next() : res.status(403).json({ error: 'Only an admin can do this', code: 'ADMIN_ONLY' }));

  router.get('/now-watching', adminOnly, (_, res) => res.set('Cache-Control', 'no-store').json(nowWatching.list(people())));
  router.post('/now-watching/:id/stop', adminOnly, (req, res) => (watchTimes.stop(req.params.id) ? res.json({ ok: true, ...nowWatching.list(people()) }) : res.status(404).json({ error: 'That device is not there any more' })));
  return router;
};
