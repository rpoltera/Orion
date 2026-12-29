// Small local copies of internet posters, so a TV fetches each one over the LAN.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { CACHE_DIR } = require('./artwork-cache');

const REMOTE_DIR = path.join(CACHE_DIR, 'remote');
/** Where Orion's own lookups find pictures; never fetch arbitrary addresses. `path` gives the size for a card. */
const SITES = [
  { host: /^image\.tmdb\.org$/, path: name => name.replace(/^\/t\/p\/(w500|w780|original)\//, '/t/p/w342/') },
  { host: /^is\d-ssl\.mzstatic\.com$/, path: name => (name.startsWith('/image/thumb/') ? name : null) },
  { host: /^lastfm(-img\d*)?\.freetls\.fastly\.net$/, path: name => (name.startsWith('/i/u/') ? name : null) },
];
const jobs = new Map();

function posterUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  const site = url.protocol === 'https:' && SITES.find(({ host }) => host.test(url.hostname));
  const picture = site && site.path(url.pathname);
  if (!picture) return null;
  if (!/\.(jpe?g|png)$/i.test(url.pathname)) return null;
  url.pathname = picture;
  url.search = '';
  return url;
}

async function download(url, file) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`poster download failed: ${response.status}`);
  await fs.promises.mkdir(REMOTE_DIR, { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(temp, Buffer.from(await response.arrayBuffer()));
  await fs.promises.rename(temp, file);
  return file;
}

// Returns the cached file for a poster address, or null if the address is not allowed.
async function posterFile(raw) {
  const url = posterUrl(raw);
  if (!url) return null;
  const name = crypto.createHash('sha1').update(url.href).digest('hex') + path.extname(url.pathname).toLowerCase();
  const file = path.join(REMOTE_DIR, name);
  try { await fs.promises.access(file); return file; } catch {}
  if (!jobs.has(name)) jobs.set(name, download(url, file).finally(() => jobs.delete(name)));
  return jobs.get(name);
}

module.exports = { posterFile };
