'use strict';
const express = require('express');

/** Two-step sign-in and the sign-ins on new devices. Everybody sees and changes their own; an admin sees all and can turn somebody's two-step off. */
module.exports = function signInSafetyRoutes({ twoStep, signIns, userOf, people, auth, isPassword }) {
  const router = express.Router();
  const signedIn = (req, res, next) => {
    req.person = userOf(req);
    if (!req.person) return res.status(401).json({ error: 'Sign in first', code: 'NO_AUTH' });
    req.isBoss = req.person.role === 'admin' && !req.playerSite;
    return next();
  };
  const tokenOf = req => String(req.headers.authorization || '').replace(/^Bearer /i, '').trim();
  const shown = req => { const { person, isBoss } = req; return {
    on: twoStep.isOn(person.id), spareLeft: twoStep.spareLeft(person.id), signIns: signIns.shown(isBoss ? '' : person.id, tokenOf(req)),
    ...(isBoss && { waiting: signIns.waiting, people: people().filter(({ id }) => twoStep.isOn(id)).map(({ id, name }) => ({ id, name })) }),
  }; };
  /** Somebody at an open browser must not lock the owner out or switch this off. */
  const withPassword = (req, res, next) => (isPassword(req) ? next() : res.status(403).json({ error: 'That is not your current password' }));
  const tried = work => (req, res) => { try { res.set('Cache-Control', 'no-store').json(work(req)); } catch (error) { res.status(400).json({ error: error.message }); } };

  router.get('/sign-in-safety', signedIn, tried(shown));
  router.post('/sign-in-safety/two-step', signedIn, withPassword, tried(req => twoStep.begin(req.person)));
  router.post('/sign-in-safety/two-step/confirm', signedIn, tried(req => { const spare = twoStep.confirm(req.person.id, req.body?.code); return { ...shown(req), spare }; }));
  router.post('/sign-in-safety/two-step/off', signedIn, withPassword, tried(req => { twoStep.turnOff(req.person.id); return shown(req); }));

  router.post('/sign-in-safety/two-step/off/:id', signedIn, (req, res, next) => (req.isBoss ? next() : res.status(403).json({ error: 'Only an admin can do this', code: 'ADMIN_ONLY' })),
    tried(req => { twoStep.turnOff(req.params.id); return shown(req); }));

  router.post('/sign-in-safety/sign-ins/:id', signedIn, (req, res) => {
    const mine = req.isBoss || signIns.shown(req.person.id).some(({ id }) => id === req.params.id);
    const entry = mine && signIns.settle(req.params.id, { seen: req.isBoss, ended: Boolean(req.body?.end) });       // an alert goes away only when an admin saw it
    if (!entry) return res.status(404).json({ error: 'That sign-in is gone.' });
    if (req.body?.end) auth.revokeSigned(entry.sign);
    return res.json(shown(req));
  });
  return router;
};
