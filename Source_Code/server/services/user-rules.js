'use strict';
/**
 * What a user who is not an admin may do, for everything the server answers.
 *
 * Only what is listed here is open to them; anything new is for admins until it is added. Titles and channels somebody was
 * not given are left out of every answer and cannot be started, whichever page or app asks.
 */
const path = require('path');
const { resolveAccess, itemVisibleToUser, collectionVisibleToUser, customLibraryVisibleToUser, liveItemVisibleToUser } = require('./media-access');
const { showIdOf } = require('./show-groups');

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Looking around and watching. */
const OPEN_READS = [
  /^\/(auth|setup|users|library|collections|custom-libraries|categories|recently-released|recommendations|random|smart|home|for-user|progress|watchlist|favorites|ratings|queue|party|themes)(\/|$)/i,
  /^\/(stream|hls|playback|subtitles|chapters|markers|seek-pictures|cinema|roku|trailers|tv-trailers|tmdb|next-episode|shuffle|title-words|tv\/next|audio|overlays|prerolls|season-poster|clips\/stream|lineups\/logo)(\/|$)/i,
  /^\/(health|search|config|settings|content-ratings|continue-watching|watch-time|streams|poster|localimage|thumb|assistant\/config|autocollections\/holidays\/featured|apps\/newest|iptv\/(channels|guide|on-now(\/[^/]+)?)|intro-detect)\/?$/i,
  /^\/downloads(\/|$)/i, /^\/(requests(\/find)?|sign-in-safety|your-year|helper)\/?$/i,
  /^\/(clearlogo|clearlogo-movie|clearlogo-show)\//i, /^\/(home-trailer(\/[^/]+)?|trailer-file|movie-trailer[a-z-]*|tv-trailer[a-z-]*)\/?$/i,
  /^\/sf\/(channels|schedule|now-playing-all|epg|epg\/guide|epg\/programs)\/?$/i, /^\/sf\/channel-logo\/[^/]+\/?$/i, /^\/sf\/channels\/[^/]+\/(now-playing|live-proxy)\/?$/i,
];
const CLOSED_READS = /^\/(library\/(paths|probe|[^/]+\/(cleanup[^/]*|smart-dedup))|cinema\/options|(hls|playback)\/status)(\/|$)/i;
/** What players at home that know no sign-in read besides. */
const HOME_READS = /^\/sf\/(xmltv|epg)\.xml$/i;
const THIS_MACHINE = /^(127\.|::1$|::ffff:127\.)/;
/** Watching, and what belongs to the user alone. */
const OPEN_CHANGES = [
  /^\/(auth|setup)\//i,
  /^\/(playback|hls)\/[^/]+$/i, /^\/stream\/live\/[^/]+$/i, /^\/(roku\/)?progress\/[^/]+$/i, /^\/sf\/channels\/[^/]+\/watch$/i,
  /^\/watch-time\/pin$/i, /^\/(watchlist|activity|bandwidth|device\/register|debug\/client)$/i, /^\/(favorites|ratings|queue|party)\//i,
  /^\/assistant\/(chat|tts|voice)$/i,
  /^\/downloads(\/[^/]+)?$/i, /^\/your-year\/letter$/i, /^\/helper$/i, /^\/requests(\/[^/]+)?$/i, /^\/sign-in-safety\/(two-step(\/(confirm|off))?|sign-ins\/[^/]+)$/i,      // their own; answering is for admins
  /^\/users\/[^/]+$/i, /^\/users\/[^/]+\/password$/i,      // their own profile only, see below
];
/** Addresses for players, which stand outside /api. */
const PLAYER_READS = /^\/sf\/(stream|hls|presegs|preseg-file|preseg-channel|iptv\.m3u|xmltv\.xml|roku-guide\.json)(\/|$)/i;

const TYPES = ['movies', 'tvShows', 'music', 'musicVideos'];
const REMEMBERED_MS = 60 * 1000;
/** Details of the server itself that no viewer needs. */
const SERVER_DETAILS = /key$|token|secret|password|path$|dir$|^transcoding$/i;
const SOURCE_DETAILS = /^(url|streamUrl|filePath|fileName)$/;

const deny = (res, error, code) => res.status(403).json({ error, code });
const leaveOut = (value, details) => JSON.parse(JSON.stringify(value, (key, inner) => (details.test(key) ? undefined : inner)));
const decoded = part => { try { return decodeURIComponent(part); } catch { return part; } };
const channelId = channel => String(channel.id || channel.tvgId || channel.url || '');

/** Orion as one user may see it. */
class View {
  constructor(db, user, channels = []) {
    const access = resolveAccess(db, user);
    this.hidden = new Set(); this.shows = new Set(); this.files = new Set(); this.channels = new Set();
    const shownFiles = new Set();
    for (const type of TYPES) for (const item of db[type] || []) {
      const file = item.filePath && path.posix.basename(item.filePath);
      if (itemVisibleToUser(db, item, type, user, access)) { if (type === 'tvShows') this.shows.add(showIdOf(item)); if (file) shownFiles.add(file); continue; }
      this.hidden.add(String(item.id)); if (file) { this.hidden.add(item.filePath); this.files.add(file); }
    }
    for (const file of shownFiles) this.files.delete(file);
    if (access.all) return;
    for (const collection of db.collections || []) if (!collectionVisibleToUser(collection, user, access)) this.hidden.add(String(collection.id));
    for (const library of db.customLibraries || []) if (!customLibraryVisibleToUser(library, user, access, db)) this.hidden.add(String(library.id));
    for (const channel of db.iptvChannels || []) if (!liveItemVisibleToUser(channel, 'iptvChannels', user, access, db)) for (const name of [channelId(channel), `iptv:${channel.id}`, channel.url]) if (name) this.hidden.add(name);
    for (const channel of channels) if (!liveItemVisibleToUser(channel, 'liveChannels', user, access, db)) { this.channels.add(String(channel.id)); this.hidden.add(String(channel.id)); }
  }

  seesShow(show) { return this.shows.has(show.id) || (show._altNames || []).some(name => this.shows.has(showIdOf({ seriesTitle: name }))); }

  hidesChannel(id) { return this.channels.has(String(id)); }

  /** Whether a request names something hidden, also when a file is written another way. */
  names(value) { return this.hidden.has(value) || (value.startsWith('/') && (this.hidden.has(path.posix.normalize(value)) || this.files.has(path.posix.basename(value)))); }

  hides(value) {
    if (typeof value === 'string') return this.hidden.has(value);
    if (!value || typeof value !== 'object') return false;
    if (typeof value.id === 'string' && value.id.startsWith('show_')) return !this.seesShow(value);
    return [value.id, value.mediaId, value.filePath].some(key => key != null && this.hidden.has(String(key)));
  }

  /** The same answer without the titles this user was not given; the answer itself, which may be the library's own, stays as it is. */
  without(value, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 5) return value;
    if (Array.isArray(value)) {
      const kept = value.filter(entry => !this.hides(entry)).map(entry => (entry && typeof entry === 'object' ? this.without(entry, depth + 1) : entry));
      return kept.length === value.length && kept.every((entry, i) => entry === value[i]) ? value : kept;
    }
    let copy = null;
    for (const [key, inner] of Object.entries(value)) {
      if (!inner || typeof inner !== 'object' || inner instanceof Date) continue;
      const kept = this.hides(inner) ? null : this.without(inner, depth + 1);
      if (kept !== inner) (copy ||= { ...value })[key] = kept;
    }
    return copy || value;
  }

  /** A guide without the channels this user was not given. A channel that was given shows all its programmes. */
  guide(value) {
    if (!this.channels.size || !value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.filter(entry => ![entry?.id, entry?.channelId, entry?.channel?.id ?? entry?.channel].some(id => id != null && this.hidesChannel(id)));
    return Object.fromEntries(Object.entries(value).filter(([key]) => !this.hidesChannel(key)).map(([key, inner]) => [key, Array.isArray(inner) ? this.guide(inner) : inner]));
  }
}

class UserRules {
  constructor({ db, auth, channels = () => [], now = Date.now }) { Object.assign(this, { db, auth, channels, now, views: new Map() }); }

  /** The signed-in user behind a request, or null: at home a TV may look around without signing in. */
  userOf(req) {
    const header = String(req.headers.authorization || '').replace(/^Bearer /i, '').trim();
    const session = [header, req.query?.token, req.signInToken].filter(token => typeof token === 'string' && token).map(token => this.auth.lookup(token)).find(Boolean);
    return session ? (this.db.users || []).find(user => user.id === session.userId) || null : null;
  }

  isOrdinary(req) { const user = this.userOf(req); return user ? user.role !== 'admin' : Boolean(req.fromOutside); }

  /** Nobody in particular, at home: a TV before its sign-in, or a browser on the sign-in page. It may watch, but the server itself is for admins. */
  nameless(req, res, next, address, open) {
    if ((!(this.db.users || []).length && !req.playerSite) || THIS_MACHINE.test(req.socket?.remoteAddress || '')) return next();          // being set up, or Orion itself
    if (!open && READS.has(req.method) && !HOME_READS.test(address)) {
      return req.headers.authorization ? res.status(401).json({ error: 'Sign in again', code: 'NO_AUTH' }) : deny(res, 'Access denied. The server is for admins only.', 'ADMIN_ONLY');
    }
    if (/^\/(settings|config)\/?$/i.test(address)) { const json = res.json.bind(res); res.json = body => json(leaveOut(body, SERVER_DETAILS)); }
    return next();
  }

  /** null for somebody who may see everything. */
  viewOf(user) {
    const { db } = this;
    if (user.role === 'admin' || (!user.maxRating && resolveAccess(db, user).all)) return null;
    const channels = this.channels();
    const made = [user.mediaAccess, user.maxRating, String(user.groupIds), channels.length, ...(db.groups || []).map(group => group.mediaAccess), ...[...TYPES, 'collections', 'customLibraries', 'iptvChannels'].map(key => db[key]?.length)];
    const known = this.views.get(user.id);
    if (known && known.until > this.now() && known.made.length === made.length && made.every((part, i) => part === known.made[i])) return known.view;
    const view = new View(db, user, channels);
    this.views.set(user.id, { view, made, until: this.now() + REMEMBERED_MS });
    return view;
  }

  /** What this user gets of an answer. */
  answer(req, address, user, view, body) {
    if (/^\/(roku\/)?users\/?$/i.test(address) && Array.isArray(body?.users)) {
      const others = req.fromOutside ? [] : body.users.filter(({ id }) => id !== user.id).map(({ id, name, avatar, role }) => ({ id, name, avatar, role }));
      return { ...body, users: [...body.users.filter(({ id }) => id === user.id), ...others] };
    }
    if (/^\/(settings|config)\/?$/i.test(address)) return leaveOut(body, SERVER_DETAILS);
    if (/^\/sf\//i.test(address)) return leaveOut(view ? view.guide(body) : body, SOURCE_DETAILS);
    const own = !view ? body : view.hides(body) ? null : view.without(body);
    // A stream's address can hold the owner's login at its provider; the player asks by number instead.
    if (/^\/iptv\/channels\/?$/i.test(address) && own?.channels) return { ...own, channels: own.channels.map(channel => ({ ...channel, url: `iptv:${channel.id}` })) };
    return own;
  }

  middleware() {
    return (req, res, next) => {
      const full = req.path, isApi = /^\/api(\/|$)/i.test(full), isPlayer = /^\/sf(\/|$)/i.test(full);
      if (!isApi && !isPlayer && !/^\/stalker_portal/i.test(full)) return next();       // the pages themselves
      const user = this.userOf(req);
      if ((user?.role === 'admin' && !req.playerSite) || (!user && !isApi)) return next();            // at the player, admins watch like everybody
      const address = isApi ? full.slice(4) || '/' : full;
      const open = isApi
        ? (READS.has(req.method) ? OPEN_READS.some(rule => rule.test(address)) && !CLOSED_READS.test(address) : OPEN_CHANGES.some(rule => rule.test(address)))
        : READS.has(req.method) && PLAYER_READS.test(address);
      if (!user) return this.nameless(req, res, next, address, open);
      if (!open) return deny(res, 'Access denied. The server is for admins only.', 'ADMIN_ONLY');

      // Whatever an app says, a user is always themself.
      const parts = address.split('/').map(decoded);
      if ((this.db.users || []).some(({ id }) => id !== user.id && parts.includes(id))) return deny(res, 'That belongs to another user', 'ADMIN_ONLY');
      req.ordinaryUser = user;
      req.headers['x-user-id'] = user.id;
      if (req.query.userId) req.query.userId = user.id;
      if (req.body?.userId) req.body.userId = user.id;
      if (/^\/sf\/channels\/?$/i.test(address)) req.query.light = '1';                  // the full list is for the channel builder

      const view = this.viewOf(user);
      if (view) {
        const asked = [...parts, ...Object.values(req.query).flat(), ...Object.values(req.body || {}).flat()];
        if (asked.some(value => typeof value === 'string' && view.names(value))) return deny(res, 'This title is not shared with you', 'NOT_SHARED');
        req.view = view;
      }
      delete req.headers['if-none-match'];             // an answer kept from somebody else is not theirs
      const json = res.json.bind(res);
      res.json = body => {
        res.removeHeader('ETag'); res.setHeader('Cache-Control', 'private, no-store');
        return json(res.statusCode < 400 ? this.answer(req, address, user, view, body) : body);
      };
      next();
    };
  }
}

module.exports = { UserRules, View };
