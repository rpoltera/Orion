'use strict';
/**
 * Puts trailers and commercials into the movie's or episode's own stream, so a TV needs nothing new to show them:
 *   /api/hls/<session>/index.m3u8?clips=0:<clip>.<clip>,600:<clip>,end:<clip>
 * in front of it, 600 seconds in, and behind it. The clips' pieces stand between two discontinuities, as an advert
 * break does.
 */
const fs = require('fs');
const path = require('path');
const tvClip = require('./tv-clip');

const CLIP = /^[0-9a-f]{40}$/;
const SEGMENT = /^clip-([0-9a-f]{40})-\d{5}\.ts$/;
const PATIENCE = 4000;          // the movie itself takes about this long to get going
const SETTLE = 20;              // seconds: whoever comes back just before a break is not sent straight into it
const BREAK = '#EXT-X-DISCONTINUITY';
const KINDS = new Set(['movies', 'tvShows']);

const secondsOf = pieces => pieces.reduce((sum, piece) => sum + piece.seconds, 0);
const timeOf = at => (at === 'end' ? Infinity : Number(at) || 0);

class LeadIn {
  constructor({ cinema, cacheDir, ffmpeg }) {
    Object.assign(this, { cinema, cacheDir, ffmpeg });
    this.given = new Map();     // viewer and title -> its breaks so far, in order: [{ at, seconds }]
  }

  key(record, user) { return `${user.id}:${record.item.id}`; }

  /**
   * Where in the title a TV wants to start. Its clock counts the clips too, unless it asks for the place Orion itself
   * had saved: then this is a new viewing, and the earlier one's breaks are forgotten.
   */
  begin(record, user, asked, saved) {
    const clock = Math.max(0, Number(asked) || 0);
    if (clock === 0 || clock === Math.floor(Number(saved) || 0)) this.given.delete(this.key(record, user));
    return this.movieTime(record, user, clock);
  }

  /** The clips for a viewing from this place on, as they go in the address; '' for none. Never fails or takes long. */
  async choose(record, user, from, { wanted = true, seconds = 0 } = {}) {
    const key = this.key(record, user);
    const passed = (this.given.get(key) || []).filter(({ at }) => from > 0 && at <= from);
    this.given.set(key, passed);
    if (!wanted || !this.expected(record)) return '';
    let timer;
    const late = new Promise(done => { timer = setTimeout(done, PATIENCE, []); });
    const breaks = await Promise.race([this.pick({ ...record.item, type: record.type }, user, from, seconds), late]).catch(error => {
      console.error('[Cinema]', error.message);
      return [];
    });
    clearTimeout(timer);
    if (!breaks.length) return '';
    this.given.set(key, [...passed, ...breaks.map(({ at, clips }) => ({ at: timeOf(at), seconds: secondsOf(this.pieces(clips)) }))]);
    return `clips=${breaks.map(({ at, clips }) => `${at === 'end' ? at : at - from}:${clips}`).join(',')}`;
  }

  /** The breaks still to come: [{ at, clips }], clips being their ids with dots between. */
  async pick(title, user, from, seconds) {
    const plan = (await this.cinema.plan(title, user, { readyOnly: true, seconds, patience: PATIENCE - 1000 }))
      .filter(({ at }) => from === 0 || timeOf(at) > from + SETTLE);
    const ids = [...new Set(plan.flatMap(({ clips }) => clips.map(({ id }) => id)))];
    const cut = new Set();
    for (const id of ids) if (await tvClip.cut(this.cacheDir, this.ffmpeg, this.cinema.original(id))) cut.add(id);
    return plan.map(({ at, clips }) => ({ at, clips: clips.map(({ id }) => id).filter(id => cut.has(id)).join('.') })).filter(({ clips }) => clips);
  }

  /** Whether this viewing may come with clips. */
  expected(record) { return KINDS.has(record.type) && this.cinema.isOn({ ...record.item, type: record.type }); }

  /** The breaks in an address: [{ at, clips }]. */
  parse(clips) {
    return String(clips || '').replace(/^clips=/, '').split(',').map(part => part.split(':'))
      .filter(([at, ids]) => ids && (at === 'end' || Number(at) >= 0)).map(([at, ids]) => ({ at, clips: ids }));
  }

  /** How far the breaks move what comes after them: [{ at, gap }] in seconds. */
  gaps(clips) {
    return this.parse(clips).filter(({ at }) => at !== 'end').map(({ at, clips: ids }) => ({ at: Number(at), gap: secondsOf(this.pieces(ids)) }));
  }

  address(playlistUrl, clips) { return clips ? `${playlistUrl}?${clips}` : playlistUrl; }

  /** A TV's clock counts the clips too. This is where that is in the movie. */
  movieTime(record, user, time) {
    const clock = Math.max(0, Number(time) || 0);
    let before = 0;
    for (const { at, seconds } of this.given.get(this.key(record, user)) || []) {
      if (clock - before <= at) break;
      if (clock - before < at + seconds) return at;
      before += seconds;
    }
    return clock - before;
  }

  /** The other way round: when the TV's clock shows this place in the movie. With after, once a break right there is over. */
  clockTime(record, user, time, { after = false } = {}) {
    return (this.given.get(this.key(record, user)) || [])
      .reduce((clock, { at, seconds }) => clock + (at < time || (after && at === time) ? seconds : 0), time);
  }

  /** How long the title is on the TV's clock. */
  clockLength(record, user, seconds) {
    return (this.given.get(this.key(record, user)) || []).reduce((sum, { at, seconds: gap }) => sum + (at < Infinity ? gap : 0), seconds);
  }

  pieces(clips) {
    return String(clips || '').split('.').filter(id => CLIP.test(id)).flatMap(id => {
      let text = '';
      try { text = fs.readFileSync(path.join(tvClip.segmentsOf(this.cacheDir, id), 'index.m3u8'), 'utf8'); } catch { /* gone: no clip */ }
      return [...text.matchAll(/#EXTINF:([\d.]+),.*\r?\n\S+/g)].map(([lines, seconds], index) =>
        ({ seconds: Number(seconds), lines: index ? lines : `${BREAK}\n${lines}` }));
    });
  }

  insert(playlist, { clips } = {}) {
    // A movie in the newer MP4 pieces cannot stand next to a clip in the older kind.
    if (!clips || playlist.includes('#EXT-X-MAP')) return playlist;
    const breaks = this.parse(clips).map(({ at, clips: ids }) => ({ pieces: this.pieces(ids), place: this.placeOf(playlist, at) }))
      .filter(({ pieces, place }) => pieces.length && place >= 0);
    if (!breaks.length) return playlist;
    // From the last one to the first, so that the places of the others stay right.
    const whole = breaks.sort((a, b) => b.place - a.place).reduce((text, { pieces, place }) =>
      `${text.slice(0, place)}${pieces.map(piece => piece.lines).join('\n')}\n${BREAK}\n${text.slice(place)}`, playlist);
    const longest = Math.ceil(Math.max(...breaks.flatMap(({ pieces }) => pieces.map(piece => piece.seconds))));
    return whole.replace(/(#EXT-X-TARGETDURATION:)(\d+)/, (_, tag, seconds) => tag + Math.max(longest, seconds));
  }

  /** Where in the text the clips go: between the two pieces nearest to that time. -1 while the movie is not that far. */
  placeOf(playlist, at) {
    if (at === 'end') return playlist.indexOf('#EXT-X-ENDLIST');
    let reached = 0;
    for (const piece of playlist.matchAll(/#EXTINF:([\d.]+),.*\r?\n\S+\r?\n/g)) {
      const next = reached + Number(piece[1]);
      if (at < next) return at - reached <= next - at ? piece.index : piece.index + piece[0].length;
      reached = next;
    }
    return -1;
  }

  /** The file of a clip's piece, or null when the name is not one of those. */
  segment(name) {
    const id = SEGMENT.exec(name)?.[1];
    const file = id && path.join(tvClip.segmentsOf(this.cacheDir, id), name);
    return file && fs.existsSync(file) ? file : null;
  }
}

module.exports = { LeadIn };
