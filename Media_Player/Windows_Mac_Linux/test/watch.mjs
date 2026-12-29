// Watches a film with the packaged app:  node watch.mjs <the app's program>
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Page, wait, watchAFilm } from '../../../.github/watch-a-film.mjs';

const PORT = 9333, memory = mkdtempSync(join(tmpdir(), 'orion-'));
let app, shot = 0;
const page = new Page(PORT, async name => {
  const pages = await (await fetch(page.address)).json();
  const line = new WebSocket(pages.find(it => it.type === 'page').webSocketDebuggerUrl);
  await new Promise(open => { line.onopen = open; });
  const answer = new Promise(done => { line.onmessage = message => done(JSON.parse(message.data)); });
  line.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'jpeg' } }));
  const data = (await Promise.race([answer, wait(10000)]))?.result?.data;
  if (data) writeFileSync(`shots/${++shot}-${name}.jpg`, Buffer.from(data, 'base64'));
  line.close();
});
async function start() {
  app = spawn(process.argv[2], [`--remote-debugging-port=${PORT}`, `--user-data-dir=${memory}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { stdio: 'inherit' });
  await wait(6000);
}
const stop = async () => { app.kill(); await wait(3000); };

try {
  await start();
  await watchAFilm(page, { server: '127.0.0.1', toMovies: '[...document.querySelectorAll(".sidebar-item")].find(it => it.title === "Movies").click()' });
  await stop();
  await start();
  await page.until('still signed in after a restart', 'Boolean(document.querySelector(".sidebar"))');
  await page.until('the app says its version', '/^\\d+\\.\\d+\\.\\d+$/.test(OrionApp.version())');
  console.log('all good');
} finally {
  await stop();
}
process.exit(0);
