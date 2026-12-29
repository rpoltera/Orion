'use strict';
const test = require('node:test'), assert = require('node:assert'), http = require('node:http');
const { candidates, findServer } = require('../find-server');

test('what can be typed', () => {
  assert.deepEqual(candidates('192.168.1.20'), ['http://192.168.1.20:3010', 'https://192.168.1.20', 'http://192.168.1.20']);
  assert.deepEqual(candidates(' 192.168.1.20:3010/ '), ['http://192.168.1.20:3010']);
  assert.deepEqual(candidates('https://orion.example.com/'), ['https://orion.example.com', 'http://orion.example.com:3010', 'http://orion.example.com']);
  assert.deepEqual(candidates('http://'), []);
  assert.deepEqual(candidates('two words'), []);
});

test('the server\'s address leads to the player, and something else is no Orion', async () => {
  const listen = site => new Promise(done => { const it = http.createServer((ask, answer) => answer.writeHead(200, site && ask.url === '/api/health' ? { 'X-Orion-Site': site } : {}).end()); it.listen(0, '127.0.0.1', () => done(it)); });
  const server = await listen('server 4567'), player = await listen('player'), other = await listen(null);
  const at = it => `127.0.0.1:${it.address().port}`;
  assert.equal(await findServer(at(server)), 'http://127.0.0.1:4567');
  assert.equal(await findServer(at(player)), `http://${at(player)}`);
  assert.equal(await findServer(at(other)), null);
  for (const it of [server, player, other]) it.close();
});
