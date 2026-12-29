'use strict';
const express = require('express');

/** The AI helper of the search bar: GET /helper says whether there is one, POST /helper { words } asks it. */
module.exports = function helperRoutes({ helper, ai, userOf }) {
  const router = express.Router();
  const signedIn = (req, res, next) => { req.person = userOf(req); return req.person ? next() : res.status(401).json({ error: 'Sign in first', code: 'NO_AUTH' }); };
  router.get('/helper', signedIn, (_, res) => res.json({ ready: ai.isSetUp() }));
  router.post('/helper', signedIn, async (req, res) => {
    if (!ai.isSetUp()) return res.status(400).json({ error: 'No AI is set up.' });
    try { res.set('Cache-Control', 'no-store').json(await helper.help(req.body?.words, req.person)); }
    catch (error) { console.warn('[Helper]', error.message); res.status(400).json({ error: /^(Say|That is a lot)/.test(error.message) ? error.message : 'The AI did not answer. Try again.' }); }
  });
  return router;
};
