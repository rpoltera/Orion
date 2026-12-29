'use strict';
/** Sends one plain text email through the owner's mail account. */
const net = require('net');
const os = require('os');
const tls = require('tls');

const IMPLICIT_TLS = 465, PATIENCE = 20000;
const ADDRESS = /^[^\s@<>"',;:\\]+@[^\s@<>"',;:\\]+\.[^\s@<>"',;:\\]+$/;
const isAddress = value => ADDRESS.test(String(value || ''));

/** A talk with a mail server: say something, get the whole answer. */
class Talk {
  constructor(socket) { this.take(socket); }

  take(socket) {
    this.socket = socket;
    this.heard = '';
    socket.setEncoding('utf8');
    socket.setTimeout(PATIENCE, () => socket.destroy(new Error('The mail server took too long.')));
    socket.on('data', text => { this.heard += text; this.settle(); });
    socket.on('error', error => this.fail(error));
    socket.on('close', () => this.fail(new Error('The mail server hung up.')));
  }

  fail(error) { this.error ||= error; this.waiting?.reject(this.error); this.waiting = null; }

  settle() {
    const end = this.heard.match(/^\d{3}(?: .*)?\r?\n/m);
    if (!this.waiting || !end) return;
    const until = end.index + end[0].length, answer = this.heard.slice(0, until);
    this.heard = this.heard.slice(until);
    this.waiting.resolve(answer);
    this.waiting = null;
  }

  /** Waits for an answer that starts with one of these numbers. */
  async answer(...good) {
    const text = await new Promise((resolve, reject) => {
      if (this.error) return reject(this.error);
      this.waiting = { resolve, reject };
      return this.settle();
    });
    if (!good.includes(Number(text.slice(0, 3)))) throw new Error(`The mail server said: ${text.trim().split(/\r?\n/).pop()}`);
    return text;
  }

  say(line, ...good) { this.socket.write(`${line}\r\n`); return this.answer(...good); }

  /** Goes on encrypted over the same connection. */
  async secure(host) {
    const plain = this.socket;
    plain.removeAllListeners();
    this.take(tls.connect({ socket: plain, servername: net.isIP(host) ? undefined : host }));
    await new Promise((resolve, reject) => { this.socket.once('secureConnect', resolve); this.socket.once('error', reject); });
  }
}

const letter = ({ from, to, subject, text }) => [
  `From: Orion <${from}>`, `To: <${to}>`, `Subject: ${subject.replace(/[\r\n]+/g, ' ')}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
  'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
  ...Buffer.from(text, 'utf8').toString('base64').match(/.{1,76}/g)].join('\r\n');

/** account: { host, port, user, password, from } */
async function sendMail({ host, port, user, password, from }, { to, subject, text }) {
  if (!isAddress(from) || !isAddress(to)) throw new Error('That is not an email address.');
  const talk = new Talk(port === IMPLICIT_TLS ? tls.connect({ host, port, servername: net.isIP(host) ? undefined : host }) : net.connect({ host, port }));
  const hello = () => talk.say(`EHLO ${os.hostname().replace(/[^\w.-]/g, '') || 'orion'}`, 250);
  try {
    await talk.answer(220);
    let offers = await hello();
    if (port !== IMPLICIT_TLS && /STARTTLS/i.test(offers)) {
      await talk.say('STARTTLS', 220);
      await talk.secure(host);
      offers = await hello();
    } else if (port !== IMPLICIT_TLS && password) throw new Error('This mail server has no secure connection, so the password was not sent.');
    if (password) await talk.say(`AUTH PLAIN ${Buffer.from(`\0${user}\0${password}`).toString('base64')}`, 235);
    await talk.say(`MAIL FROM:<${from}>`, 250);
    await talk.say(`RCPT TO:<${to}>`, 250, 251);
    await talk.say('DATA', 354);
    await talk.say(`${letter({ from, to, subject, text })}\r\n.`, 250);
    talk.socket.write('QUIT\r\n');
  } finally { talk.socket.destroySoon?.(); }
}

module.exports = { sendMail, isAddress };
