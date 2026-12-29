'use strict';
/**
 * Two-step sign-in: besides the password, a code from an authenticator app that changes every 30 seconds (RFC 6238).
 * Each person turns it on for themself. A code works once; spare codes help when the phone is lost, and an admin can turn it off.
 */
const { createHash, createHmac, randomBytes, timingSafeEqual } = require('crypto');
const { KeptFile } = require('./kept-file');

const STEP = 30 * 1000;
const DIGITS = 6;
const EARLY_OR_LATE = 1;                 // steps a phone's clock may be off
const SPARE_CODES = 8;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const digest = code => createHash('sha256').update(code).digest('hex');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const plain = code => String(code ?? '').replace(/[\s-]/g, '').toLowerCase();

function toBase32(bytes) {
  const bits = [...bytes].map(byte => byte.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g).map(five => ALPHABET[parseInt(five.padEnd(5, '0'), 2)]).join('');
}
function fromBase32(text) {
  const bits = [...text].map(letter => ALPHABET.indexOf(letter).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
}

/** The code of one 30-second step. */
function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest(), from = mac[19] & 15;
  return String((mac.readUInt32BE(from) & 0x7fffffff) % 10 ** DIGITS).padStart(DIGITS, '0');
}

class TwoStep {
  constructor({ file, now = Date.now }) { this.kept = new KeptFile(file, { people: {} }); this.now = now; }

  isOn(userId) { return Boolean(this.kept.read().people[userId]?.on); }

  /** Everybody who has it on. */
  get people() { return Object.entries(this.kept.read().people).filter(([, one]) => one.on).map(([id]) => id); }

  put(userId, one) {
    const { people } = this.kept.read();
    if (one) people[userId] = one; else delete people[userId];
    this.kept.write({ people });
  }

  /** A new secret for the authenticator app. It counts only after confirm(). */
  begin(user) {
    if (this.isOn(user.id)) throw new Error('Two-step sign-in is on already.');
    const secret = toBase32(randomBytes(20)), label = encodeURIComponent(user.name.normalize('NFKD').replace(/[^\w .-]/g, '').trim().slice(0, 20) || 'me');
    this.put(user.id, { on: false, secret });
    return { secret, link: `otpauth://totp/Orion:${label}?secret=${secret}&issuer=Orion` };
  }

  /** The first right code turns it on. Answers the spare codes, which are shown this once. */
  confirm(userId, code) {
    const one = this.kept.read().people[userId];
    if (!one || one.on) throw new Error('Start again.');
    const step = this.stepOf(one, code);
    if (step === null) throw new Error('That code is not right. Check that the clock of your phone is right, and type the newest code.');
    const spare = Array.from({ length: SPARE_CODES }, () => randomBytes(4).toString('hex'));
    this.put(userId, { on: true, secret: one.secret, used: step, spare: spare.map(digest) });
    return spare.map(code => `${code.slice(0, 4)}-${code.slice(4)}`);
  }

  /** The step a code belongs to, or null when it is wrong or was used before. */
  stepOf({ secret, used = -1 }, code) {
    const typed = plain(code), now = Math.floor(this.now() / STEP);
    if (!/^\d{6}$/.test(typed)) return null;
    for (let step = now - EARLY_OR_LATE; step <= now + EARLY_OR_LATE; step++) if (step > used && same(codeAt(secret, step), typed)) return step;
    return null;
  }

  /** Whether this code lets somebody in; it is used up then. */
  accepts(userId, code) {
    const one = this.kept.read().people[userId];
    if (!one?.on) return false;
    const step = this.stepOf(one, code);
    if (step !== null) { this.put(userId, { ...one, used: step }); return true; }
    const typed = digest(plain(code)), spare = one.spare.filter(known => !same(known, typed));
    if (spare.length === one.spare.length) return false;
    this.put(userId, { ...one, spare });
    return true;
  }

  spareLeft(userId) { return this.kept.read().people[userId]?.spare?.length || 0; }

  turnOff(userId) { this.put(userId, null); }
}

module.exports = { TwoStep, codeAt };
