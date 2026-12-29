'use strict';
/**
 * At home Orion works as before. From anywhere else nothing shows until somebody signs in:
 * no library, no names, no pictures, no video. Only the sign-in page itself is open.
 */
const net = require('net');

const HOME = new net.BlockList();
for (const [address, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16]]) HOME.addSubnet(address, bits, 'ipv4');
for (const [address, bits] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]]) HOME.addSubnet(address, bits, 'ipv6');
const HOME_NAME = /^[^.:]+$|\.(local|lan|home|internal|localdomain|localhost|home\.arpa)$/i;

const COOKIE = 'orion_session';
const REMEMBER_MS = 12 * 60 * 60 * 1000;
const PAGE = /^\/(index\.html|icon\.png|logo\.png|favicon\.ico|orion-splash\.jpg|manifest\.json)?$|^\/static\/(js|css|media)\/[\w.-]+$/;
const SIGN_IN = /^\/api\/(setup\/(status|init)|auth\/[a-z-]+)$/;
/** What a TV fetches without being able to say who it is: pictures and video, never lists or settings. */
const MEDIA = /^\/sf\/(stream|hls|presegs|preseg-file|preseg-channel)\/|^\/api\/(stream|hls|thumb|localimage|clearlogo-show|trailers|home-trailer|tv-trailer[a-z-]*|clips\/stream|cinema|roku\/(artwork|scenes|subtitles|seek-pictures))(\/|$)/;
/** Asked for before sign-in; from outside these give nothing away. */
const WITHOUT_NAMES = { '/api/health': { ok: true }, '/api/users': { users: [] }, '/api/roku/users': { users: [] } };
const READS = new Set(['GET', 'HEAD']);

const plain = address => String(address || '').trim().replace(/^\[|\](:\d+)?$/g, '').replace(/^::ffff:/i, '').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1').replace(/%.*$/, '');
const isHome = address => { const kind = net.isIP(address); return kind > 0 && HOME.check(address, kind === 6 ? 'ipv6' : 'ipv4'); };
const listed = header => String(header || '').split(',').map(plain).filter(Boolean);

/** Who is really asking. A proxy's own word only counts when the proxy is in the house. */
function visitor(req) {
  const peer = plain(req.socket?.remoteAddress);
  if (!isHome(peer)) return { address: peer, outside: true };
  const direct = listed(req.headers['cf-connecting-ip']);
  const passedOn = [...direct, ...listed(req.headers['x-real-ip']), ...listed(req.headers['x-forwarded-for'])];
  if (passedOn.length) {
    const outside = passedOn.some(address => !isHome(address));
    const last = listed(req.headers['x-forwarded-for']).pop();
    return { address: direct[0] || last || passedOn[0], outside };
  }
  if (req.headers.forwarded || req.headers['cf-ray']) return { address: peer, outside: true };
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  return { address: peer, outside: Boolean(host) && !isHome(plain(host)) && !HOME_NAME.test(host) };
}

const cookieOf = req => new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]+)`).exec(req.headers.cookie || '')?.[1] || '';

class OutsideAccess {
  constructor({ auth, now = Date.now }) {
    this.auth = auth;
    this.now = now;
    this.known = new Map();         // address -> Map(user -> { token, until }): who signed in on which network
  }

  /** The sign-in this request carries, and whether it came along by itself as a cookie. */
  session(req) {
    const header = String(req.headers.authorization || '').replace(/^Bearer /, '').trim();
    const inAddress = new URL(req.url, 'http://orion').searchParams.get('token') || '';
    const sent = [header, inAddress].find(token => token && this.auth.lookup(token));
    if (sent) return { token: sent, byCookie: false };
    const cookie = READS.has(req.method) ? cookieOf(req) : '';      // a cookie alone may look, not change
    return cookie && this.auth.lookup(cookie) ? { token: cookie, byCookie: true } : null;
  }

  remember(address, token) {
    if (this.known.size > 500) for (const key of this.known.keys()) if (!this.signInOn(key)) this.known.delete(key);
    const people = this.known.get(address) || new Map();
    const { userId } = this.auth.lookup(token) || {};
    people.delete(userId);
    this.known.set(address, people.set(userId, { token, until: this.now() + REMEMBER_MS }));
  }

  /** The sign-in that counts for a player on this network that cannot say who it is: an admin's, or else the latest. */
  signInOn(address) {
    const people = [...(this.known.get(address)?.values() || [])].filter(({ token, until }) => until > this.now() && this.auth.lookup(token)).reverse();
    return (people.find(({ token }) => this.auth.lookup(token).role === 'admin') || people[0])?.token || '';
  }

  /** For the live-updates connection, which does not pass through the middleware. */
  allows(req) {
    req.fromOutside = visitor(req).outside;
    req.signInToken = this.session(req)?.token;
    return process.env.ORION_DISABLE_AUTH === '1' || !req.fromOutside || Boolean(req.signInToken);
  }

  middleware() {
    return (req, res, next) => {
      const { address, outside } = visitor(req);
      req.visitorAddress = address;
      req.fromOutside = outside;
      if (outside) delete req.headers['x-orion-internal'];          // only Orion itself says that
      if (!outside || process.env.ORION_DISABLE_AUTH === '1' || req.method === 'OPTIONS') return next();
      if (READS.has(req.method) && PAGE.test(req.path)) return next();
      res.setHeader('CDN-Cache-Control', 'no-store');               // nothing private stays behind in a cache on the way
      const session = this.session(req);
      if (session) {
        this.remember(address, session.token);
        req.signInToken = session.token;                            // also when it came along as a cookie
        if (cookieOf(req) !== session.token) this.setCookie(req, res, session.token);
        return next();
      }
      if (SIGN_IN.test(req.path)) return next();
      if (READS.has(req.method)) {
        const known = MEDIA.test(req.path) && this.signInOn(address);
        if (known) { req.signInToken = known; return next(); }
        if (Object.hasOwn(WITHOUT_NAMES, req.path)) return res.json(WITHOUT_NAMES[req.path]);
        if (/text\/html/.test(req.headers.accept || '') && !/^\/(api|sf)\//.test(req.path)) return res.redirect(302, '/');
      }
      return res.status(401).json({ error: 'Please sign in to Orion', code: 'NO_AUTH' });
    };
  }

  setCookie(req, res, token) {
    const secure = req.headers['x-forwarded-proto'] === 'https' || req.socket?.encrypted;
    res.append('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(this.auth.TOKEN_TTL_MS / 1000)}${secure ? '; Secure' : ''}`);
  }
}

module.exports = { OutsideAccess, visitor };
