'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { Downloads } = require('../downloads');

const FILM = Buffer.alloc(300000, 'orion');
const DAY = 24 * 60 * 60 * 1000;

test('keeps titles, goes on after a break, and lets them go', async t => {
  const asked = [], server = http.createServer((req, res) => {
    asked.push([req.headers.authorization, req.headers.range]);
    if (req.url === '/no') { res.writeHead(404).end(); return; }
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0), piece = FILM.subarray(from);
    res.writeHead(from ? 206 : 200, { 'content-length': piece.length }).end(piece);
  });
  await new Promise(ready => { server.listen(0, '127.0.0.1', ready); });
  t.after(() => server.close());
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-')), clock = { now: 1e12 }, make = () => new Downloads(folder, { now: () => clock.now });
  const film = (id, person = 'ann', page = 'film') => ({ id, person, title: id, sub: '', until: clock.now + 14 * DAY, url: `http://127.0.0.1:${server.address().port}/${page}`, token: 'word' });
  let kept = make();

  fs.writeFileSync(path.join(folder, 'a.mp4.part'), FILM.subarray(0, 1000));
  await kept.start(film('a'));
  assert.deepEqual(asked[0], ['Bearer word', 'bytes=1000-']);
  assert.ok(fs.readFileSync(kept.file('a')).equals(FILM));
  assert.ok(!fs.readFileSync(path.join(folder, 'list.json'), 'utf8').includes('word'), 'the sign-in is not written down');

  await Promise.all([kept.start(film('b')), kept.start(film('c', 'bob')), kept.start(film('d', 'ann', 'no'))]);
  kept = make();
  assert.deepEqual(kept.list().titles.map(({ id, state }) => [id, state]).sort(), [['a', 'done'], ['b', 'done'], ['c', 'done'], ['d', 'failed']]);
  assert.match(kept.address('a'), /^file:.*a\.mp4$/);
  assert.equal(kept.address('../../x'), '');

  kept.keep({ person: 'ann', titles: [{ id: 'a', until: clock.now + 20 * DAY }] });
  assert.deepEqual(kept.list().titles.map(({ id }) => id).sort(), ['a', 'c'], 'somebody else’s stay');
  assert.equal(kept.list().person, 'ann');
  assert.equal(fs.existsSync(kept.file('b')), false);
  clock.now += 15 * DAY;
  assert.deepEqual(kept.list().titles.map(({ id }) => id), ['a']);
  assert.equal(fs.existsSync(kept.file('c')), false, 'out of date');
  kept.remove('a');
  assert.deepEqual(fs.readdirSync(folder), ['list.json']);
});
