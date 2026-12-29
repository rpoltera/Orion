'use strict';
/**
 * Whether Orion can be reached from outside the home. Orion opens its own address with a word only it knows and sees whether
 * the word arrives; where the way leads through the router's port, a public service tries that port. Nothing is changed.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const probes = require('./outside-probes');
const { reasonFor, isSilent } = require('./outside-reasons');

const isSite = value => /^https?:\/\/[^\s/?#]+$/i.test(value);

class OutsideCheck {
  /** port(): where players connect. look: the probes, exchangeable for a test. */
  constructor({ file, port, look = probes, now = Date.now }) { Object.assign(this, { file, port, look, now, words: new Set(), arrived: new Set(), running: null }); }

  get kept() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return {}; } }

  keep(change) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.part`, JSON.stringify({ ...this.kept, ...change }), { mode: 0o600 });
    fs.renameSync(`${this.file}.part`, this.file);
  }

  shown() { const { address = '', last = null, router = '' } = this.kept; return { address, last, checking: Boolean(this.running), rule: { ...this.rule(address), router, system: this.look.system() } }; }

  /** What the owner's router has to pass on: the outside port, and the computer and port it leads to. */
  rule(address) {
    const site = address ? new URL(address) : null, isSecure = site?.protocol === 'https:', port = this.port();
    return { port, home: this.look.homeAddress(), outsidePort: Number(site?.port) || (isSecure ? 443 : site ? 80 : port), throughProxy: isSecure };
  }

  /** The address to hand out: the owner's own, or the one that was found to work. */
  get best() { const { address, last } = this.kept; return address || (last?.state === 'reachable' ? last.address : ''); }

  setAddress(value) {
    const address = String(value ?? '').trim().replace(/\/+$/, '');
    if (address && !isSite(address)) throw new Error('Enter the whole address, like https://orion.example.com.');
    if (address !== (this.kept.address || '')) this.keep({ address, last: null });
  }

  /** Notices Orion's own visit. Stands before everything that could turn a visitor away. */
  middleware() {
    return (req, _, next) => {
      const word = req.path === '/api/health' && req.query.check;
      if (word && this.words.has(word)) this.arrived.add(word);
      next();
    };
  }

  /** Two people asking at once get the same answer. */
  check() { this.running ||= this.run().finally(() => { this.running = null; }); return this.running; }

  async run() {
    const { address = '' } = this.kept, facts = await this.gather(address);
    const works = facts.isOutside && (facts.arrived || (facts.open === true && isSilent(facts.visit)));
    const last = {
      at: this.now(), address: facts.target, secure: facts.target.startsWith('https:'), checks: this.checks(facts, works),
      state: works ? 'reachable' : 'unreachable', sure: works ? facts.arrived : true, reason: works ? null : reasonFor(facts),
    };
    if (last.reason?.id === 'unsure') last.state = 'unsure';
    if ((this.kept.address || '') === address) this.keep({ last, router: facts.router });           // not when it was changed meanwhile
    return last;
  }

  async gather(address) {
    const { look } = this, { port, home, outsidePort } = this.rule(address), own = Boolean(address);
    const [internet, hops] = await Promise.all([look.publicAddress(), look.wayOut()]);
    const target = address || (internet && `http://${internet}:${port}`), site = target ? new URL(target) : null, host = site?.hostname || '';
    const names = own ? await look.addressesOf(host) : [internet].filter(Boolean);
    const isOutside = names.some(name => look.kindOf(name) === 'public');
    const { arrived, ...visit } = site && names.length ? await this.visit(target) : { arrived: false };
    // Many routers do not let a visit from inside go out and come back, so the port gets a try from outside.
    const open = internet && names.includes(internet) && !arrived ? await look.portOpen(outsidePort) : arrived && isOutside ? true : null;
    const router = look.kindOf(hops[0] || '') === 'home' ? hops[0] : '';
    return { own, port, outsidePort, home, router, internet, hops, target, host, names, isOutside, arrived, visit, open };
  }

  async visit(target) {
    const word = crypto.randomBytes(16).toString('hex');
    this.words.add(word);
    try { return { ...await this.look.visit(`${target}/api/health?check=${word}`), arrived: this.arrived.has(word) }; } finally { this.words.delete(word); this.arrived.delete(word); }
  }

  /** What was looked at, for the page: ok is true, false, or null when it could not be told. */
  checks({ own, internet, host, names, isOutside, hops, open, arrived, visit, port, outsidePort, home }, works) {
    const shared = hops.some(hop => this.look.kindOf(hop) === 'carrier') || hops.slice(1).some(hop => this.look.kindOf(hop) === 'home');
    return [
      { label: 'Orion is running', ok: true, detail: `${home || 'this computer'}, port ${port}` },
      { label: 'This server is on the internet', ok: Boolean(internet), detail: internet },
      ...(own ? [{ label: 'The name leads to an address outside', ok: isOutside, detail: names[0] || `${host} is unknown` }] : []),
      ...(!works || !own ? [{ label: 'Your router is directly on the internet', ok: shared ? false : hops.length > 1 || null, detail: hops.join(' → ') }] : []),
      { label: own ? 'The address answers from outside' : `Port ${outsidePort} is open from outside`, ok: works ? true : own ? Boolean(visit.status) : open, detail: visit.status ? `answer ${visit.status}` : isSilent(visit) ? 'no answer' : visit.code || '' },
      { label: 'It is this Orion that answers', ok: arrived || (works ? null : false), detail: '' },
    ];
  }
}

module.exports = { OutsideCheck };
