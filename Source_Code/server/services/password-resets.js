'use strict';
/**
 * Password resets, the way the owner chose: links that work once and for an hour, sent straight to the user by email or
 * text message, or new passwords set by an admin, which needs no account anywhere.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { sendMail, isAddress } = require('./smtp');
const { sendText, asPhone } = require('./sms');

const HOUR = 60 * 60 * 1000;
const NOTHING = { address: '', host: '', port: 465, user: '', password: '', from: '', smsAccount: '', smsToken: '', smsFrom: '' };
const digest = token => crypto.createHash('sha256').update(String(token)).digest('hex');
const need = (right, complaint) => { if (!right) throw new Error(complaint); };

/** Each way a link can go: which account it needs, where it reaches a user, and how it is sent. */
const WAYS = {
  email: {
    isSetUp: account => Boolean(account.host && account.from),
    reach: ({ email }) => (isAddress(email) ? email : ''),
    check(account) {
      need(/^[\w.-]+$/.test(account.host), 'Enter the mail server without http, like smtp.gmail.com.');
      need(isAddress(account.from), 'Enter the email address the links come from.');
    },
    send: ({ mail }, account, to, subject, text) => mail(account, { to, subject, text }),
  },
  text: {
    isSetUp: account => Boolean(account.smsAccount && account.smsToken && account.smsFrom),
    reach: ({ phone }) => asPhone(phone),
    check(account) {
      need(/^AC[0-9a-f]{32}$/i.test(account.smsAccount), 'Enter the Twilio Account SID. It starts with AC.');
      need(account.smsToken, 'Enter the Twilio Auth Token.');
      need(asPhone(account.smsFrom), 'Enter the phone number the texts come from.');
    },
    send: ({ sms }, account, to, subject, text) => sms(account, { to, text }),
  },
};
/** A secret left empty means: the one already known. It never moves to another account. */
const SECRETS = { password: 'host', smsToken: 'smsAccount' };

class PasswordResets {
  constructor({ file, send = sendMail, text = sendText, now = Date.now }) { Object.assign(this, { file, now, senders: { mail: send, sms: text } }); }

  get account() {
    let known = {};
    try { known = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* nothing chosen yet */ }
    return { ...NOTHING, byAdmin: !known.host && !known.smsAccount, ...known };
  }

  /** Whether an admin sets new passwords instead of having a link sent. */
  get byAdmin() { return this.account.byAdmin; }

  /** The ways something can be sent at all. */
  get setUp() { const { account } = this; return Object.keys(WAYS).filter(way => WAYS[way].isSetUp(account)); }

  /** The ways a reset link can go now. */
  get ways() { const { account } = this; return account.address && !account.byAdmin ? this.setUp : []; }

  /** What a settings page may show: never a secret itself. */
  shown() {
    const { password, smsToken, ...rest } = this.account;
    return { ...rest, hasPassword: Boolean(password), hasSmsToken: Boolean(smsToken), ways: this.ways };
  }

  /** Setting passwords by hand keeps the accounts for later. */
  save(asked) { return this.keep(asked.byAdmin === true ? { ...this.account, byAdmin: true } : this.checked(asked)); }

  /** The accounts as they will be kept. An empty mail server or an empty Twilio account turns that way off. */
  checked(asked) {
    const known = this.account, next = { ...NOTHING, byAdmin: false };
    for (const key of Object.keys(NOTHING)) next[key] = String(asked[key] ?? '').trim();
    next.port = Number(next.port) || NOTHING.port;
    next.address = next.address.replace(/\/+$/, '');
    for (const [secret, owner] of Object.entries(SECRETS)) next[secret] = !next[owner] ? '' : String(asked[secret] || (next[owner] === known[owner] ? known[secret] : ''));
    if (next.host) WAYS.email.check(next);
    if (next.smsAccount) { WAYS.text.check(next); next.smsFrom = asPhone(next.smsFrom); }
    need(next.host || next.smsAccount, 'Set up email or text messages, or let an admin set new passwords.');
    need(/^https?:\/\/[^\s/]+$/.test(next.address), 'Enter the address people open Orion at, like https://orion.example.com.');
    return next;
  }

  keep(next) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.part`, JSON.stringify(next), { mode: 0o600 });
    fs.renameSync(`${this.file}.part`, this.file);
    return this.shown();
  }

  /** Sends words to somebody by email or as a text message. */
  async deliver(contact, way, subject, text) {
    need(this.setUp.includes(way), `Set up ${way === 'text' ? 'text messages' : 'email'} under Passwords first, or copy the link.`);
    const to = WAYS[way].reach(contact);
    need(to, way === 'text' ? 'Enter a mobile number.' : 'Enter an email address.');
    await WAYS[way].send(this.senders, this.account, to, subject, text);
  }

  /**
   * Sends this user a link and nobody else: the admin who asked never sees it. Only a fingerprint of it is kept,
   * and the password stays the same until the link is used. Answers the way it went.
   */
  async sendLink(user, asked) {
    need(this.ways.length, 'Set up email or text messages under Passwords first.');
    const way = this.ways.filter(name => WAYS[name].reach(user)).find((name, _, all) => name === asked || !all.includes(asked));
    need(way, `${user.name} has no ${this.ways.map(name => (name === 'email' ? 'email address' : 'mobile number')).join(' or ')} yet.`);
    const { account } = this, token = crypto.randomBytes(32).toString('hex');
    await this.deliver(user, way, 'A password reset has been sent',
      `Hello ${user.name}, a password reset has been sent for your Orion account. Choose a new password here, once, within an hour:\n${account.address}/?reset=${token}\nIf you did not expect this, ignore it: your password stays the same.`);
    user.reset = { digest: digest(token), until: this.now() + HOUR };
    return way;
  }

  async test(way, to) {
    const { account } = this;
    need(this.ways.includes(way), 'Save it first.');
    const where = WAYS[way].reach({ email: to, phone: to });
    need(where, way === 'email' ? 'Enter an email address for the test.' : 'Enter a mobile number for the test.');
    await WAYS[way].send(this.senders, account, where, 'A test from Orion', 'This is the test from your Orion server. Password resets will arrive the same way.');
  }

  /** The user a link belongs to, or undefined when it is used, too old or made up. */
  owner(users, token) {
    const mine = digest(token);
    return users.find(({ reset }) => reset && reset.until > this.now() && crypto.timingSafeEqual(Buffer.from(reset.digest), Buffer.from(mine)));
  }
}

module.exports = { PasswordResets, isAddress, asPhone };
