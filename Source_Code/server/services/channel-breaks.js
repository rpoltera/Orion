'use strict';
/** Fills the time a Channel Builder channel has nothing on: commercials and its own announcements between shows, sign-off and a picture for longer. */
const { HALF_HOUR } = require('./channel-pictures');
const { clock } = require('./ass-text');

const LONG = 30 * 60;                   // seconds: from here on it is time off the air, not a break
const STATION = 7, NEXT = 8, SIGN_OFF = 20, SHORTEST_AD = 10;
const TITLE = { guide: 'TV guide', station: 'Coming up', next: 'Coming up' };               // what the listings say meanwhile
const PICTURE = { card: 'off-air', bars: 'test-pattern', guide: 'guide' };

class ChannelBreaks {
  /**
   * pictures: ChannelPictures. commercials({ year, howMany }) answers files that are ready. lengths: FileLengths.
   * guide(): every channel with its programs.
   */
  constructor({ pictures, commercials = async () => [], lengths, guide = () => [], now = Date.now }) {
    Object.assign(this, { pictures, commercials, lengths, guide, now });
    this.under = new Map();             // channel -> the break it is in: { until, opened, played }
  }

  /** The next thing until `until`: { clip, seconds, title } to repeat for so long, or { film, seconds, title } to play once. */
  async next(channel, { until, coming, W, H }) {
    const left = () => Math.max(1, (until - this.now()) / 1000), seconds = left(), { extras = {}, between } = channel.lineup;
    let state = this.under.get(channel.id);
    if (state?.until !== until) this.under.set(channel.id, state = { until, long: seconds >= LONG, opened: false, played: new Set() });
    const facts = { name: channel.name, next: coming?.showTitle || coming?.seriesTitle || coming?.title || '', back: coming ? clock(until) : '' };
    const show = async (kind, some, howLong) => {
      const clip = await this.pictures.clip(kind, some, { W, H, extras });
      return { clip, seconds: Math.min(left(), howLong), title: TITLE[kind] || 'Off air' };             // making it took a moment
    };

    if (state.long) {
      if (extras.signOff && !state.opened) { state.opened = true; return show('sign-off', { name: facts.name, back: facts.back }, SIGN_OFF); }
      const kind = PICTURE[extras.offAir] || PICTURE.card;
      if (kind === 'guide') return this.guidePicture(channel, show);
      return show(kind, kind === 'off-air' ? { next: facts.next, back: facts.back } : { name: facts.name }, Infinity);
    }
    if (between !== 'ads') return show('off-air', { next: facts.next, back: facts.back }, Infinity);
    if (!state.opened) { state.opened = true; if (seconds > 60) return show('station', { name: facts.name }, STATION); }
    const film = seconds > SHORTEST_AD + NEXT && await this.commercial(channel, seconds - NEXT, state);
    return film || (coming ? show('next', { next: facts.next, back: facts.back }, Infinity) : show('station', { name: facts.name }, Infinity));
  }

  guidePicture(channel, show) {
    const from = Math.floor(this.now() / HALF_HOUR) * HALF_HOUR, to = from + 3 * HALF_HOUR;
    const channels = this.guide().filter(({ id }) => id !== channel.id).map(({ num, name, programs }) => ({ num, name,
      programs: programs.filter(({ start, end }) => end > from && start < to).map(({ title, start, end }) => ({ title, start, end })) })).filter(({ programs }) => programs.length);
    return show('guide', { channels, from, name: channel.name }, (from + HALF_HOUR - this.now()) / 1000);
  }

  /** One that fits and was not on yet in this break. */
  async commercial(channel, most, state) {
    const { from, to } = channel.lineup.years, year = from + Math.floor(Math.random() * (to - from + 1));
    const files = await this.commercials({ year, howMany: 12 }).catch(() => []);
    await this.lengths.learn(files);
    const file = files.find(one => !state.played.has(one) && this.lengths.of(one) >= SHORTEST_AD && this.lengths.of(one) <= most);
    if (!file) return null;
    state.played.add(file);
    return { film: file, seconds: this.lengths.of(file), title: 'Commercial' };
  }
}

module.exports = { ChannelBreaks };
