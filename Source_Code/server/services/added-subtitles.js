'use strict';
/**
 * Subtitles that are not inside the file: those lying beside it, and those Orion got in the owner's language because there were none.
 *
 * What Orion got is kept in its own data folder, never beside the media. A title nothing was found for is tried again after a week.
 */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { KeptFile } = require('./kept-file');
const { languageName, shortCode } = require('./media-facts');
const { asSrt } = require('./subtitle-finders');

const BESIDE = 1000, GOT = 2000;        // numbers of the tracks, far from those inside the file
const AGAIN = { nothing: 7 * 24 * 3600 * 1000, failed: 3600 * 1000 };
const SECRETS = ['onlineKey', 'onlinePassword', 'speechKey'];
const FIELDS = ['language', 'onlineName', 'speechUrl', 'speechModel', ...SECRETS];
const LONGEST = 300;
const LANGUAGES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'sv', 'no', 'da', 'fi', 'cs', 'hu', 'ro', 'el', 'tr', 'ru', 'uk', 'ar', 'he', 'hi', 'id', 'vi', 'th', 'ja', 'ko', 'zh'];

class AddedSubtitles {
  /** finders: { online, heard } as in subtitle-finders.js. describe(item) answers what a finder needs to know of a title. */
  constructor({ dir, file, finders, facts, describe, now = Date.now, log = () => {}, mistake = message => new Error(message) }) {
    Object.assign(this, { dir, kept: new KeptFile(file, { language: '', show: false }), finders, facts, describe, now, log, mistake });
    this.getting = new Map();           // what is under way
    this.missed = new Map();            // when to try again
    this.line = Promise.resolve();
  }

  get account() { return this.kept.read(); }

  /** The settings for a page: whether a secret is there, never the secret itself. */
  settings() {
    const { account } = this;
    return { language: account.language, show: Boolean(account.show), onlineName: account.onlineName || '', speechUrl: account.speechUrl || '', speechModel: account.speechModel || '',
      saved: SECRETS.filter(name => account[name]), languages: LANGUAGES.map(code => ({ code, name: languageName(code) })) };
  }

  save(wish) {
    const account = { ...this.account, show: Boolean(wish.show) };
    for (const field of FIELDS) if (typeof wish[field] === 'string' && (wish[field].trim() || !SECRETS.includes(field))) account[field] = wish[field].trim().slice(0, LONGEST);
    for (const field of SECRETS) if (wish.forget?.includes?.(field)) delete account[field];
    if (account.language && !LANGUAGES.includes(account.language)) throw this.mistake('Choose a language from the list.');
    if (account.speechUrl && !/^https?:\/\/[^\s/]+/i.test(account.speechUrl)) throw this.mistake('The address of the speech server starts with http:// or https://.');
    this.kept.write(account);
    this.missed.clear();
    return this.settings();
  }

  async test(name) {
    const finder = this.finders[name];
    if (!finder?.isSetUp(this.account)) throw this.mistake('Fill this in and save it first.');
    await finder.test(this.account).catch(error => { throw this.mistake(error.message); });
  }

  fileOf(filePath, language) { return path.join(this.dir, `${crypto.createHash('sha1').update(filePath).digest('hex')}.${language}.srt`); }

  /** "Movie (2020).en.forced.srt" beside "Movie (2020).mkv". */
  async beside(filePath) {
    const base = path.basename(filePath, path.extname(filePath)), folder = path.dirname(filePath);
    const names = (await fsp.readdir(folder).catch(() => [])).filter(name => name.toLowerCase().endsWith('.srt') && (name.slice(0, -4) === base || name.startsWith(`${base}.`))).sort();
    return names.map((name, index) => {
      const parts = name.slice(base.length, -4).toLowerCase().split('.').filter(Boolean), language = parts.map(shortCode).find(code => code && languageName(code)) || '';
      const forced = parts.includes('forced'), sounds = parts.some(part => ['sdh', 'cc', 'hi'].includes(part) && part !== language);
      return { index: BESIDE + index, language, forced, text: true, file: path.join(folder, name), label: [languageName(language) || `File ${index + 1}`, forced && 'Forced', sounds && 'SDH', '(SRT)'].filter(Boolean).join(' ') };
    });
  }

  async tracksOf(filePath) {
    const got = LANGUAGES.map((language, index) => ({ index: GOT + index, language, forced: false, text: true, file: this.fileOf(filePath, language), label: `${languageName(language)} (added)` })).filter(({ file }) => fs.existsSync(file));
    return [...await this.beside(filePath), ...got];
  }

  /** The track in the owner's language, when it is to come on by itself; -1 for none. */
  wanted(subtitles) {
    const { language, show } = this.account;
    return (language && show ? subtitles.find(track => !track.forced && shortCode(track.language) === language)?.index : null) ?? -1;
  }

  isGetting(filePath) { return this.getting.has(`${this.account.language} ${filePath}`); }

  /** Gets subtitles for a title when it has none in the owner's language. Answers whether there are some now. */
  async prepare(item) {
    const { language } = this.account, { filePath } = item || {}, name = `${language} ${filePath}`;
    if (!language || !filePath || this.missed.get(name) > this.now()) return false;
    const { subtitles, sounds, seconds } = await this.facts.of(filePath);
    if (!sounds.length || [...subtitles, ...await this.tracksOf(filePath)].some(track => !track.forced && shortCode(track.language) === language)) return false;
    if (!this.getting.has(name)) {
      const title = { filePath, seconds, spoken: shortCode(sounds[0].language), ...this.describe(item) };
      const work = this.line.then(() => this.get(title, language, name)).finally(() => this.getting.delete(name));
      this.line = work.catch(() => {});
      this.getting.set(name, work);
    }
    return this.getting.get(name);
  }

  async get(title, language, name) {
    let failed = false;
    for (const finder of Object.values(this.finders)) {
      if (!finder.isSetUp(this.account) || !finder.can({ spoken: title.spoken, wanted: language })) continue;
      try {
        const srt = asSrt(await finder.find(title, language, this.account));
        if (!srt) continue;
        await fsp.mkdir(this.dir, { recursive: true });
        const file = this.fileOf(title.filePath, language);
        await fsp.writeFile(`${file}.part`, srt);
        await fsp.rename(`${file}.part`, file);
        this.log(`${languageName(language)} subtitles added: ${path.basename(title.filePath)}`);
        return true;
      } catch (error) { failed = true; this.log(`${path.basename(title.filePath)}: ${error.message.split('\n')[0]}`); }
    }
    this.missed.set(name, this.now() + (failed ? AGAIN.failed : AGAIN.nothing));
    return false;
  }
}

/** Decorator: the facts of a file with the subtitles outside of it among its own. */
class FactsWithSubtitles {
  constructor(facts, added) { Object.assign(this, { facts, added }); }

  async of(filePath) {
    const facts = await this.facts.of(filePath);
    if (!facts.sounds.length && !facts.picture) return facts;
    const more = await this.added.tracksOf(filePath);
    return more.length ? { ...facts, subtitles: [...facts.subtitles, ...more] } : facts;
  }
}

module.exports = { AddedSubtitles, FactsWithSubtitles };
