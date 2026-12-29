'use strict';
const express = require('express');

/** Watch times: every player may ask about itself; the rules are for admins. */
module.exports = function watchTimesRoutes({ watchTimes, userOf }) {
  const router = express.Router();
  const adminOnly = (req, res, next) => (userOf(req)?.role === 'admin' ? next() : res.status(403).json({ error: 'Only an admin can do this', code: 'ADMIN_ONLY' }));
  const answer = (res, worked) => (worked ? res.json({ ok: true, ...watchTimes.shown() }) : res.status(404).json({ error: 'Not found' }));

  router.get('/watch-time', (req, res) => res.set('Cache-Control', 'no-store').json({
    ...watchTimes.state(req.device || watchTimes.find(watchTimes.constructor.traits(req)), userOf(req)), pin: watchTimes.needsPin(userOf(req)),
  }));
  router.post('/watch-time/pin', (req, res) => {
    const user = userOf(req);
    const wrong = watchTimes.needsPin(user) ? watchTimes.checkPin(user, req.body?.pin) : '';
    return wrong ? res.status(403).json({ error: wrong, code: 'WRONG_PIN' }) : res.json({ ok: true });
  });

  router.get('/watch-times', adminOnly, (_, res) => res.json(watchTimes.shown()));
  router.put('/watch-times/rules', adminOnly, (req, res) => {
    try { watchTimes.saveRule(req.body || {}); answer(res, true); } catch (error) { res.status(400).json({ error: error.message }); }
  });
  router.put('/watch-times/pin', adminOnly, (req, res) => {
    try { watchTimes.setPin(String(req.body?.pin || '')); answer(res, true); } catch (error) { res.status(400).json({ error: error.message }); }
  });
  router.delete('/watch-times/rules/:id', adminOnly, (req, res) => { watchTimes.removeRule(req.params.id); answer(res, true); });
  router.put('/watch-times/devices/:id', adminOnly, (req, res) => answer(res, watchTimes.nameDevice(req.params.id, req.body?.name)));
  router.post('/watch-times/devices/:id/pass', adminOnly, (req, res) => answer(res, watchTimes.letPlay(req.params.id, req.body?.minutes)));
  return router;
};
