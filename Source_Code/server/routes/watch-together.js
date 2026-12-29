'use strict';
const express = require('express');

const WRONG_TRIES = 20, TRIES_FORGOTTEN = 10 * 60 * 1000;

/** Watching together. Everybody still needs to be allowed to see the title; the number of a party opens nothing else. */
module.exports = function watchTogetherRoutes({ together, titleOf, userOf, linkFor, people = () => [], sees = () => true }) {
  const router = express.Router();
  const wrong = new Map();                       // address → { count, until }: nobody finds a party by trying numbers

  const nameOf = req => userOf(req)?.name || '';
  /** The title as this viewer may play it. */
  const titleFor = (req, mediaId) => {
    const title = titleOf(mediaId);
    if (!title) throw Object.assign(new Error('That title is not in the library.'), { status: 404 });
    if (req.view?.names(String(mediaId))) throw Object.assign(new Error('This title is not shared with you.'), { status: 403 });
    return title;
  };
  const roomFor = req => {
    const from = req.visitorAddress || req.ip, tries = wrong.get(from), now = Date.now();
    if (tries && tries.until < now) wrong.delete(from);
    else if (tries?.count >= WRONG_TRIES) throw Object.assign(new Error('Too many wrong numbers. Try again in a few minutes.'), { status: 429 });
    try { return together.room(req.params.code); }
    catch (error) { wrong.set(from, { count: (wrong.get(from)?.count || 0) + 1, until: now + TRIES_FORGOTTEN }); throw error; }
  };
  const answering = work => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json(await work(req, res)); } catch (error) { res.status(error.status || 500).json({ error: error.message, code: 'PARTY' }); }
  };
  /** The title goes along whenever the player has another one on. */
  const state = (req, room, id, has) => ({ ...room.shownTo(id), link: linkFor(req, room.code), item: room.mediaId === has || room.ended ? undefined : titleFor(req, room.mediaId) });

  router.post('/party/create', answering(req => {
    const { mediaId, position, playing } = req.body || {};
    titleFor(req, mediaId);
    const { room, id } = together.open(nameOf(req), { mediaId, position: position || 0, playing });
    return { member: id, ...state(req, room, id, String(mediaId)) };
  }));

  // ── Invitations: they pop up wherever that person has Orion open ────────────
  const personOf = req => { const user = userOf(req); if (!user) throw Object.assign(new Error('Sign in first.'), { status: 401 }); return user; };
  router.get('/party/people', answering(req => { const own = personOf(req).id; return { people: people().filter(({ id }) => id !== own).map(({ id, name }) => ({ id, name })) }; }));
  router.get('/party/invitations', answering(req => {
    const user = personOf(req);
    return { invitations: together.invitationsFor(user.id).flatMap(({ code, by, mediaId }) => {
      const item = titleOf(mediaId);
      return item && sees(user, item) ? [{ code, host: by, title: item.title, show: item.seriesTitle || item.showName || '' }] : [];
    }) };
  }));
  router.post('/party/:code/no', answering(req => { roomFor(req).answered(personOf(req).id); return { ok: true }; }));
  router.post('/party/:code/invite', answering(req => {
    const room = roomFor(req), item = titleFor(req, room.mediaId), wanted = new Set([req.body?.people].flat().map(String));
    const chosen = people().filter(({ id }) => wanted.has(id)), may = chosen.filter(user => sees(user, item));
    room.invite(String(req.body?.member || ''), may.map(({ id }) => id));
    return { invited: may.map(({ name }) => name), refused: chosen.filter(user => !may.includes(user)).map(({ name }) => name) };
  }));

  router.get('/party/:code', answering(req => {
    const room = roomFor(req);
    if (room.ended) throw Object.assign(new Error(room.ended), { status: 410 });
    const { title, showName, seriesTitle } = titleFor(req, room.mediaId);
    return { code: room.code, title, show: seriesTitle || showName || '', host: room.shownTo('').host, people: room.people.size, mediaId: room.mediaId };
  }));

  router.post('/party/:code/join', answering(req => {
    const room = roomFor(req);
    titleFor(req, room.mediaId);
    const id = room.enter(nameOf(req));
    room.answered(userOf(req)?.id);
    return { member: id, ...state(req, room, id, '') };
  }));

  router.get('/party/:code/state', answering(async (req, res) => {
    const room = roomFor(req), id = String(req.query.member || '');
    room.person(id);
    const news = room.news(id, Number(req.query.after) || 0);
    res.once('close', news.stop);
    await news.over;
    if (room.people.has(id)) room.person(id);
    return { ...state(req, room, id, String(req.query.has || '')), calls: res.destroyed ? [] : room.takeCalls(id) };
  }));

  router.post('/party/:code/state', answering(req => {
    const room = roomFor(req), { member, mediaId, ...told } = req.body || {};
    if (mediaId) titleFor(req, mediaId);
    room.tell(String(member || ''), { mediaId, ...told });
    return state(req, room, String(member), room.mediaId);
  }));

  // ── Cameras ────────────────────────────────────────────────────────────────
  router.post('/party/:code/me', answering(req => { roomFor(req).about(String(req.body?.member || ''), req.body || {}); return { ok: true }; }));

  router.post('/party/:code/call', answering(req => {
    const { member, to, data } = req.body || {};
    roomFor(req).call(String(member || ''), String(to || ''), data);
    return { ok: true };
  }));

  router.post('/party/:code/still', answering(req => {
    roomFor(req).keepStill(String(req.body?.member || ''), Buffer.from(String(req.body?.picture || ''), 'base64'));
    return { ok: true };
  }));

  router.get('/party/:code/still/:tag', (req, res) => {
    try {
      const room = roomFor(req);
      room.person(String(req.query.member || ''));
      const { still } = room.byTag(req.params.tag);
      if (!still) return res.status(404).json({ error: 'No picture yet', code: 'PARTY' });
      return res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }).send(still);
    } catch (error) { return res.status(error.status || 500).json({ error: error.message, code: 'PARTY' }); }
  });

  router.post('/party/:code/leave', answering(req => { roomFor(req).leave(String(req.body?.member || '')); return { ok: true }; }));
  return router;
};
