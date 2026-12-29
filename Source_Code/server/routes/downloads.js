'use strict';
const express = require('express');

/** What people take along (/downloads, their own only) and who may (/download-rules, for admins). */
module.exports = function downloadsRoutes({ downloads, userOf }) {
  const router = express.Router();
  const answer = work => async (req, res) => { try { res.set('Cache-Control', 'no-store').json(await work(req)); } catch (error) { res.status(400).json({ error: error.message }); } };
  const signedIn = (req, res, next) => { req.person = userOf(req); return req.person ? next() : res.status(401).json({ error: 'Sign in first', code: 'NO_AUTH' }); };
  const deviceOf = req => String(req.get('x-orion-device') || '').slice(0, 80);
  const mine = work => [signedIn, answer(req => { work(req); return downloads.mine(req.person, deviceOf(req)); })];

  router.get('/downloads', ...mine(() => {}));
  router.post('/downloads', ...mine(req => downloads.add(req.person, { id: req.body?.id, device: deviceOf(req), deviceName: req.body?.deviceName })));
  router.put('/downloads/:id', ...mine(req => downloads.got(req.person, req.params.id)));
  router.delete('/downloads/:id', ...mine(req => downloads.remove(req.person, req.params.id)));
  router.get('/downloads/:id/file', signedIn, (req, res) => {
    try { res.sendFile(downloads.copyOf(req.person, req.params.id), { headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' }, dotfiles: 'allow' }, error => { if (error && !res.headersSent) res.status(404).end(); }); }
    catch (error) { res.status(404).json({ error: error.message }); }
  });

  const all = work => answer(req => { work(req); return downloads.overview(); });
  router.get('/download-rules', all(() => {}));
  router.put('/download-rules/:person', all(req => downloads.setRule(req.params.person, req.body || {})));
  router.delete('/download-rules/titles/:id', all(req => downloads.remove(null, req.params.id)));
  return router;
};
