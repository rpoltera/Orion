/**
 * Where this page is, as the server says: the player (everybody only watches), the server (its pages, for admins), or
 * one address for both.
 */
let site = { isPlayer: false, isServer: false, playerPort: null };

export function learnSite(response) {
  const [kind, port] = (response.headers.get('X-Orion-Site') || '').split(' ');
  site = { isPlayer: kind === 'player', isServer: kind === 'server', playerPort: Number(port) || null };
}

export const here = () => site;

/** The address where everybody watches, also when this page is the server's. */
export function playerOrigin() {
  const { protocol, hostname, origin } = window.location;
  return site.isServer ? `${protocol}//${hostname}:${site.playerPort}` : origin;
}
