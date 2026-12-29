/** Where Orion is. In the browser that is where the page came from; the TV apps enter their server and sign-in here. */
export const server = { address: window.location.origin, headers: () => ({}) };

export const ask = (path, options = {}) => fetch(`${server.address}/api${path}`, { ...options, headers: { ...server.headers(), ...options.headers } });
const withBody = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Sends something to Orion and answers what it said; throws with Orion's own words when it said no. */
export default async function sendJson(path, method = 'POST', body = {}) {
  const answer = await ask(path, method === 'GET' ? {} : withBody(method, body)).catch(() => { throw new Error('Orion did not answer.'); });
  const data = await answer.json().catch(() => ({}));
  if (!answer.ok) throw Object.assign(new Error(data.error || `Orion answered with error ${answer.status}.`), { code: data.code });
  return data;
}

/** Arrives even when the page is closing. */
export function sendLast(path, body) { ask(path, { ...withBody('POST', body), keepalive: true }).catch(() => {}); }
