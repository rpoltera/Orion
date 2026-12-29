'use strict';
/**
 * Subtitles for the web player and the owner's settings for them.
 *
 * GET /subtitles/:id/tracks          what a title has, and the one to show by itself (chosen, -1 for none)
 * GET /subtitles/:id/:track.srt      one of them, in the time of the title
 * GET, PUT /subtitle-settings, POST /subtitle-settings/test    (admins)
 */
const express = require('express');

/** find(id) answers a title; hiding titles a user was not given is the user rules' work. */
module.exports = function subtitleRoutes({ find, facts, files, added }) {
  const router = express.Router();
  const answer = work => async (req, res) => { try { res.set('Cache-Control', 'no-store').json(await work(req)); } catch (error) { res.status(400).json({ error: error.message }); } };

  router.get('/subtitles/:id/tracks', async (req, res) => {
    const { filePath } = find(req.params.id) || {};
    if (!filePath) return res.status(404).json({ error: 'Not found' });
    const { subtitles } = await facts.of(filePath);
    res.set('Cache-Control', 'no-store').json({ tracks: subtitles.map(({ index, label, language, forced }) => ({ index, label, language, forced })), chosen: added.wanted(subtitles), coming: added.isGetting(filePath) });
  });
  router.get('/subtitles/:id/:track.srt', async (req, res) => {
    const { filePath } = find(req.params.id) || {};
    if (!filePath) return res.status(404).json({ error: 'Not found' });
    try { res.type('application/x-subrip; charset=utf-8').send(await files.srt(filePath, (await facts.of(filePath)).subtitles, Number(req.params.track))); }
    catch (error) { res.status(404).json({ error: error.message }); }
  });

  router.get('/subtitle-settings', answer(() => added.settings()));
  router.put('/subtitle-settings', answer(req => added.save(req.body || {})));
  router.post('/subtitle-settings/test', answer(async req => { await added.test(String(req.body?.way || '')); return { ok: true }; }));
  return router;
};
