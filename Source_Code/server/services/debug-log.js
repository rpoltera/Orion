'use strict';
/** What Settings > Debug shows: every action, everything that failed, and what the server complained about. */

const KEEP_LINES = 1000;
const LOOK_BACK = 30;           // a repeat of one of the last lines is counted, not written again
const SLOW_MS = 3000;
const CHANGES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const QUIET = /^\/api\/debug(\/|$)/;

/** Requests people think of by name. Anything else shows as its address. */
const ACTIONS = [
  ['POST', /^\/api\/users$/, 'Create user'],
  ['DELETE', /^\/api\/users\/[^/]+$/, 'Delete user'],
  ['PUT', /^\/api\/users\/[^/]+\/access$/, 'Change what a user can watch'],
  ['PUT', /^\/api\/users\/[^/]+$/, 'Change user'],
  ['POST', /^\/api\/auth\/login$/, 'Sign in'],
  ['POST', /^\/api\/auth\/logout$/, 'Sign out'],
  ['POST', /^\/api\/setup\/init$/, 'First set-up'],
  ['POST', /^\/api\/(settings|config)$/, 'Save settings'],
  ['PUT', /^\/api\/(settings|config)$/, 'Save settings'],
];

const SECRETS = [
  [/([?&](?:[a-z_-]*(?:token|key|password|secret|sid|reset))=)[^&\s"']+/gi, '$1***'],
  [/(["']?(?:[a-z_-]*(?:token|password|secret|api_?key))["']?\s*[:=]\s*["']?)[^\s"',&}]+/gi, '$1***'],
  [/(Bearer\s+)[\w.~+/=-]+/gi, '$1***'],
  [/(\/\/)[^/\s:@]+:[^/\s@]+@/g, '$1***@'],
];
const withoutSecrets = text => SECRETS.reduce((clean, [pattern, safe]) => clean.replace(pattern, safe), String(text));
const readable = value => (value instanceof Error ? value.message : typeof value === 'string' ? value : JSON.stringify(value));

class DebugLog {
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.enabled = false;
    this.lines = [];
  }

  toggle() { this.enabled = !this.enabled; return this.enabled; }
  clear() { this.lines = []; }

  add(text, detail = '') {
    if (!this.enabled) return;
    const clean = withoutSecrets(text).slice(0, 400);
    const at = this.now();
    const repeated = this.lines.slice(-LOOK_BACK).find(line => line.text === clean);
    if (repeated) { Object.assign(repeated, { at, detail, times: repeated.times + 1 }); return; }
    this.lines.push({ at, text: clean, detail, times: 1 });
    if (this.lines.length > KEEP_LINES) this.lines.splice(0, this.lines.length - KEEP_LINES);
  }

  /** The lines as text, oldest first. */
  read() {
    return this.lines.map(({ at, text, detail, times }) => {
      const time = new Date(at).toTimeString().slice(0, 8);
      return `[${time}] ${text}${detail ? ` (${detail})` : ''}${times > 1 ? ` ×${times}` : ''}`;
    });
  }

  /** Express middleware. Goes before sign-in checks, so refused requests show up too. */
  requests() {
    return (req, res, next) => {
      const path = req.path;
      if (!this.enabled || QUIET.test(path)) return next();
      const started = this.now();
      let reason = '';
      const json = res.json;
      res.json = body => { if (res.statusCode >= 400) reason = readable(body?.error ?? ''); return json.call(res, body); };
      res.on('finish', () => {
        const took = this.now() - started;
        const failed = res.statusCode >= 400;
        if (!failed && !CHANGES.has(req.method) && took < SLOW_MS) return;
        const known = ACTIONS.find(([method, address]) => method === req.method && address.test(path));
        const result = failed ? `ERROR ${res.statusCode}${reason ? `: ${reason}` : ''}` : 'done';
        this.add(`${known ? known[2] : `${req.method} ${path}`} → ${result}`, `${took} ms`);
      });
      return next();
    };
  }

  /** Copies the server's own warnings and errors in; they still go to the normal log. */
  follow(output = console) {
    for (const [method, label] of [['warn', 'WARNING'], ['error', 'ERROR']]) {
      const original = output[method].bind(output);
      output[method] = (...parts) => { original(...parts); this.add(`Server ${label}: ${parts.map(readable).join(' ')}`); };
    }
  }
}

module.exports = { DebugLog };
