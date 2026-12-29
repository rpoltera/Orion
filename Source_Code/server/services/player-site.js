'use strict';
/**
 * Orion's player at an address of its own: the same program on a second port, where everybody only watches. The first port
 * is the server and shows its pages to admins; TVs and apps talk to either.
 */
const http = require('http');

const RETRY_MS = 30 * 1000;
const HEADER = 'X-Orion-Site';
const isPort = value => Number.isInteger(value) && value >= 1024 && value <= 65535;

class PlayerSite {
  /** wanted() is the port from the settings, 0 for none. isOutside(req): visitors from outside use one address for both. */
  constructor({ server, serverPort, wanted, isOutside = () => false, log = console.log }) {
    Object.assign(this, { server, serverPort, wanted, isOutside, log, port: null, listener: null, asked: null });
  }

  /** Opens the port of the settings, or moves to it when it has changed. */
  follow() {
    const port = Number(this.wanted()), next = isPort(port) && port !== this.serverPort ? port : null;
    if (next === this.asked) return;
    this.close();
    this.asked = next;
    if (next) this.listen(next);
  }

  listen(port) {
    const listener = http.createServer((req, res) => { req.playerSite = true; this.server.emit('request', req, res); });
    listener.on('upgrade', (req, socket, head) => { req.playerSite = true; this.server.emit('upgrade', req, socket, head); });
    listener.keepAliveTimeout = this.server.keepAliveTimeout;
    listener.on('error', error => {
      if (this.listener !== listener) return;
      this.log(`[Player] port ${port} cannot be opened (${error.code}); players use the server's port meanwhile`);
      this.listener = null; this.port = null;
      this.timer = setTimeout(() => { if (this.asked === port && !this.listener) this.listen(port); }, RETRY_MS);
      this.timer.unref();
    });
    listener.listen(port, () => { this.port = port; this.log(`[Player] for everybody who watches: port ${port}`); });
    this.listener = listener;
  }

  /** now: also ends what is still being sent, for when Orion stops. */
  close({ now = false } = {}) {
    clearTimeout(this.timer);
    const { listener } = this;
    this.listener = null; this.port = null; this.asked = null;
    listener?.close();
    if (now) listener?.closeAllConnections?.(); else listener?.closeIdleConnections?.();
  }

  /** Tells a page where it is: "player", "server <port of the player>", or "shared" where one address serves both. */
  middleware() {
    return (req, res, next) => {
      if (req.path === '/api/health') res.setHeader(HEADER, req.playerSite ? 'player' : this.port && !this.isOutside(req) ? `server ${this.port}` : 'shared');
      next();
    };
  }
}

module.exports = { PlayerSite };
