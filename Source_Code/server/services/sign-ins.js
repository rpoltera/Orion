'use strict';
/**
 * Who signed in where. A sign-in on a device somebody never used before is an alert: it waits for the admin on the Dashboard,
 * and goes by email or text message to the person and the admins when Orion has a mail or text account.
 */
const { createHash, randomUUID } = require('crypto');
const { KeptFile } = require('./kept-file');
const { WatchTimes, kindOf } = require('./watch-times');

const MOST = 200;
const MOST_DEVICES = 50;
const BROWSER = /^[\w-]{16,64}$/;
const signOf = token => createHash('sha256').update(token).digest('hex');

/** The device a sign-in comes from. The apps name themselves, a browser sends the number it keeps, and at home the address is enough. */
function describeDevice(req) {
  const { appId, called, address, atHome, agent } = WatchTimes.traits(req), browser = String(req.body?.browser || '');
  return { key: appId || (BROWSER.test(browser) ? `web-${browser}` : atHome && address ? `at-${address}` : ''), device: called || kindOf(agent), address, away: !atHome };
}

class SignIns {
  /** post: sends words by email or text, see PasswordResets. familiar(user, req): whether this person used that device before sign-ins were kept. describe(req): { key, device, address, away }. */
  constructor({ file, post, describe, familiar = () => false, people = () => [], now = Date.now, log = () => {} }) {
    Object.assign(this, { post, describe, familiar, people, now, log });
    this.kept = new KeptFile(file, { devices: {}, list: [] });
  }

  /** Remembers a sign-in. Answers it; isNew says that nobody knew the device. expected: somebody joining by invitation. */
  note(user, token, req, expected = false) {
    const { key, device, address, away } = this.describe(req);
    const { devices, list } = this.kept.read(), known = devices[user.id] || [];
    const isNew = !expected && !(key && known.includes(key)) && !this.familiar(user, req);
    const entry = { id: randomUUID(), userId: user.id, name: user.name, key, device, address, away, at: this.now(), sign: signOf(token), waits: isNew };
    if (key) devices[user.id] = [key, ...known.filter(other => other !== key)].slice(0, MOST_DEVICES);
    this.kept.write({ devices, list: [entry, ...list].slice(0, MOST) });
    if (isNew) this.tell(user, entry).catch(error => this.log(error.message));
    return { ...entry, isNew };
  }

  async tell(user, { device, address, away, at }) {
    const [way] = this.post.setUp;
    if (!way) return;
    const contact = way === 'email' ? 'email' : 'phone', told = new Set();
    for (const person of [user, ...this.people().filter(({ role }) => role === 'admin')]) {
      if (!person[contact] || told.has(person[contact])) continue;
      told.add(person[contact]);
      const whose = person.id === user.id ? 'your name' : user.name;
      await this.post.deliver(person, way, 'New sign-in on Orion', `Somebody signed in to Orion as ${whose} on a device Orion has not seen before.

Device: ${device}
Where: ${away ? 'away from home' : 'at home'}${address ? ` (${address})` : ''}
When: ${new Date(at).toLocaleString('en-US')}

${person.id === user.id ? 'If that was you, there is nothing to do. If not, tell the owner of this Orion.' : 'If that is not right, open the Dashboard and sign that device out.'}`)
        .catch(error => this.log(error.message));          // the other people still have to hear of it
    }
  }

  /** For one person, or for the admin all of them. token: the sign-in of who looks. The fingerprints stay here. */
  shown(userId, token = '') {
    const mine = signOf(token);
    return this.kept.read().list.filter(entry => !userId || entry.userId === userId).map(({ sign, key: _, ...entry }) => ({ ...entry, here: sign === mine }));
  }

  get waiting() { return this.kept.read().list.filter(({ waits }) => waits).length; }

  /** seen: an admin looked at it. ended: it is signed out, which also makes the device unknown again. Answers the sign-in. */
  settle(id, { seen = false, ended = false }) {
    const { devices, list } = this.kept.read(), entry = list.find(known => known.id === id);
    if (!entry) return null;
    if (ended && entry.key) devices[entry.userId] = (devices[entry.userId] || []).filter(key => key !== entry.key);
    this.kept.write({ devices, list: list.map(known => (known.id === id ? { ...known, waits: known.waits && !seen, ended: ended || known.ended } : known)) });
    return entry;
  }
}

module.exports = { SignIns, signOf, describeDevice };
