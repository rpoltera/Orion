'use strict';
/**
 * A preview for a movie or show without a trailer: short pieces from random places in the movie or in an episode.
 *
 * Scenes are cut on request and kept in memory for a few minutes, so nothing is written to disk. Each showing gets an
 * id (open), a playlist of its scenes, and the scenes one by one (scene). Works as HLS on every TV: H.264 and stereo AAC.
 */
const crypto = require('crypto');
const { spawn } = require('child_process');
const { FFMPEG, quietly } = require('../platform');

/** How many scenes, and how long each. */
const LENGTHS = { movie: { count: 4, seconds: 30 }, episode: { count: 3, seconds: 30 } };
const FROM = 0.04, UNTIL = 0.78;       // past the opening logos, and never the ending
const AT_ONCE = 3;                     // cuts under way together, so playback elsewhere keeps its processor
const SHOWINGS = 10;                   // remembered; the oldest goes first
const PATIENCE = 60000;                // for one cut, milliseconds

const TO_SDR = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,';

/** One random place in each equal part of the movie, in the order of the story. */
function placesIn(seconds, random = Math.random, { count, seconds: length } = LENGTHS.movie) {
  const part = seconds * (UNTIL - FROM) / count;
  if (part < length) return [];
  return Array.from({ length: count }, (_, index) =>
    Math.round((seconds * FROM + index * part + random() * (part - length)) * 10) / 10);
}

/** large: 4K ends up this small anyway, so the last polish of its picture is skipped for speed. */
function argumentsFor({ filePath, place, length, sound, hdr, large }) {
  return ['-hide_banner', '-loglevel', 'error', '-threads', '8',
    ...(large ? ['-skip_loop_filter', 'all'] : []), '-ss', String(place), '-i', filePath,
    '-t', String(length), '-map', '0:V:0', '-map', `0:a:${sound}?`, '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
    '-vf', `scale=w=854:h=480:force_original_aspect_ratio=decrease:force_divisible_by=2,${hdr ? TO_SDR : ''}format=yuv420p,setsar=1`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-profile:v', 'high', '-threads', '4',
    '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '160k', '-f', 'mpegts', 'pipe:1'];
}

/** Resolves to the finished scene, rejects when it can't be cut. */
function cutScene(scene) {
  return new Promise((resolve, reject) => {
    const pieces = [];
    let complaint = '';
    const child = spawn(...quietly(10, FFMPEG, argumentsFor(scene)), { stdio: ['ignore', 'pipe', 'pipe'], timeout: PATIENCE, killSignal: 'SIGKILL' });
    child.stdout.on('data', piece => pieces.push(piece));
    child.stderr.on('data', text => { complaint = (complaint + text).slice(-300); });
    child.on('error', reject);
    child.on('close', code => {
      const made = Buffer.concat(pieces);
      if (code === 0 && made.length > 20000) resolve(made);
      else reject(new Error(complaint.trim().split('\n').pop() || `ffmpeg ended with ${code}`));
    });
  });
}

/** Lets a few jobs run together; the rest wait their turn. */
class Turns {
  constructor(most) { Object.assign(this, { free: most, waiting: [] }); }

  async run(job) {
    if (this.free > 0) this.free -= 1;
    else await new Promise(resolve => this.waiting.push(resolve));
    try { return await job(); } finally {
      const next = this.waiting.shift();
      if (next) next(); else this.free += 1;
    }
  }
}

class MovieScenes {
  /** facts: MediaFacts. sounds: AudioTracks, for the track the house listens to. */
  constructor({ facts, sounds, cut = cutScene, random = Math.random }) {
    Object.assign(this, { facts, sounds, cut, random, turns: new Turns(AT_ONCE), showings: new Map() });
  }

  /** Starts a showing with new places and returns its id; null for a movie that can't be read or is too short. */
  async open(filePath, kind = 'movie') {
    const [{ seconds, picture }, sound] = await Promise.all([this.facts.of(filePath), this.sounds.choose(filePath)]);
    const places = picture ? placesIn(seconds, this.random, LENGTHS[kind]) : [];
    if (!places.length) return null;
    const id = crypto.randomBytes(16).toString('hex');
    this.showings.set(id, places.map(place => ({ filePath, place, length: LENGTHS[kind].seconds, sound: Math.max(0, sound.index || 0), hdr: picture.hdr, large: picture.height > 1500 || picture.width > 2600, made: null })));
    if (this.showings.size > SHOWINGS) this.showings.delete(this.showings.keys().next().value);
    this.scene(id, 0).catch(() => {});       // under way before the TV asks for it
    return id;
  }

  playlist(id) {
    const scenes = this.showings.get(id);
    if (!scenes) return null;
    return ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${scenes[0].length + 1}`, '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:VOD',
      ...scenes.flatMap(({ length }, index) => [...(index ? ['#EXT-X-DISCONTINUITY'] : []), `#EXTINF:${length}.0,`, `${index}.ts`]),
      '#EXT-X-ENDLIST', ''].join('\n');
  }

  /** The scene as a video, or null when there is no such scene. */
  async scene(id, index) {
    const scene = this.showings.get(id)?.[index];
    if (!scene) return null;
    if (!scene.made) {
      scene.made = this.turns.run(() => (this.showings.has(id) ? this.cut(scene) : null));
      scene.made.catch(error => { scene.made = null; console.warn(`[Scenes] not cut: ${error.message}`); });
    }
    return scene.made;
  }
}

module.exports = { MovieScenes, placesIn };
