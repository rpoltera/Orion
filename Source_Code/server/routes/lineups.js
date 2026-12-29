'use strict';
/** /api/lineups: channels put together from what the networks really showed. */
const express = require('express');
const { Mistake } = require('../services/lineup-channels');
const { ChannelIdeas } = require('../services/channel-ideas');

/** What a channel played before it became a week. */
const NOTHING = { liveStreamId: null, seriesSchedule: null, timeBlocks: [], playout: [], libraryLoop: null, genreLoop: null, genreLoops: [] };

/**
 * channels: { list, find, create, rebuild(channel), restart(channel), save } of the live TV part.
 * ai: { isSetUp(), ask(system, words) } is whatever AI the owner chose in the settings.
 */
module.exports = function lineupRoutes({ lineups, channels, ai = { isSetUp: () => false } }) {
  const ideas = new ChannelIdeas({ ask: ai.ask, mistake: message => new Mistake(message) });
  const router = express.Router();
  const answer = work => async (req, res) => {
    try { res.json(await work(req)); } catch (error) {
      const mistake = error instanceof Mistake || error.mistake;
      if (!mistake) console.error(`[Lineups] ${error.stack || error}`);
      res.status(mistake ? 400 : 500).json({ error: error.message });
    }
  };
  const asAdmin = (req, res, next) => (req.orionUser?.role === 'admin' ? next() : res.status(403).json({ error: 'Admin only' }));
  const forPage = ({ extras, ...lineup }) => ({ ...lineup, ...(extras && { extras: { ...extras, logo: { ...extras.logo, file: undefined } } }) });
  const brief = ({ id, name, num, group, lineup }) => ({ id, name, num, group: group || '', lineup: lineup ? forPage(lineup) : null });
  const word = (value, most = 80) => String(value || '').trim().slice(0, most);

  router.get('/lineups', answer(async () => {
    const all = channels.list();
    return { channels: all.filter(({ lineup }) => lineup).map(brief), groups: [...new Set(all.map(({ group }) => group).filter(Boolean))].sort(),
      takesOver: true, hasCommercials: (await channels.commercials({ year: 1990, howMany: 1 })).length > 0, hasAI: ai.isSetUp(), lists: lineups.lists.all(), ...lineups.options() };
  }));

  router.get('/lineups/aired', answer(req => lineups.listing(req.query)));

  const needAI = () => { if (!ai.isSetUp()) throw new Mistake('Set up an AI first, under Live TV > Settings > AI.'); };

  // A channel in plain words: the AI fills in the builder. A kind of show it can't say with a genre becomes a group of its own.
  router.post('/lineups/idea', asAdmin, answer(async req => {
    needAI();
    const options = lineups.options(), { pick, marathon, ...idea } = await ideas.channel(req.body?.words, options), shows = [...lineups.library.shows.values()];
    const { from, to } = idea.recipe.years, then = shows.filter(show => show.year <= to && show.ended >= from);
    if (!pick || !then.length) return idea;
    const fits = await ideas.pick(marathon ? `the one show for this marathon: ${pick}` : `${pick} (${from} to ${to})`, marathon ? shows : then);
    if (!fits.length) return idea;
    if (marathon) return { ...idea, recipe: { ...idea.recipe, years: lineups.yearsOf(fits[0]), marathon: fits[0].title } };
    const name = idea.name || pick, known = lineups.lists.all().find(list => list.name.toLowerCase() === name.toLowerCase());
    const list = lineups.lists.save({ id: known?.id, name, shows: fits.map(({ title }) => title) });
    return { ...idea, lists: lineups.lists.all(), recipe: { ...idea.recipe, genres: [], list } };
  }));

  router.post('/lineups/lists/suggest', asAdmin, answer(async req => { needAI(); return { shows: (await ideas.pick(req.body?.words, [...lineups.library.shows.values()])).map(({ title }) => title) }; }));
  router.put('/lineups/lists', asAdmin, answer(async req => { const id = lineups.lists.save(req.body || {}); return { id, lists: lineups.lists.all() }; }));
  router.delete('/lineups/lists/:id', asAdmin, answer(async req => {
    const user = channels.list().find(({ lineup }) => lineup?.recipe?.list === req.params.id);
    if (user) throw new Mistake(`${user.name} is made from this group.`);
    lineups.lists.remove(req.params.id);
    return { lists: lineups.lists.all() };
  }));

  // The logo itself is the body: a picture, or a short animation.
  router.post('/lineups/logo', asAdmin, express.raw({ type: () => true, limit: '25mb' }), answer(async req => ({ name: await lineups.logos.keep(req.body) })));

  // Orion makes a still logo move, or hold still again.
  router.post('/lineups/logo/:name/move', asAdmin, answer(async req => ({ name: await lineups.logos.move(req.params.name, req.body?.move) })));

  router.get('/lineups/logo/:name', (req, res) => {
    const file = lineups.logos.preview(req.params.name);
    return file ? res.set({ 'Cache-Control': 'max-age=86400', 'Content-Type': 'image/png' }).sendFile(file) : res.status(404).end();
  });

  router.post('/lineups/plan', asAdmin, answer(req => lineups.plan(req.body, req.orionUser.userId)));

  router.put('/lineups', asAdmin, answer(async req => {
    const { id, name, num, group } = req.body;
    const lineup = lineups.lineup(req.body), title = word(name), number = Number(num) || 0;
    if (!title) throw new Mistake('Give the channel a name.');
    const known = id && channels.find(id);
    if (id && !known) throw new Mistake('That channel is not there anymore.');
    if (number && channels.list().some(other => other.num === number && other.id !== id)) throw new Mistake(`Channel number ${number} is taken.`);
    const channel = known || channels.create({ name: title, num: number, group: word(group) });
    Object.assign(channel, { name: title, group: word(group), num: number || channel.num }, known && !known.lineup && NOTHING, { lineup });
    await lineups.settle(channel, channels.rebuild);
    channels.restart(channel);
    return brief(channel);
  }));

  return router;
};
