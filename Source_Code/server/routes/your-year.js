'use strict';
const express = require('express');

/** A person's own year (GET /your-year) and the weekly email: their own yes or no, and the admin's settings under /news-letter. */
module.exports = function yourYearRoutes({ diary, letter, userOf }) {
  const router = express.Router();
  const answer = work => async (req, res) => { try { res.set('Cache-Control', 'no-store').json(await work(req)); } catch (error) { res.status(400).json({ error: error.message }); } };
  const signedIn = (req, res, next) => { req.person = userOf(req); return req.person ? next() : res.status(401).json({ error: 'Sign in first', code: 'NO_AUTH' }); };
  const mine = req => {
    const { person } = req, years = diary.years(person.id), year = years.find(known => known === Number(req.query.year)) || years[0];
    return { years, told: year ? diary.year(person.id, year) : null, letter: { isOn: letter.choice.on, gets: letter.gets(person), hasEmail: Boolean(person.email) } };
  };

  router.get('/your-year', signedIn, answer(mine));
  router.post('/your-year/letter', signedIn, answer(req => { letter.choose(req.person.id, req.body?.wants === true); return mine(req); }));

  router.get('/news-letter', answer(() => letter.settings()));
  router.put('/news-letter', answer(req => letter.save(req.body || {})));
  router.post('/news-letter/test', signedIn, answer(async req => { await letter.test(req.person); return letter.settings(); }));
  return router;
};
