'use strict';
/**
 * The name and the story of the episodes in the guide. Orion's list often has only the show's own.
 *
 * They come from the info file beside the episode, else from the film database, a season at a time. An answer is kept,
 * and one that takes too long is there the next time the guide is asked for.
 */
const { episodeInfo, sameName } = require('./episode-info');

const HOUR = 60 * 60 * 1000;
const STILLS = 'https://image.tmdb.org/t/p/w1280';
const SEASON_KEPT = 24 * HOUR;
const SOON = HOUR;                        // the banner shows what is on, and a little of what follows

class EpisodeWords {
  /** ask(page): an answer of the film database. showIdOf(program): the number of its show there. */
  constructor({ ask, canAsk = () => true, showIdOf, read = episodeInfo, now = Date.now }) {
    Object.assign(this, { ask, canAsk, showIdOf, read, now });
    this.known = new Map();               // episode's file → promise of { name, story }
    this.seasons = new Map();             // "show/season" → { until, episodes: promise }
  }

  season(show, number) {
    const key = `${show}/${number}`, kept = this.seasons.get(key);
    if (kept && kept.until > this.now()) return kept.episodes;
    const entry = { until: this.now() + SEASON_KEPT, episodes: null };
    entry.episodes = this.ask(`tv/${show}/season/${number}`).then(answer => answer?.episodes || []).catch(() => { entry.until = this.now() + HOUR; return []; });
    this.seasons.set(key, entry);
    return entry.episodes;
  }

  async look(program) {
    const { name, plot } = await this.read(program.filePath);
    if (plot) return { name, story: plot };
    const found = await this.listed(program, name);
    return found ? { name: name || found.name, story: found.overview || '' } : { name, story: '' };
  }

  /** The episode as the film database has it, or null. One with another name is another episode. */
  async listed(program, name) {
    const show = this.canAsk() && this.showIdOf(program);
    const found = show && program.season != null && (await this.season(show, program.season)).find(({ episode_number }) => episode_number === Number(program.episode));
    return found && sameName(name || '', found.name || '') ? found : null;
  }

  /** A still picture of the episode, for a page about it. */
  async pictureOf(program) {
    const { name } = await this.of(program);
    const still = (await this.listed(program, name))?.still_path;
    return still ? `${STILLS}${still}` : '';
  }

  of(program) {
    const file = program.filePath;
    if (!this.known.has(file)) {
      const words = this.look(program).catch(() => ({ name: '', story: '' }));
      this.known.set(file, words);
      void words.then(({ story }) => { if (!story) setTimeout(() => this.known.delete(file), HOUR).unref?.(); });
    }
    return this.known.get(file);
  }

  /** Puts them in the programs that are on now or soon, as far as they are known in time. */
  async fill(programs, within = 1200) {
    const time = this.now();
    const wanted = programs.filter(({ filePath, season, episode, start, end }) => filePath && season != null && episode != null && end > time && start < time + SOON);
    let late = false, timer;
    const each = wanted.map(async program => {
      const { name, story } = await this.of(program);
      if (late) return;
      program.episodeTitle = name || (sameName(program.episodeTitle || '', program.seriesTitle || program.title || '') ? '' : program.episodeTitle);
      if (story) program.desc = story;
    });
    await Promise.race([Promise.all(each), new Promise(resolve => { timer = setTimeout(resolve, within); })]);
    clearTimeout(timer);
    late = true;
  }
}

module.exports = { EpisodeWords };
