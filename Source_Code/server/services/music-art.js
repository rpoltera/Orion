'use strict';
/**
 * Album covers for the music videos and the songs that lack one, and for those whose cover is a guess: an earlier
 * version took the first search result, whoever it was by. Looked up at MusicBrainz and the Cover Art Archive, which need no key. Only the same
 * artist with the same song or album counts.
 */
const { parseMusicVideoFilename } = require('./scanner');
const { isSnapshot } = require('./real-posters');

const SEARCH = 'https://musicbrainz.org/ws/2', COVERS = 'https://coverartarchive.org/release-group';
const CALLED = 'Orion/1.0 (https://github.com/rpoltera/Orion)';   // MusicBrainz wants to know who asks
const PAUSE_MS = 2200;                                     // it allows one question a second
const AGAIN_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

const plain = name => String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const EXTRAS = /\s*[([][^)\]]*[)\]]|\s+-\s+(single|ep|deluxe|remaster|special|live|expanded|anniversary|radio|acoustic).*$|\s+(ft|feat|featuring|duet with|with)\b.*$/gi;
const core = name => plain(String(name || '').replace(EXTRAS, '')) || plain(name);
const sameArtist = (a, b) => { const [one, other] = [plain(a), plain(b)]; return Boolean(one && other) && (one === other || ` ${one} `.includes(` ${other} `) || ` ${other} `.includes(` ${one} `)); };


const BUSY = 503, TRIES = 4;

/** Asks again a little later when the other side is busy, which MusicBrainz often is. */
async function ask(url, options = {}) {
  for (let turn = 1; ; turn += 1) {
    const answer = await fetch(url, { headers: { 'User-Agent': CALLED }, signal: AbortSignal.timeout(15000), ...options }).catch(error => { if (turn >= TRIES) throw error; });
    if (answer && (answer.status !== BUSY || turn >= TRIES)) return answer;
    await new Promise(done => setTimeout(done, turn * PAUSE_MS));
  }
}
const quoted = text => `"${String(text).replace(EXTRAS, '').replace(/["\\]/g, ' ').trim()}"`;

/** The albums an answer names: the artist's own before collections, the oldest first. */
function albumsOf(answer, { artist, title, album }) {
  const isSame = found => sameArtist(found['artist-credit']?.[0]?.name, artist) && core(found.title) === core(title || album);
  const groups = title
    ? (answer.recordings || []).filter(isSame).flatMap(({ releases = [] }) => releases.map(release => ({ ...release['release-group'], date: release.date })))
    : (answer['release-groups'] || []).filter(isSame).map(group => ({ ...group, date: group['first-release-date'] }));
  const rank = group => [group['secondary-types']?.length ? 1 : 0, group['primary-type'] === 'Album' ? 0 : 1, group.date || '9999'].join(' ');
  const sorted = groups.filter(({ id }) => id).sort((one, other) => (rank(one) < rank(other) ? -1 : 1));
  return sorted.filter(({ id }, place) => sorted.findIndex(group => group.id === id) === place);
}

/** { thumbnail, album, year } of a song ({ artist, title }) or an album ({ artist, album }), or null. */
async function findCover({ artist, title, album }, get = ask) {
  const query = `${title ? 'recording' : 'releasegroup'}:${quoted(title || album)} AND artist:${quoted(artist)}`;
  const response = await get(`${SEARCH}/${title ? 'recording' : 'release-group'}?${new URLSearchParams({ query, fmt: 'json', limit: '100' })}`);
  if (!response.ok) throw new Error(`MusicBrainz answered ${response.status}`);
  for (const group of albumsOf(await response.json(), { artist, title, album }).slice(0, 3)) {
    const thumbnail = `${COVERS}/${group.id}/front-500`;
    if ((await get(thumbnail, { method: 'HEAD' })).ok) return { thumbnail, album: group.title || null, year: Number(String(group.date || '').slice(0, 4)) || null };
  }
  return null;
}

class MusicArt {
  constructor({ db, saved = () => {}, log = console.log, now = Date.now, get = ask, pause = PAUSE_MS }) {
    Object.assign(this, { db, saved, log, now, get, pause });
    this.running = null;
  }

  isDue(item) { return !(item.coverCheckedAt > this.now() - AGAIN_AFTER_MS); }

  /** A guess is a cover from the internet that was not checked; a picture lying beside the file is the owner's. */
  static isGuess(item) { return /^https?:\/\//i.test(item.thumbnail || '') && !item.coverFound; }

  jobs() {
    const videos = (this.db.musicVideos || []).filter(item => this.isDue(item) && (!item.thumbnail || isSnapshot(item.thumbnail) || MusicArt.isGuess(item)))
      .map(item => { const named = parseMusicVideoFilename(item.fileName || ''); return { type: 'musicVideos', items: [item], artist: named.artist || item.artist, title: named.title || item.title }; });
    const albums = new Map();
    for (const song of this.db.music || []) {
      if (song.thumbnail || !this.isDue(song) || !song.artist || !song.album) continue;
      const artist = song.albumArtist && !/^various/i.test(song.albumArtist) ? song.albumArtist : song.artist, key = `${plain(artist)}|${core(song.album)}`;
      if (!albums.has(key)) albums.set(key, { type: 'music', items: [], artist, album: song.album });
      albums.get(key).items.push(song);
    }
    return [...videos, ...albums.values()].filter(({ artist, title, album }) => plain(artist) && plain(title || album));
  }

  run() {
    this.running ||= this.round().finally(() => { this.running = null; });
    return this.running;
  }

  lookUp(job) { return findCover(job, this.get); }

  async round() {
    const jobs = this.jobs(); let found = 0, failures = 0; const touched = new Set();
    for (const job of jobs) {
      try {
        const cover = await this.lookUp(job); failures = 0;
        for (const item of job.items) {
          item.coverCheckedAt = this.now();
          if (!cover) continue;
          item.thumbnail = cover.thumbnail; item.coverFound = true;
          if (job.type === 'musicVideos') { item.album = cover.album || item.album; item.year ||= cover.year; }
        }
        if (cover) found++;
        touched.add(job.type);
        if (found && found % 25 === 0) this.saved(job.type);
      } catch (error) {
        this.log(`[Album art] ${job.artist}: ${error.message}`);
        if (++failures >= 5) break;                        // MusicBrainz wants a rest; the next round goes on from here
      }
      await new Promise(done => setTimeout(done, this.pause));
    }
    touched.forEach(type => this.saved(type));
    if (jobs.length) this.log(`[Album art] ${found} of ${jobs.length} covers found`);
    return { looked: jobs.length, found };
  }
}

module.exports = { MusicArt, findCover, core };
