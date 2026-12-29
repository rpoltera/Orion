'use strict';
/**
 * Orion's voice assistant: passes what a TV or browser says on to the assistant server chosen in Settings > AI.
 * Its key is added here, on the server, so it never reaches a TV or browser.
 *
 * Routes (mounted at /api/assistant):
 *   GET/PUT /config   { name, url, key }        -> { ready, name, url, hasKey }
 *   POST /chat        { text, conversation_id } -> { reply, conversation_id, actions, tools_used }
 *   POST /tts         { text }                  -> audio/mpeg (mp3 bytes)
 *   POST /voice       raw audio/wav             -> { heard, reply, audio, ... } (audio rewritten same-origin)
 *   GET  /audio/:file                           -> the spoken reply
 */

const express = require('express');
const { PATHS } = require('../config');
const { AssistantConfig } = require('../services/assistant-config');

// Factory, matching the other route modules: (deps) => router.
module.exports = function assistantRoutes({ db }) {
  const router = express.Router();

  const config = new AssistantConfig(PATHS.DATA_DIR);

  // Settings > AI. Everyone may see the name; only an administrator changes it.
  router.get('/config', (_, res) => res.set('Cache-Control', 'no-store').json(config.describe()));

  router.put('/config', async (req, res) => {
    const user = (db.users || []).find(entry => entry.id === req.orionUser?.userId);
    if (user?.role !== 'admin') return res.status(403).json({ error: 'Only an administrator can change this.' });
    try {
      await config.save(req.body || {});
      res.json(config.describe());
    } catch (error) { res.status(400).json({ error: error.message }); }
  });

  function requireHub(res) {
    const { ready } = config.describe();
    if (ready) return config.get();
    res.status(503).json({ error: 'No voice assistant is set up. See Settings > AI.' });
    return null;
  }

  // Thin forwarder to the hub with an abort-based timeout.
  async function forward(hubUrl, opts) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 45000);
    try {
      return await fetch(hubUrl, { ...opts, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  // POST /api/assistant/chat — text in, reply JSON out.
  router.post('/chat', async (req, res) => {
    const cfg = requireHub(res); if (!cfg) return;
    try {
      const body = {
        text: (req.body && req.body.text) || '',
        conversation_id: (req.body && req.body.conversation_id) || 'orion-web',
        device: 'phone'
      };
      const r = await forward(cfg.url + '/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [cfg.keyHeader]: cfg.key },
        body: JSON.stringify(body)
      });
      const text = await r.text();
      res.status(r.status).type('application/json').send(text);
    } catch (e) {
      console.error('[Assistant] /chat error:', e.message);
      res.status(502).json({ error: 'Could not reach the assistant', detail: e.message });
    }
  });

  // POST /api/assistant/tts — text in, spoken mp3 out.
  router.post('/tts', async (req, res) => {
    const cfg = requireHub(res); if (!cfg) return;
    try {
      const r = await forward(cfg.url + '/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [cfg.keyHeader]: cfg.key },
        body: JSON.stringify({ text: (req.body && req.body.text) || '' })
      });
      if (!r.ok) {
        const detail = await r.text().catch(() => '');
        return res.status(r.status).json({ error: 'TTS failed', detail: detail.slice(0, 200) });
      }
      const buf = Buffer.from(await r.arrayBuffer());
      res.set('Content-Type', r.headers.get('content-type') || 'audio/mpeg');
      res.set('Cache-Control', 'no-store');
      res.send(buf);
    } catch (e) {
      console.error('[Assistant] /tts error:', e.message);
      res.status(502).json({ error: 'Could not reach the assistant', detail: e.message });
    }
  });

  // POST /api/assistant/voice — raw WAV in, {heard, reply, audio} out.
  // Optional path for clients that can capture mic audio (webOS cannot; Roku
  // posts to the hub directly). The returned hub audio path is rewritten to a
  // same-origin /api/assistant/audio/* URL so the key is never needed client-side.
  router.post('/voice', express.raw({ type: '*/*', limit: '25mb' }), async (req, res) => {
    const cfg = requireHub(res); if (!cfg) return;
    try {
      const cid = encodeURIComponent(String(req.query.conversation_id || 'orion-web'));
      const r = await forward(cfg.url + '/orion/voice?conversation_id=' + cid, {
        method: 'POST',
        headers: { 'Content-Type': req.get('content-type') || 'audio/wav', [cfg.keyHeader]: cfg.key },
        body: req.body
      });
      const j = await r.json().catch(() => null);
      if (j && typeof j.audio === 'string') {
        const m = j.audio.match(/([^/]+)$/);
        if (m) j.audio = '/api/assistant/audio/' + m[1];
      }
      res.status(r.status).json(j || { error: 'Bad hub response' });
    } catch (e) {
      console.error('[Assistant] /voice error:', e.message);
      res.status(502).json({ error: 'Could not reach the assistant', detail: e.message });
    }
  });

  // GET /api/assistant/audio/:file — stream the hub's token-only reply mp3 same-origin.
  router.get('/audio/:file', async (req, res) => {
    const cfg = requireHub(res); if (!cfg) return;
    const file = String(req.params.file).replace(/[^\w.-]/g, '');
    try {
      const r = await forward(cfg.url + '/orion/voice/' + file, { method: 'GET' });
      if (!r.ok) return res.status(r.status).end();
      res.set('Content-Type', r.headers.get('content-type') || 'audio/mpeg');
      res.set('Cache-Control', 'no-store');
      res.send(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      console.error('[Assistant] /audio error:', e.message);
      res.status(502).end();
    }
  });

  return router;
};
