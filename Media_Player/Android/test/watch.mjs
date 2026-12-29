// Watches a film with the Android app on an emulator:  node watch.mjs app-debug.apk
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Page, wait, watchAFilm } from '../../../.github/watch-a-film.mjs';

const APP = 'com.orion.mobile', PORT = 9222, COMPUTER = '10.0.2.2';      // what an emulator calls the computer it runs on
const adb = (...words) => execFileSync('adb', words, { maxBuffer: 1 << 26 });
let shot = 0;
const page = new Page(PORT, name => {
  writeFileSync(`shots/${++shot}-${name}.png`, adb('exec-out', 'screencap', '-p'));
  if (name === 'failed') writeFileSync('shots/crash.txt', adb('logcat', '-d', '-t', '4000').toString().split('\n').filter(line => /AndroidRuntime|DEBUG|chromium|ActivityManager|lowmemory|orion/i.test(line)).slice(-200).join('\n'));
});
const back = async () => { adb('shell', 'input', 'keyevent', 'BACK'); await wait(1500); };
async function start() {
  adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`);
  await wait(4000);
  adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${adb('shell', 'pidof', APP).toString().trim()}`);
}

adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed');      // else Android's own tip gets the first Back
adb('install', '-r', process.argv[2]);
await start();
await watchAFilm(page, { server: COMPUTER, toMovies: '[...document.querySelectorAll(".phone-bar button")].find(b => b.textContent === "Movies").click()' });
await page.until('sideways', 'innerWidth > innerHeight');
await back();
if (await page.run('Boolean(document.querySelector(".player-overlay"))')) await back();
await page.until('Back closes the player', '!document.querySelector(".player-overlay")');
adb('shell', 'am', 'force-stop', APP);
await start();
await page.until('still signed in after a restart', 'Boolean(document.querySelector(".phone-bar"))');
await page.until('the app says its version', '/^\\d+\\.\\d+\\.\\d+$/.test(OrionApp.version())');
await page.crash();
await page.until('the page comes back when Android ends it', 'Boolean(document.querySelector(".phone-bar"))');
page.picture('again');
console.log('all good');
