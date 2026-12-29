// The test every app has to pass: find Orion, sign in, and play a film (see test-orion.sh). It drives the app's page
// through the debugging port of Chromium; each app's own test only starts the app and says what differs.
const wait = ms => new Promise(done => setTimeout(done, ms));
export { wait };

export class Page {
  constructor(port, picture) { this.address = `http://127.0.0.1:${port}/json`; this.picture = picture; }

  /** The value of a line of JavaScript in the page the app now shows. */
  async run(code) {
    const pages = await (await fetch(this.address)).json();
    const line = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
    await new Promise((open, fail) => { line.onopen = open; line.onerror = fail; });
    const answer = await new Promise(done => {
      line.onmessage = message => done(JSON.parse(message.data));
      line.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true, userGesture: true } }));
    });
    line.close();
    if (!answer.result || answer.result.exceptionDetails) throw new Error(JSON.stringify(answer));
    return answer.result.result.value;
  }

  /** Ends the page the way a phone short of memory does. */
  async crash() {
    const pages = await (await fetch(this.address)).json();
    const line = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
    await new Promise((open, fail) => { line.onopen = open; line.onerror = fail; });
    line.send(JSON.stringify({ id: 1, method: 'Page.crash' }));
    await wait(3000);
    line.close();
  }

  async until(what, code, seconds = 40) {
    for (let i = 0; i < seconds; i++) {
      if (await this.run(code).catch(() => false)) { console.log('ok:', what); return; }
      await wait(1000);
    }
    await this.picture('failed');
    throw new Error(`Never seen: ${what}. The page: ${await this.run('location.href + " " + document.body.innerText.slice(0, 600)').catch(e => e.message)}`);
  }

  press(words) {
    return this.run(`(() => { const it = [...document.querySelectorAll('button')].find(b => new RegExp(${JSON.stringify(words)}, 'i').test(b.textContent.trim())); it?.click(); return Boolean(it); })()`);
  }

  async type(field, text) {
    const typed = await this.run(`(() => { const it = document.querySelector(${JSON.stringify(field)}); if (!it) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(it, ${JSON.stringify(text)}); it.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await wait(300);
    return typed;
  }
}

/** @param server Orion's computer, as the app has to call it. @param toMovies code that opens the Movies page. */
export async function watchAFilm(page, { server, toMovies }) {
  await page.until('the page that asks for the address', 'Boolean(document.getElementById("address"))');
  await page.picture('setup');
  await page.type('#address', `${server}:9`);
  await page.press('connect');
  await page.until('a wrong address is refused', '/No Orion answers/.test(document.body.innerText)');
  await page.type('#address', `${server}:3001`);          // the server's page: the app must go to the player's
  await page.press('connect');
  await page.until('Orion\'s player', 'location.port === "3010"');
  await page.until('the sign-in', 'Boolean(document.querySelector("input"))');
  await page.picture('sign-in');
  if (!await page.type('input[autocomplete="username"]', 'Tester')) await page.press('tester');
  await page.type('input[type="password"]', 'a-test-only-1');
  await page.press('^sign in');
  await page.until('the pages of the player', 'Boolean(document.querySelector(".sidebar"))');
  await page.until('no page wider than the screen', 'document.documentElement.scrollWidth <= innerWidth');
  await wait(3000);
  await page.picture('home');
  await page.run(toMovies);
  await page.until('the film', '/Color Bars/.test(document.body.innerText)');
  await page.picture('movies');
  await page.until('its Play button', `[...document.querySelectorAll('button')].some(it => /^play/i.test(it.textContent.trim()))`);
  await page.press('^play');
  await page.until('the film plays', '(() => { const v = document.querySelector(".player-stage video"); return Boolean(v) && v.currentTime > 2 && v.videoWidth > 0; })()', 60);
  // By itself only when the film starts within seconds of the click, which a slow test computer does not manage.
  if (!await page.run('Boolean(document.fullscreenElement)')) await page.run('document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true }))');
  await page.until('on the whole screen', 'Boolean(document.fullscreenElement)');
  await page.picture('playing');
}
