'use strict';
/**
 * Who is watching what right now, on which device and how much data goes there.
 *
 * It only listens to requests that pass anyway: a start or a progress report names the title, an address names the channel,
 * and the bytes written to the device's connection give the data rate.
 */
const PLAYING_FOR = 45 * 1000;            // a player asks for its next piece more often than this
const RATE_OVER = 20 * 1000;
const SEEN_LATELY = 24 * 60 * 60 * 1000;

const TITLE_IN = [
  /^\/api\/(?:roku\/)?(?:playback|stream|progress)\/([^/]+)\/?$/i,
];
const CHANNEL_IN = [/^\/sf\/(?:hls|stream|preseg-channel)\/([^/]+)/i, /^\/api\/sf\/channels\/([^/]+)\/(?:watch|live-proxy)\/?$/i, /^\/api\/roku\/iptv\/([^/]+)/i];
const PREVIEW = /^\/api\/(roku\/scenes|cinema\/clip|clips\/stream|trailer-file|tv-trailer-file)/i;

const first = (patterns, path) => { for (const pattern of patterns) { const found = pattern.exec(path); if (found) return decodeURIComponent(found[1]); } return ''; };
const two = number => String(number).padStart(2, '0');

function wordsFor(item) {
  if (!item.seriesTitle) return { title: item.title || item.name || '', detail: item.year ? String(item.year) : '' };
  const number = item.seasonNumber != null && item.episodeNumber != null ? `S${two(item.seasonNumber)}E${two(item.episodeNumber)}` : '';
  return { title: item.seriesTitle, detail: [number, item.episodeTitle || item.title].filter(Boolean).join(' · ') };
}

class NowWatching {
  /** itemOf(idOrFile) and channelOf(idOrAddress) look a title or channel up; deviceOf(req) says where a request comes from. */
  constructor({ watchTimes, itemOf, channelOf, deviceOf, now = () => Date.now() }) {
    Object.assign(this, { watchTimes, itemOf, channelOf, deviceOf, now });
    this.shown = new Map();               // device id → { title, detail, kind, since, at, position, duration, sent: [[time, bytes]] }
    this.open = new Map();                // answers still going out → { device, socket, counted }
  }

  /** What a request says is on: { key, title, detail, kind } or null. */
  whatIs(req) {
    const channel = first(CHANNEL_IN, req.path) || (/^\/api\/stream\/live\/proxy/i.test(req.path) && String(req.query.url || ''));
    if (channel) { const found = this.channelOf(channel); return { key: `channel:${found?.id || channel}`, title: found?.name || 'Live channel', detail: 'Live', kind: 'channel' }; }
    const named = first(TITLE_IN, req.path);
    const id = (named && named !== 'start' ? named : '') || req.body?.mediaId || req.body?.filePath || req.query?.mediaId || req.query?.path;
    const item = id && this.itemOf(String(id));
    return item ? { key: String(item.id), ...wordsFor(item), kind: 'title' } : null;
  }

  middleware() {
    return (req, res, next) => {
      const reports = req.method === 'POST' && /^\/api\/(roku\/)?progress\/[^/]+\/?$/i.test(req.path);
      if (PREVIEW.test(req.path) || req.query?.preview || !(this.watchTimes.playing.has(res) || reports)) return next();
      const device = req.device || this.deviceOf(req);
      if (device) this.note(device, req, res, reports);
      next();
    };
  }

  note(device, req, res, reports) {
    const time = this.now(), what = this.whatIs(req);
    let entry = this.shown.get(device.id);
    if (reports) return this.report(entry, what, req.body || {});
    if (!entry || time - entry.at > PLAYING_FOR || (what && what.key !== entry.key)) {
      entry = { key: '', title: '', detail: '', kind: 'title', since: time, at: time, position: 0, duration: 0, sent: entry?.sent || [], ...what };
      this.shown.set(device.id, entry);
    }
    entry.at = time;
    const socket = req.socket, going = { device, socket, counted: socket?.bytesWritten || 0 };
    this.open.set(res, going);
    res.once('close', () => { this.count(going); this.open.delete(res); });
  }

  /** Where the player is. The last report may come after it closed, or after the next title began: that one starts nothing. */
  report(entry, what, { position, currentTime, duration }) {
    if (!entry || !what || this.now() - entry.at > PLAYING_FOR || (entry.key && entry.key !== what.key)) return;
    Object.assign(entry, what);
    if (Number(position ?? currentTime) >= 0) entry.position = Number(position ?? currentTime);
    if (Number(duration) > 0) entry.duration = Number(duration);
  }

  /** Adds what went out since the last look. */
  count(going) {
    const written = going.socket?.bytesWritten || 0, entry = this.shown.get(going.device.id), bytes = written - going.counted;
    going.counted = written;
    if (!entry || bytes <= 0) return;
    const time = this.now();
    entry.at = time; entry.sent.push([time, bytes]);
    entry.sent = entry.sent.filter(([at]) => time - at < RATE_OVER);
  }

  /** Who has which title of the library on: [{ userId, id }]. */
  titlesOn() {
    const time = this.now();
    return [...this.shown].flatMap(([deviceId, entry]) => {
      const device = this.watchTimes.devices.get(deviceId);
      return device?.userId && entry.key && entry.kind === 'title' && time - entry.at < PLAYING_FOR && !this.watchTimes.isStopped(device) ? [{ userId: device.userId, id: entry.key }] : [];
    });
  }

  list(people) {
    for (const going of this.open.values()) this.count(going);
    const time = this.now(), nameOf = id => people.find(user => user.id === id)?.name || '';
    const rate = ({ sent }) => Math.round(sent.reduce((sum, [at, bytes]) => sum + (time - at < RATE_OVER ? bytes : 0), 0) * 8 / (RATE_OVER / 1000) / 100000) / 10;
    const watching = [], lately = [];
    for (const [id, entry] of this.shown) if (!this.watchTimes.devices.has(id)) this.shown.delete(id);
    for (const device of this.watchTimes.devices.values()) {
      const entry = this.shown.get(device.id);
      const about = { id: device.id, device: device.name || device.called || device.kind, kind: device.kind, address: device.address || '', user: nameOf(device.userId) };
      if (entry && time - entry.at < PLAYING_FOR && !this.watchTimes.isStopped(device)) {
        watching.push({ ...about, title: entry.title || 'Something', detail: entry.detail, live: entry.kind === 'channel', since: entry.since, position: entry.position, duration: entry.duration, mbps: rate(entry) });
      } else if (device.userId && time - device.lastSeen < SEEN_LATELY) lately.push({ ...about, lastSeen: device.lastSeen });
    }
    return { watching: watching.sort((a, b) => a.since - b.since), lately: lately.sort((a, b) => b.lastSeen - a.lastSeen), mbps: Math.round(watching.reduce((sum, { mbps }) => sum + mbps, 0) * 10) / 10 };
  }
}

module.exports = { NowWatching };
