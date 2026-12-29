'use strict';
/**
 * The guide of the IPTV channels.
 *
 * GET /iptv/on-now            some channels that surely have a show on
 * GET /iptv/on-now/:id        what a channel shows now
 * GET /iptv/guide             the channels that are in a guide; with ids=a,b and from, their shows for the next hours
 * GET, POST, DELETE /iptv/guide/links, POST /iptv/guide/refresh   where the guide comes from (admins)
 */
const express = require('express');

const HOUR = 60 * 60 * 1000;
const MOST_CHANNELS = 100, MOST_HOURS = 6;

/** guide: ChannelGuide. links: IptvGuide. channels() answers the IPTV channels. */
module.exports = function iptvGuideRoutes({ guide, links, channels }) {
  const router = express.Router();
  const state = () => ({ links: links.links(), busy: Boolean(links.loading) });

  router.get('/iptv/on-now', async (_, res) => res.json({ channels: await guide.someOnAir(channels(), 5) }));
  router.get('/iptv/on-now/:id', async (req, res) => {
    const channel = channels().find(({ id }) => String(id) === req.params.id);
    if (!channel) return res.status(404).json({ error: 'This channel is not in Orion' });
    res.json({ program: await guide.onNow(channel) });
  });

  router.get('/iptv/guide', async (req, res) => {
    const from = Number(req.query.from) || Date.now(), to = from + Math.min(MOST_HOURS, Math.max(1, Number(req.query.hours) || 3)) * HOUR;
    const ids = req.query.ids && new Set(String(req.query.ids).split(',').slice(0, MOST_CHANNELS));
    const asked = await Promise.all(channels().filter(channel => (!ids || ids.has(String(channel.id)))).map(async channel => ({ id: channel.id, programs: await guide.programs(channel, from, to) })));
    res.set('Cache-Control', 'no-store').json({ from, to, channels: ids ? asked : asked.filter(({ programs }) => programs.length).map(({ id }) => ({ id })) });
  });

  router.get('/iptv/guide/links', (_, res) => res.json(state()));
  router.post('/iptv/guide/links', (req, res) => {
    try { links.add([String(req.body?.url || '').trim()]); } catch (error) { return res.status(400).json({ error: error.message }); }
    void links.refresh().catch(() => {});
    res.json(state());
  });
  router.delete('/iptv/guide/links', (req, res) => { links.remove(String(req.body?.url || '')); res.json(state()); });
  router.post('/iptv/guide/refresh', (_, res) => { void links.refresh({ all: true }).catch(() => {}); res.json(state()); });
  return router;
};
