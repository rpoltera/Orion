'use strict';
/**
 * Passes a request on to the owner's own Radarr (movies) or Sonarr (shows), which then look for it and get it.
 *
 * Orion only ever adds: taking a request back removes nothing there. The keys stay in Orion's own data folder.
 */
const { KeptFile } = require('./kept-file');

const LONGEST = 300;
const PATIENCE = 20 * 1000;
const need = (right, complaint) => { if (!right) throw new Error(complaint); };

/** What Radarr and Sonarr have in common. */
class Getter {
  constructor(account, { fetch, tvdbIdOf }) { Object.assign(this, { account, fetch, tvdbIdOf }); }

  get name() { return this.constructor.title; }

  async call(path, { method = 'GET', body } = {}) {
    const answer = await this.fetch(`${this.account.address}/api/v3/${path}`, {
      method, redirect: 'manual', signal: AbortSignal.timeout(PATIENCE), headers: { 'X-Api-Key': this.account.key, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body),
    }).catch(() => { throw new Error(`${this.name} did not answer at its address.`); });
    need(answer.status !== 401 && answer.status !== 403, `${this.name} did not accept the key.`);
    const said = await answer.json().catch(() => null);
    if (answer.ok) { need(said !== null || method !== 'GET', `This address is not ${this.name}’s.`); return said; }
    const complaint = Array.isArray(said) ? said[0]?.errorMessage : null;
    throw new Error(complaint ? `${this.name}: ${String(complaint).slice(0, 200)}` : `${this.name} answered with error ${answer.status}.`);
  }

  /** The folders and qualities to choose from. Sonarr's key opens Sonarr only, so this also shows that the right program is there. */
  async choices() {
    const { appName } = await this.call('system/status');
    need(!appName || appName === this.name, `This address is ${appName}’s, not ${this.name}’s.`);
    const [folders, qualities] = await Promise.all([this.call('rootfolder'), this.call('qualityprofile')]);
    return { folders: folders.map(({ path }) => path), qualities: qualities.map(({ id, name }) => ({ id, name })) };
  }

  search(name, wanted) { return this.call('command', { method: 'POST', body: { name, ...wanted } }); }

  get place() { return { rootFolderPath: this.account.folder, qualityProfileId: this.account.quality, monitored: true }; }
}

class Radarr extends Getter {
  static title = 'Radarr';

  async get({ tmdbId }) {
    const [known] = await this.call(`movie?tmdbId=${tmdbId}`);
    if (known?.hasFile) return;                       // Orion finds the file by itself
    if (known) {
      await this.call('movie/editor', { method: 'PUT', body: { movieIds: [known.id], monitored: true } });
      await this.search('MoviesSearch', { movieIds: [known.id] });
      return;
    }
    const movie = await this.call(`movie/lookup/tmdb?tmdbId=${tmdbId}`);
    await this.call('movie', { method: 'POST', body: { ...movie, ...this.place, minimumAvailability: 'released', addOptions: { searchForMovie: true } } });
  }
}

class Sonarr extends Getter {
  static title = 'Sonarr';
  static seasons = ['all', 'firstSeason', 'lastSeason'];

  /** Sonarr counts shows by TVDB's numbers; newer ones know TMDB's as well. */
  async find(tmdbId) {
    const byTmdb = (await this.call(`series/lookup?term=tmdb:${tmdbId}`)).find(show => show.tmdbId === tmdbId);
    if (byTmdb) return byTmdb;
    const tvdbId = Number(await this.tvdbIdOf(tmdbId)) || 0;
    return tvdbId ? (await this.call(`series/lookup?term=tvdb:${tvdbId}`)).find(show => show.tvdbId === tvdbId) : undefined;
  }

  async get({ tmdbId, title }) {
    const found = await this.find(tmdbId), monitor = this.account.seasons;
    need(found, `Sonarr does not know ${title}.`);
    const [known] = await this.call(`series?tvdbId=${found.tvdbId}`);
    if (known?.statistics?.episodeFileCount) return;
    if (known) {
      await this.call('seasonpass', { method: 'POST', body: { series: [{ id: known.id, monitored: true }], monitoringOptions: { monitor } } });
      await this.search('SeriesSearch', { seriesId: known.id });
      return;
    }
    await this.call('series', { method: 'POST', body: { ...found, ...this.place, seasonFolder: true, addOptions: { monitor, searchForMissingEpisodes: true } } });
  }
}

const GETTERS = { movie: Radarr, tv: Sonarr };
const NOBODY = { address: '', key: '', folder: '', quality: 0, seasons: 'all' };

class RequestLinks {
  /** tvdbIdOf(tmdbId) answers TVDB's number of a show. */
  constructor({ file, tvdbIdOf, fetch = globalThis.fetch }) {
    this.kept = new KeptFile(file, { atOnce: false });
    this.tools = { fetch, tvdbIdOf };
  }

  account(type) { return { ...NOBODY, ...this.kept.read()[type] }; }

  getter(type, account = this.account(type)) { return new GETTERS[type](account, this.tools); }

  /** The name of what gets this kind of title, or '' when it is not set up. */
  nameFor(type) { const { address, key, folder, quality } = this.account(type); return address && key && folder && quality ? GETTERS[type].title : ''; }

  /** Whether requests go there without an admin's answer. */
  isAtOnce(type) { return Boolean(this.kept.read().atOnce && this.nameFor(type)); }

  send(request) { return this.getter(request.type).get(request); }

  /** For a page: whether there is a key, never the key itself. */
  settings() {
    const shown = type => { const { key, ...account } = this.account(type); return { ...account, hasKey: Boolean(key), isReady: Boolean(this.nameFor(type)) }; };
    return { atOnce: Boolean(this.kept.read().atOnce), movie: shown('movie'), tv: shown('tv') };
  }

  /** What was typed with what is kept. A kept key only ever goes to the address it was entered for. */
  merged(type, typed = {}) {
    const kept = this.account(type), address = String(typed.address ?? kept.address).trim().replace(/\/+$/, '').slice(0, LONGEST);
    if (!address) return NOBODY;
    need(/^https?:\/\/[^\s/?#@]+(\/[^\s?#@]*)?$/i.test(address), `The address of ${GETTERS[type].title} starts with http:// or https://.`);
    const key = String(typed.key || '').trim().slice(0, LONGEST) || (address === kept.address ? kept.key : '');
    need(key, `Enter the API key of ${GETTERS[type].title}. It is there under Settings > General.`);
    need(/^[\x21-\x7e]+$/.test(key), 'This is not an API key.');
    return { address, key, folder: String(typed.folder ?? kept.folder).slice(0, LONGEST), quality: Number(typed.quality ?? kept.quality) || 0, seasons: Sonarr.seasons.includes(typed.seasons) ? typed.seasons : kept.seasons };
  }

  save(wish) {
    this.kept.write({ atOnce: Boolean(wish.atOnce), movie: this.merged('movie', wish.movie), tv: this.merged('tv', wish.tv) });
    return this.settings();
  }

  choices(type, typed) {
    need(Object.hasOwn(GETTERS, type), 'Choose Radarr or Sonarr.');
    const account = this.merged(type, typed);
    need(account.address, `Enter the address of ${GETTERS[type].title} first.`);
    return this.getter(type, account).choices();
  }
}

module.exports = { RequestLinks };
