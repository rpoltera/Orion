'use strict';
/**
 * Keeps players in step when a channel goes from one episode to the next.
 *
 * ffmpeg marks each join with #EXT-X-DISCONTINUITY, but when a mark scrolls off the playlist it does not say so
 * (4.4 never writes #EXT-X-DISCONTINUITY-SEQUENCE, which the HLS standard requires). To a TV the count of joins then
 * drops back, and the show it is playing seems to belong to the episode before it. The segment length announced also
 * changed between episodes, which the standard forbids.
 */
const fs = require('fs');
const path = require('path');

const MARK = '#EXT-X-DISCONTINUITY';
const FILE = 'joins.json';      // beside the segments: a player carries on across an Orion restart

function read(text) {
  const head = Number((text.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/) || [])[1]);
  const marks = new Map();      // number of the first segment after a join -> marks before it
  let number = head;
  for (const line of text.split(/\r?\n/)) {
    if (line === MARK) marks.set(number, (marks.get(number) || 0) + 1);
    else if (line && line[0] !== '#') number++;
  }
  return { head, marks };
}

class ChannelJoins {
  constructor(dir) {
    this.file = path.join(dir, FILE);
    this.gone = 0;              // marks that have scrolled off
    this.marks = new Map();     // marks still in the playlist
    this.head = -1;
    this.target = 0;
    try {
      const kept = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.gone = Number(kept.gone) || 0;
      this.target = Number(kept.target) || 0;
      this.marks = new Map(kept.marks || []);
    } catch { /* a channel's first run */ }
  }

  save() {
    try { fs.writeFileSync(this.file, JSON.stringify({ gone: this.gone, target: this.target, marks: [...this.marks] })); }
    catch { /* only matters across a restart */ }
  }

  /** steady: keep announcing the longest segment length seen (for channels made of our own shows). */
  apply(text, steady) {
    if (text.includes('#EXT-X-DISCONTINUITY-SEQUENCE') || !text.includes('#EXT-X-MEDIA-SEQUENCE')) return text;
    const { head, marks } = read(text);
    let changed = false;
    if (head >= this.head) {    // an older copy of the playlist must not count anything twice
      for (const [number, count] of this.marks) {
        if (number < head) { this.gone += count; this.marks.delete(number); changed = true; }
      }
      for (const [number, count] of marks) {
        if (this.marks.get(number) !== count) { this.marks.set(number, count); changed = true; }
      }
      this.head = head;
    }
    let out = text.replace(/(#EXT-X-MEDIA-SEQUENCE:\d+\r?\n)/, `$1#EXT-X-DISCONTINUITY-SEQUENCE:${this.gone}\n`);
    if (steady) {
      const announced = Number((text.match(/#EXT-X-TARGETDURATION:(\d+)/) || [])[1]) || 0;
      if (Math.max(announced, 2) > this.target) { this.target = Math.max(announced, 2); changed = true; }
      out = out.replace(/#EXT-X-TARGETDURATION:\d+/, `#EXT-X-TARGETDURATION:${this.target}`);
    }
    if (changed) this.save();
    return out;
  }
}

const channels = new Map();

/** The playlist file at `file`, as it should go to a player. */
function forPlayer(file, { steady = false } = {}) {
  const text = fs.readFileSync(file, 'utf8');
  const dir = path.dirname(file);
  if (!channels.has(dir)) channels.set(dir, new ChannelJoins(dir));
  return channels.get(dir).apply(text, steady);
}

module.exports = { forPlayer, ChannelJoins };
