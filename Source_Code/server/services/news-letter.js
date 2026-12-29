'use strict';
/**
 * The weekly email of what is new: to everybody with an email address, only what they may watch, through the owner's own mail account.
 *
 * Off until an admin turns it on; each person can say no for themself.
 */
const { KeptFile } = require('./kept-file');

const WEEK = 7 * 24 * 60 * 60 * 1000;
const MOST = 20;                        // titles of one kind in a letter
const PAUSE = 2000;                     // between two letters, so a mail server doesn't take it for spam
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const added = item => Date.parse(item.addedAt) || 0;
const list = lines => [...lines.slice(0, MOST).map(line => `- ${line}`), ...(lines.length > MOST ? [`- and ${lines.length - MOST} more`] : [])];
const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;

class NewsLetter {
  /** people(), library() → { movies, tvShows }, sees(user, item, type), post: { setUp, account, deliver } as PasswordResets. */
  constructor({ file, people, library, sees, post, now = Date.now, pause = PAUSE, mistake = message => new Error(message) }) {
    Object.assign(this, { kept: new KeptFile(file, { on: false, day: 5, time: '17:00', off: [], lastSent: 0, lastResult: '' }), people, library, sees, post, now, pause, mistake });
  }

  get choice() { return this.kept.read(); }

  gets(user) { return Boolean(user.email) && !this.choice.off.includes(user.id); }

  settings() {
    const { on, day, time, lastSent, lastResult } = this.choice;
    return { on, day, time, lastSent, lastResult, canMail: this.post.setUp.includes('email'), people: this.people().map(user => ({ id: user.id, name: user.name, hasEmail: Boolean(user.email), gets: this.gets(user) })) };
  }

  save({ on, day, time }) {
    const known = this.choice;
    if (on && !this.post.setUp.includes('email')) throw this.mistake('Set up email under Users > Passwords first.');
    if (!CLOCK.test(time)) throw this.mistake('Choose a time.');
    this.kept.write({ ...known, on: Boolean(on), day: Math.min(6, Math.max(0, Math.round(Number(day)) || 0)), time, ...(on && !known.on && { lastSent: 0 }) });
    return this.settings();
  }

  choose(userId, wants) { const known = this.choice, off = known.off.filter(id => id !== userId); this.kept.write({ ...known, off: wants ? off : [...off, userId] }); }

  /** { subject, text } for one person, or null when there is nothing new for them. */
  letter(user, since) {
    const { movies, tvShows } = this.library(), fresh = (items, type) => items.filter(item => added(item) > since && this.sees(user, item, type));
    const films = fresh(movies, 'movies').sort((a, b) => added(b) - added(a)).map(({ title, year }) => `${title}${year ? ` (${year})` : ''}`);
    const shows = new Map();
    for (const { seriesTitle, title } of fresh(tvShows, 'tvShows')) shows.set(seriesTitle || title, (shows.get(seriesTitle || title) || 0) + 1);
    if (!films.length && !shows.size) return null;
    const known = new Set(tvShows.filter(item => added(item) <= since).map(({ seriesTitle, title }) => seriesTitle || title));
    const episodes = [...shows].sort(([a, m], [b, n]) => known.has(a) - known.has(b) || n - m).map(([name, number]) => `${name}: ${count(number, 'new episode')}${known.has(name) ? '' : ' (new show)'}`);
    const { address } = this.post.account;
    return {
      subject: `New on Orion: ${[films.length && count(films.length, 'movie'), shows.size && count(shows.size, 'show')].filter(Boolean).join(' and ')}`,
      text: [`Hello ${user.name},`, '', 'This is new on Orion since last week.', ...(films.length ? ['', 'Movies', ...list(films)] : []), ...(episodes.length ? ['', 'Shows', ...list(episodes)] : []),
        ...(address ? ['', `Watch: ${address}`] : []), '', 'No more of these? Turn it off in Orion: the shield next to your name, "Sign-in safety".'].join('\n'),
    };
  }

  /** Sends one letter to one person now, to see what it looks like. */
  async test(user) {
    if (!user.email) throw this.mistake('Enter your own email address under Users first.');
    const letter = this.letter(user, this.now() - WEEK) || { subject: 'New on Orion', text: `Hello ${user.name},\n\nNothing new came this week, so nobody would get a letter.` };
    await this.post.deliver(user, 'email', letter.subject, letter.text);
  }

  async send() {
    const since = this.now() - WEEK, went = { sent: 0, failed: 0 };
    this.kept.write({ ...this.choice, lastSent: this.now() });                         // before the first letter: never twice, even after a crash
    for (const user of this.people().filter(person => this.gets(person))) {
      const letter = this.letter(user, since);
      if (!letter) continue;
      try { await this.post.deliver(user, 'email', letter.subject, letter.text); went.sent++; } catch (error) { went.failed++; console.warn('[Letter]', error.message); }
      await new Promise(resolve => setTimeout(resolve, this.pause));
    }
    const lastResult = went.sent || went.failed ? `Sent to ${count(went.sent, 'person').replace('persons', 'people')}${went.failed ? `, ${went.failed} failed` : ''}` : 'Nothing new, nothing sent';
    this.kept.write({ ...this.choice, lastResult });
    return went;
  }

  /** Whether it is time: the chosen day and hour, once a week, and not hours late after Orion was off. */
  isDue(moment = new Date(this.now())) {
    const { on, day, time, lastSent } = this.choice, [hour, minute] = time.split(':').map(Number), late = moment.getHours() * 60 + moment.getMinutes() - hour * 60 - minute;
    return on && moment.getDay() === day && late >= 0 && late < 180 && this.now() - lastSent > WEEK / 2;
  }

  start() { setInterval(() => { if (this.isDue()) this.send().catch(error => console.warn('[Letter]', error.message)); }, 60 * 1000).unref(); }
}

module.exports = { NewsLetter };
