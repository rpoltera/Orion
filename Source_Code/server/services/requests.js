'use strict';
/**
 * Movies and shows people ask for. They look a title up at TMDB and ask; an admin says it is coming, or not.
 * A request is done by itself as soon as the title is in the library.
 * With Radarr or Sonarr set up (request-links.js), a title that is coming is passed on to them.
 */
const { randomUUID } = require('crypto');
const { KeptFile } = require('./kept-file');

const MOST_OPEN = 10;                    // per person
const MOST = 1000;
const SHOWN = 12;
const AGAIN = 15 * 60 * 1000;            // for what could not be passed on
const TYPES = { movie: { date: 'release_date', name: 'title' }, tv: { date: 'first_air_date', name: 'name' } };
const ANSWERS = ['asked', 'coming', 'declined'];
const need = (right, complaint) => { if (!right) throw new Error(complaint); };

const titleOf = (type, found) => ({
  type, tmdbId: Number(found.id), title: String(found[TYPES[type].name] || ''), year: Number(String(found[TYPES[type].date] || '').slice(0, 4)) || null,
  story: String(found.overview || ''), picture: found.poster_path ? `https://image.tmdb.org/t/p/w342${found.poster_path}` : '',
});

/** Nobody gets the titles: an admin does it by hand. */
const BY_HAND = { nameFor: () => '', isAtOnce: () => false };

class Requests {
  /** ask(page, params) reads a page of TMDB. isOwned(title) says whether the library has it. links: the RequestLinks. */
  constructor({ file, ask, canAsk = () => true, isOwned, links = BY_HAND, now = Date.now }) {
    Object.assign(this, { ask, canAsk, isOwned, links, now });
    this.sending = new Map();
    this.kept = new KeptFile(file, { list: [] });
  }

  /** A kid, or somebody with an age limit, asks a grown-up: the search knows every movie there is. */
  static mayAsk(user) { return Boolean(user) && !user.kid && !user.maxRating; }

  /** Tries again by itself what could not be passed on. */
  start() { setInterval(() => void this.sendAgain(), AGAIN).unref(); return this; }

  stateOf(request) { return this.isOwned(request) ? 'ready' : request.state; }

  /** Counts toward what one person may have open. What is passed on without an answer counts until it is here. */
  isOpen(request) { const state = this.stateOf(request); return state === 'asked' || (state === 'coming' && this.links.isAtOnce(request.type)); }

  /** Titles by name, each with whether it is there already or was asked for. */
  async find(words) {
    need(this.canAsk(), 'Orion needs a TMDB key first. An admin enters it in Settings.');
    const { results = [] } = await this.ask('search/multi', { query: String(words).slice(0, 100), include_adult: false });
    const asked = new Map(this.kept.read().list.map(({ type, tmdbId, state }) => [`${type}${tmdbId}`, state]));
    return results.filter(({ media_type: type }) => TYPES[type]).slice(0, SHOWN)
      .map(found => titleOf(found.media_type, found)).filter(({ title }) => title)
      .map(title => ({ ...title, state: this.isOwned(title) ? 'ready' : asked.get(`${title.type}${title.tmdbId}`) || '' }));
  }

  /** The title comes from TMDB again, so nobody can write their own words onto the admin's page. */
  async add(user, { type, tmdbId }) {
    need(TYPES[type] && Number.isInteger(Number(tmdbId)) && Number(tmdbId) > 0, 'Choose a title from the list.');
    const title = titleOf(type, await this.ask(`${type}/${Number(tmdbId)}`, {}));
    need(!this.isOwned(title), `${title.title} is in the library already.`);
    const { list } = this.kept.read(), known = list.find(request => request.type === type && request.tmdbId === title.tmdbId);
    if (known?.people.some(({ id }) => id === user.id)) return known;
    need(list.filter(request => this.isOpen(request) && request.people.some(({ id }) => id === user.id)).length < MOST_OPEN, `You have ${MOST_OPEN} open requests. Wait for those first.`);
    need(known || list.length < MOST, 'There are too many requests.');
    const person = { id: user.id, name: user.name };
    const request = known ? { ...known, state: known.state === 'declined' ? 'asked' : known.state, people: [...known.people, person] }
      : { id: randomUUID(), ...title, at: this.now(), state: 'asked', note: '', people: [person] };
    this.kept.write({ list: [request, ...list.filter(({ id }) => id !== request.id)] });
    if (request.state === 'asked' && this.links.isAtOnce(type)) await this.answer(request.id, { state: 'coming' });
    return request;
  }

  /** Everything for an admin; for somebody else their own, without who else asked. */
  shown(user, isAdmin) {
    return this.kept.read().list.filter(({ people }) => isAdmin || people.some(({ id }) => id === user.id))
      .map(({ people, sentTo = '', problem = '', ...request }) => ({
        ...request, state: this.stateOf(request),
        ...(isAdmin && { people: people.map(({ name }) => name), sentTo, problem, sendTo: request.state === 'coming' && !sentTo ? this.links.nameFor(request.type) : '' }),
      }));
  }

  get waiting() { return this.kept.read().list.filter(request => this.stateOf(request) === 'asked').length; }

  byId(id) { return this.kept.read().list.find(request => request.id === id); }

  change(id, news) { this.kept.write({ list: this.kept.read().list.map(request => (request.id === id ? { ...request, ...news } : request)) }); }

  async answer(id, { state, note }) {
    need(ANSWERS.includes(state), 'Choose an answer.');
    need(this.byId(id), 'This request is gone.');
    this.change(id, { state, note: String(note || '').trim().slice(0, 200), problem: '' });
    if (state === 'coming') await this.send(id);
  }

  /** Passes a title on, once. What went wrong is kept for the admin. */
  async send(id) {
    const request = this.byId(id), sentTo = this.links.nameFor(request.type);
    if (!sentTo || request.sentTo || this.isOwned(request)) return;
    if (!this.sending.has(id)) {
      this.sending.set(id, this.links.send(request)
        .then(() => this.change(id, { sentTo, problem: '' }), error => this.change(id, { problem: error.message }))
        .finally(() => this.sending.delete(id)));
    }
    await this.sending.get(id);
  }

  async sendAgain() {
    for (const { id, state, problem } of this.kept.read().list) if (state === 'coming' && problem && this.byId(id)) await this.send(id);
  }

  /** An admin clears a request; somebody else only takes back their own part of it. */
  remove(id, user, isAdmin) {
    const { list } = this.kept.read();
    this.kept.write({ list: list.flatMap(request => {
      if (request.id !== id) return [request];
      const people = isAdmin ? [] : request.people.filter(person => person.id !== user.id);
      return people.length ? [{ ...request, people }] : [];
    }) });
  }
}

module.exports = { Requests };
