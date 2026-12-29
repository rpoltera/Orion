// Checks an installed Orion that test-orion.sh has given its film and viewer:  node check-server.mjs
const SERVER = 'http://127.0.0.1:3001', PLAYER = 'http://127.0.0.1:3010';
const wait = ms => new Promise(done => setTimeout(done, ms));
const check = (what, good, detail = '') => { console.log(good ? 'ok:' : 'FAILED:', what, good ? '' : detail); if (!good) process.exitCode = 1; };
let token = '';
const ask = (address, body) => fetch(address, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });

const health = await ask(`${PLAYER}/api/health`);
check('the player has its own port', health.headers.get('x-orion-site') === 'player');
check('its page is there', /<title>Orion<\/title>/.test(await (await ask(PLAYER)).text()));

const signedIn = await (await ask(`${SERVER}/api/auth/login`, { name: 'Tester', password: 'a-test-only-1' })).json();
token = signedIn.token;
check('the viewer signs in', Boolean(token), JSON.stringify(signedIn));
const movies = await (await ask(`${SERVER}/api/library/movies?limit=5`)).json();
const film = (movies.items || movies.movies || movies).find(movie => /Color Bars/.test(movie.title));
check('the film is in the library', Boolean(film));

const started = await (await ask(`${SERVER}/api/playback/start`, { mediaId: film.id, quality: '480p', client: 'web' })).json();
check('converting starts', started.ok, JSON.stringify(started));
let segment;
for (let i = 0; i < 40 && !segment; i++, await wait(1000)) segment = (await (await ask(SERVER + started.playlistUrl)).text()).split('\n').find(line => line && !line.startsWith('#'));
const video = Buffer.from(await (await ask(new URL(segment, SERVER + started.playlistUrl))).arrayBuffer());
check('converted video arrives', video.length > 50000 && video[0] === 0x47, `${video.length} bytes`);
