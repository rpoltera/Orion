'use strict';
/** Orion answers HEALTH with this header: "player", or "server 3010" where 3010 is the player's port. */
const SITE = 'x-orion-site', HEALTH = '/api/health', PLAYER_PORT = 3010, WAIT = 5000;

/** The addresses that "192.168.1.20" or "orion.example.com" can stand for. */
function candidates(typed) {
  const text = typed.trim(), complete = /^https?:\/\//i.test(text);
  if (!text || !URL.canParse(complete ? text : `http://${text}`)) return [];
  const address = new URL(complete ? text : `http://${text}`);
  const hasPort = /:\d+$/.test(text.replace(/^https?:\/\//i, '').split('/')[0]);
  const guesses = hasPort ? [] : [`http://${address.hostname}:${PLAYER_PORT}`, `https://${address.hostname}`, `http://${address.hostname}`];
  return [...new Set([...(complete || hasPort ? [address.origin] : []), ...guesses])];
}

async function playerAt(address) {
  try {
    const answer = await fetch(address + HEALTH, { signal: AbortSignal.timeout(WAIT) });
    const site = answer.headers.get(SITE);
    if (!site) return null;
    const player = new URL(answer.url), [kind, port] = site.split(' ');
    // The server's own page is for admins; everybody watches on the player's port.
    if (kind === 'server' && port) player.port = port;
    return player.origin;
  } catch { return null; }
}

/** Turns what somebody typed into the address of Orion's player, or null if no Orion answers there. */
async function findServer(typed) {
  for (const address of candidates(typed)) {
    const player = await playerAt(address);
    if (player) return player;
  }
  return null;
}

module.exports = { candidates, findServer };
