'use strict';
/** /api/debug: the log behind Settings > Debug. */
const express = require('express');

module.exports = function debugRoutes({ debugLog }) {
  const router = express.Router();
  router.get('/debug', (_, res) => res.json({ enabled: debugLog.enabled, lines: debugLog.lines.length }));
  router.get('/debug/log', (req, res) => {
    const lines = debugLog.read();
    if (req.query.format === 'txt') return res.type('text/plain').send(lines.join('\n'));
    return res.json({ log: lines });
  });
  router.post('/debug/toggle', (_, res) => res.json({ enabled: debugLog.toggle() }));
  router.delete('/debug/log', (_, res) => { debugLog.clear(); res.json({ ok: true }); });
  router.post('/debug/client', (req, res) => {
    const { msg, data } = req.body || {};
    debugLog.add(`Web page: ${msg}${data ? ` ${JSON.stringify(data).slice(0, 200)}` : ''}`);
    res.json({ ok: true });
  });
  return router;
};
