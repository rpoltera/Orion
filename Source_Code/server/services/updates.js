'use strict';
/**
 * Tells administrators when a newer Orion is on GitHub. Orion compares its own version.json with the one there, once a day.
 * Nothing about this Orion is sent, and nothing is installed.
 */
const fs = require('fs');
const path = require('path');
const { updateSteps } = require('./update-steps');

const NEWEST = 'https://raw.githubusercontent.com/rpoltera/Orion/main/Source_Code/server/version.json';
const HOUR = 3600e3;
const SETTLE = 2 * HOUR;          // GitHub needs a while to build and try the Docker image and the installers
const MOST = 30;
const FOLDER = 'https://github.com/rpoltera/Orion/raw/main/Media_Player';
const APP_FILES = { android: `${FOLDER}/Android/orion-android.apk`, googletv: `${FOLDER}/Google_TV/orion-google-tv.apk`, firetv: `${FOLDER}/Fire_TV/orion-fire-tv.apk` };
const APPS = ['android', 'computer', 'googletv', 'firetv', 'lg', 'samsung'];      // Roku and iPhone get theirs from a store

const parts = version => String(version).split('.').map(Number);
const isVersion = version => /^\d{1,4}\.\d{1,4}\.\d{1,5}$/.test(version);
/** Above 0 when a is newer than b. */
const compare = (a, b) => { const [left, right] = [parts(a), parts(b)]; return left.map((part, i) => part - right[i]).find(Boolean) || 0; };

/** Only what is expected, because it comes from outside. */
function tidy(found) {
  if (!isVersion(found?.version)) throw new Error('GitHub’s answer has no version in it.');
  const changes = (Array.isArray(found.changes) ? found.changes : []).filter(change => isVersion(change?.version) && typeof change.text === 'string');
  const apps = Object.fromEntries(APPS.filter(app => isVersion(found.apps?.[app])).map(app => [app, found.apps[app]]));
  return { version: found.version, apps, appsDate: Date.parse(found.appsDate) || 0, date: Date.parse(found.date) || 0, changes: changes.slice(0, MOST).map(({ version, text }) => ({ version, text: text.slice(0, 300) })) };
}

class Updates {
  constructor({ file, own = path.join(__dirname, '..', 'version.json'), look = fetch, steps = updateSteps, now = Date.now }) { Object.assign(this, { file, own, look, steps, now }); }

  read(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } }

  get version() { const { version } = this.read(this.own); return isVersion(version) ? version : '0.0.0'; }

  /** Asks GitHub. Throws when it does not answer, so the scheduler can say so. */
  async check() {
    const answer = await this.look(NEWEST, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Orion' } });
    if (!answer.ok) throw new Error(`GitHub answered with error ${answer.status}.`);
    fs.writeFileSync(`${this.file}.part`, JSON.stringify({ ...tidy(await answer.json()), checkedAt: this.now() }));
    fs.renameSync(`${this.file}.part`, this.file);
    return this.news();
  }

  /** The newest version of each app, so that an app can tell its owner. What came with this Orion counts too. */
  get apps() {
    const own = this.read(this.own).apps || {}, { apps = {}, appsDate = 0 } = this.read(this.file);
    const found = this.now() - appsDate > SETTLE ? apps : {};
    return Object.fromEntries(APPS.map(app => [app, [own[app], found[app]].filter(isVersion).sort(compare).pop()]).filter(([, version]) => version));
  }

  news() {
    const { version } = this, { version: latest = version, date = 0, changes = [], checkedAt = null } = this.read(this.file);
    const isNew = compare(latest, version) > 0 && this.now() - date > SETTLE;
    return { version, checkedAt, isNew, latest: isNew ? latest : version, changes: isNew ? changes.filter(change => compare(change.version, version) > 0) : [] };
  }

  async shown() { const news = this.news(); return { ...news, steps: news.isNew ? await this.steps() : null }; }
}

module.exports = { Updates, APP_FILES };
