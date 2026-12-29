'use strict';
/**
 * What the player offers around a title: Skip Intro, the next episode by itself, and pictures while fast-forwarding.
 * One place that knows the owner's settings and hands the work to the services that do it.
 */
const START_PATIENCE = 60000;           // for the marks: the first time they take some seconds to find

const DEFAULTS = { autoplayNext: true, skipIntro: 'button', seekPictures: 'watch' };

const numberOf = item => Number(item.episodeNum || item.episode || 0);
const seasonOf = item => Number(item.seasonNum || item.season || 0);

class PlayerExtras {
  /** episodes(): all of the library's. seriesOf(item): the name of its show. */
  constructor({ getSettings, intros, seekPictures, episodes, seriesOf }) {
    Object.assign(this, { getSettings, intros, seekPictures, episodes, seriesOf });
  }

  settings() {
    const chosen = this.getSettings()?.extrasSettings || {};
    return Object.fromEntries(Object.entries(DEFAULTS).map(([key, value]) => [key, chosen[key] ?? value]));
  }

  /** The files of the same season, the nearest episodes first. */
  neighbours(item) {
    const far = other => Math.abs(numberOf(other) - numberOf(item));
    const show = this.seriesOf(item), season = seasonOf(item);
    return this.episodes().filter(other => seasonOf(other) === season && other.filePath && other.filePath !== item.filePath && this.seriesOf(other) === show)
      .sort((a, b) => far(a) - far(b)).map(other => other.filePath);
  }

  /** { intro, credits }, each { from, to } in the title's own seconds or null. What the owner marked by hand comes first. */
  async marks({ item, type }, patience = START_PATIENCE) {
    const intro = item.introEnd > 0 ? { from: item.introStart || 0, to: item.introEnd } : null;
    const credits = item.outroStart > 0 ? { from: item.outroStart, to: null } : null;
    if (type !== 'tvShows' || !item.filePath || (intro && credits)) return { intro, credits };
    const found = await this.intros.soon(item.filePath, patience, this.neighbours(item)) || {};
    return { intro: intro || found.intro || null, credits: credits || found.credits || null };
  }

  /** Has everything ready before it is asked for. */
  lookAhead(record) {
    if (!record?.item.filePath) return;
    this.seekPictures.lookAhead(record.item.filePath);
    this.marks(record, 0).catch(() => {});
  }
}

module.exports = { PlayerExtras, DEFAULTS };
