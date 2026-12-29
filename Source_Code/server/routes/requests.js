'use strict';
const express = require('express');
const { Requests } = require('../services/requests');

/** Asking for movies and shows. Anybody who is signed in may ask; an admin answers. */
module.exports = function requestRoutes({ requests, userOf }) {
  const router = express.Router();
  const signedIn = (req, res, next) => {
    req.person = userOf(req);
    if (!req.person) return res.status(401).json({ error: 'Sign in first', code: 'NO_AUTH' });
    if (!Requests.mayAsk(req.person)) return res.status(403).json({ error: 'Ask a grown-up for new movies and shows.', code: 'NOT_FOR_KIDS' });
    req.isBoss = req.person.role === 'admin' && !req.playerSite;
    return next();
  };
  const bossOnly = (req, res, next) => (req.isBoss ? next() : res.status(403).json({ error: 'Only an admin can do this', code: 'ADMIN_ONLY' }));
  const tried = work => async (req, res) => {
    try { await work(req, res); } catch (error) { res.status(error.isAxiosError ? 502 : 400).json({ error: error.isAxiosError ? 'TMDB did not answer. Try again in a moment.' : error.message }); }
  };
  const list = (req, res) => res.set('Cache-Control', 'no-store').json({ requests: requests.shown(req.person, req.isBoss), waiting: req.isBoss ? requests.waiting : 0 });

  router.get('/requests', signedIn, list);
  router.get('/requests/find', signedIn, tried(async (req, res) => { const words = String(req.query.q || '').trim(); res.json({ titles: words ? await requests.find(words) : [] }); }));
  router.post('/requests', signedIn, tried(async (req, res) => { await requests.add(req.person, req.body || {}); list(req, res); }));
  router.put('/requests/:id', signedIn, bossOnly, tried(async (req, res) => { await requests.answer(req.params.id, req.body || {}); list(req, res); }));
  router.delete('/requests/:id', signedIn, tried((req, res) => { requests.remove(req.params.id, req.person, req.isBoss); list(req, res); }));
  return router;
};
