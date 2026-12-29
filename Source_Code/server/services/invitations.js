'use strict';
/**
 * Invitations to the library: an admin says what somebody may watch, and they get a link where they choose their own name
 * and password and find the apps. A link makes one user, never an admin, and is over after a week.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { isAddress, asPhone } = require('./password-resets');

const WEEK = 7 * 24 * 60 * 60 * 1000;
const MOST = 100;
const LONGEST_NAME = 40;
const KINDS = ['movies', 'tvShows', 'music', 'musicVideos', 'liveChannels', 'iptvChannels'];
const APPS = 'https://github.com/rpoltera/Orion/tree/main/Media_Player';
const digest = token => crypto.createHash('sha256').update(String(token)).digest('hex');
const need = (right, complaint) => { if (!right) throw new Error(complaint); };
const trimmed = value => String(value ?? '').trim();
const isSite = value => /^https?:\/\/[^\s/]+$/.test(value);

/** What the new user gets: everything, or whole parts of the library. */
function accessOf({ all, whole }) {
  if (all === true) return { all: true };
  const kinds = KINDS.filter(kind => Array.isArray(whole) && whole.includes(kind));
  need(kinds.length, 'Choose at least one part of the library.');
  return { all: false, liveTv: 'chosen', whole: kinds };
}

const letter = ({ name, by }, link, address, until) => `Hello${name ? ` ${name}` : ''}, ${by} invited you to watch on Orion.

1. Choose your name and password. This link works once, until ${new Date(until).toDateString()}:
${link}

2. Get the app for your phone, TV or computer:
${APPS}
When the app asks for the server, enter ${address}`;

class Invitations {
  /** post: sends words by email or text message, see PasswordResets. address(): where Orion is reached from outside. */
  constructor({ file, post, address = () => '', now = Date.now }) { Object.assign(this, { file, post, address, now }); }

  get kept() {
    let kept = {};
    try { kept = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* nobody was invited yet */ }
    return { address: kept.address || this.address() || this.post.account.address, roku: kept.roku || '', list: (kept.list || []).filter(({ until }) => until > this.now()) };
  }

  keep(kept) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.part`, JSON.stringify(kept), { mode: 0o600 });
    fs.renameSync(`${this.file}.part`, this.file);
  }

  /** For the admin's page. A link is only shown when it is made. */
  shown() {
    const { address, roku, list } = this.kept;
    return { address, roku, ways: this.post.setUp, invitations: list.map(({ digest: _, ...invitation }) => invitation) };
  }

  /** Invites somebody. Answers the link, and the way it was sent: email, text, or link when the admin passes it on. */
  async create(asked, by) {
    const { list } = this.kept;
    need(list.length < MOST, 'There are too many open invitations. Cancel some first.');
    const address = trimmed(asked.address).replace(/\/+$/, ''), roku = trimmed(asked.roku);
    need(isSite(address), 'Enter the address people open Orion at, like https://orion.example.com.');
    need(!roku || /^https:\/\/\S+$/.test(roku), 'The Roku link starts with https://.');
    const invitation = {
      id: crypto.randomUUID(), by, name: trimmed(asked.name).slice(0, LONGEST_NAME), email: trimmed(asked.email), phone: trimmed(asked.phone),
      way: ['email', 'text'].includes(asked.way) ? asked.way : 'link', access: accessOf(asked.access || {}), maxRating: trimmed(asked.maxRating) || null, joined: '',
    };
    need(!invitation.email || isAddress(invitation.email), 'That is not an email address.');
    need(!invitation.phone || asPhone(invitation.phone), 'That is not a mobile number. Start with + and the country code outside the US.');
    return this.send(invitation, { address, roku });
  }

  /** The same invitation with a new link; the old one stops working. */
  async renew(id) {
    const { address, roku, list } = this.kept, invitation = list.find(known => known.id === id);
    need(invitation, 'This invitation is over.');
    need(!invitation.joined, `${invitation.joined} has joined already.`);
    return this.send(invitation, { address, roku });
  }

  async send(invitation, { address, roku }) {
    const token = crypto.randomBytes(32).toString('hex'), until = this.now() + WEEK, link = `${address}/#invite=${token}`;
    if (invitation.way !== 'link') await this.post.deliver(invitation, invitation.way, `${invitation.by} invited you to Orion`, letter(invitation, link, address, until));
    const { list } = this.kept;          // read again: sending takes a moment
    this.keep({ address, roku, list: [...list.filter(({ id }) => id !== invitation.id), { ...invitation, digest: digest(token), until }] });
    return { link, way: invitation.way };
  }

  cancel(id) { const { list, ...rest } = this.kept; this.keep({ ...rest, list: list.filter(known => known.id !== id) }); }

  /** The invitation a link belongs to, or undefined when it is too old, cancelled or made up. */
  find(token) {
    const mine = Buffer.from(digest(token));
    return this.kept.list.find(known => crypto.timingSafeEqual(Buffer.from(known.digest), mine));
  }

  /** What the guest's page shows; also after joining, to get the app on another device. */
  welcome(token) {
    const invitation = this.find(token);
    return invitation && { by: invitation.by, name: invitation.name, joined: invitation.joined, roku: this.kept.roku };
  }

  /** The link is used: it only leads to the apps from now on. */
  use(id, joined) { const { list, ...rest } = this.kept; this.keep({ ...rest, list: list.map(known => (known.id === id ? { ...known, joined } : known)) }); }
}

module.exports = { Invitations, LONGEST_NAME };
