'use strict';
/**
 * The TV guide of channels that carry a live stream: what the guides know about that stream, ready to be read at any moment.
 *
 * The schedule is made in one go, without waiting, so what the guides (a ChannelGuide) say is asked ahead and kept here.
 */
const HOUR = 60 * 60 * 1000;
const EVERY = 15 * 60 * 1000, SOONEST = 60 * 1000;   // between two rounds; and for a channel that is new
const BEHIND = 3 * HOUR, AHEAD = 72 * HOUR;

/** The shows between two times, with `plain` (a title) wherever no guide says what is on. */
function withoutGaps(shows, from, to, plain) {
  const programs = [], rest = (start, end) => { if (end > start) programs.push({ start, end, title: plain, isLive: true }); };
  let at = from;
  for (const show of shows) {
    if (show.end <= at || show.start >= to) continue;
    rest(at, show.start);
    programs.push({
      start: show.start, end: show.end, title: show.title || plain, episodeTitle: show.episode || '', desc: show.description || '',
      icon: show.cover || '', backdrop: show.picture || '', isLive: true,
    });
    at = show.end;
  }
  rest(at, to);
  return programs;
}

class LiveChannelGuide {
  /** guide: ChannelGuide. channels() answers the live ones: [{ id, name, tvgId, url }], named after the stream they carry. */
  constructor({ guide, channels, now = Date.now }) { Object.assign(this, { guide, channels, now, shows: new Map(), loading: null, asked: -Infinity }); }

  /** Asks the guides again; never twice at once. */
  refresh() { this.asked = this.now(); return this.loading ||= this.load().finally(() => { this.loading = null; }); }

  async load() {
    const time = this.now(), shows = new Map();
    for (const channel of this.channels()) {
      const found = await this.guide.programs({ ...channel, byName: true }, time - BEHIND, time + AHEAD);
      shows.set(channel.id, [...found].sort((a, b) => a.start - b.start));
    }
    this.shows = shows;
  }

  /** The programs of a channel for the guide, without a gap. */
  programs(id, from, to, plain) {
    if (!this.shows.has(id) && this.now() - this.asked > SOONEST) this.check();
    return withoutGaps(this.shows.get(id) || [], from, to, plain);
  }

  check() { this.refresh().catch(error => console.warn('[Live guide]', error.message)); }

  /** Keeps it fresh while Orion runs. */
  start() {
    setTimeout(() => this.check(), 5000).unref();
    setInterval(() => this.check(), EVERY).unref();
    return this;
  }
}

module.exports = { LiveChannelGuide, withoutGaps };
