'use strict';
/**
 * /api/cinema/<movie id>: which clips to play with a movie or episode, and when. /api/cinema/clip/<id>: one of those
 * videos. /api/cinema/options: what the settings page can offer.
 */
const express = require('express');
const orionAuth = require('../auth');

module.exports = function cinemaRoutes({ db, findById, cinema, mediaFacts }) {
  const router = express.Router();

  function viewer(req) {
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '').trim() || req.query.token || '';
    const session = token && orionAuth.lookup(token);
    return session ? (db.users || []).find(user => user.id === session.userId) || null : null;
  }

  router.get('/cinema/clip/:id', (req, res) => {
    const file = cinema.file(req.params.id);
    if (!file) return res.status(404).json({ error: 'No such clip' });
    res.sendFile(file, { dotfiles: 'allow', headers: { 'Content-Type': 'video/mp4' } }, error => {
      if (error && !res.headersSent) res.status(404).end();
    });
  });

  router.get('/cinema/options', (_, res) => res.set('Cache-Control', 'no-store').json(cinema.options()));

  // Called when the settings were changed, so what they ask for is there soon.
  router.post('/cinema/stock', (_, res) => {
    cinema.stock().catch(error => console.error('[Cinema]', error.message));
    res.status(202).json({ ok: true });
  });

  // A movie never fails to start over its trailer: any trouble here means no trailer.
  router.get('/cinema/:mediaId', async (req, res) => {
    const titleOf = type => { const item = findById(type, req.params.mediaId); return item && { ...item, type }; };
    const title = titleOf('movies') || titleOf('tvShows');
    const breaks = title && cinema.isOn(title) ? await mediaFacts.of(title.filePath).then(({ seconds }) => cinema.plan(title, viewer(req), { seconds })).catch(error => {
      console.error('[Cinema]', error.message);
      return [];
    }) : [];
    res.set('Cache-Control', 'no-store').json({ breaks });
  });

  return router;
};
