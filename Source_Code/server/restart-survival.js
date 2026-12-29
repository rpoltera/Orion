'use strict';
// Restart survival: lets channel ffmpegs outlive an Orion restart/crash and be adopted by the
// next Orion process instead of being killed and rebuilt (which blanked every channel).
//
// Requires KillMode=process in orion.service so systemd only signals node. The ffmpegs are then
// re-parented to init (ppid 1). On boot this module scans for them once (before any channel
// starts); streamforge.js / playout-engine.js take their channel's orphan with takeOrphan(),
// verify it is exactly what they would launch now, and wrap it in a stub child. Anything not
// adopted is killed. After a grace period all unclaimed orphans are killed.
//
// Escape hatch: create /var/lib/orion/no-adopt (or ORION_NO_ADOPT=1) before starting Orion and
// every orphan is killed on boot, i.e. the old behaviour (use after changing ffmpeg arguments).
const { dataPath } = require('./platform');
const fs = require('fs');
const { EventEmitter } = require('events');

const HLS_ROOT = dataPath('sf', 'hls') + '/';
const CLK = 100;
const orphans = new Map();      // channelId -> [info], newest first
let _selfStartTicks = null;
const stats = { found: 0, adopted: 0, killed: 0, swept: 0, rejected: 0 };

function _statOf(pid) {
  const s = fs.readFileSync('/proc/' + pid + '/stat', 'utf8');
  const rest = s.slice(s.lastIndexOf(')') + 2).split(' ');   // rest[0] = state
  return { state: rest[0], ppid: Number(rest[1]), startTicks: Number(rest[19]) };
}
// /proc starttime is relative to the HOST boot while /proc/uptime is container-relative here, so
// age is measured against this process's own start instead.
function ageSec(startTicks) {
  if (_selfStartTicks === null) _selfStartTicks = _statOf(process.pid).startTicks;
  return (_selfStartTicks / CLK + process.uptime()) - startTicks / CLK;
}
function _flagNoAdopt() {
  try { if (process.env.ORION_NO_ADOPT === '1') return true; fs.accessSync(dataPath('no-adopt')); return true; } catch { return false; }
}
function _kill(pid, sig) { try { process.kill(pid, sig || 'SIGKILL'); return true; } catch { return false; } }

function _scan() {
  const found = [];
  let names;
  try { names = fs.readdirSync('/proc'); } catch { return found; }
  const myUid = process.getuid ? process.getuid() : -1;
  for (const d of names) {
    if (d.charCodeAt(0) < 48 || d.charCodeAt(0) > 57) continue;
    try {
      const comm = fs.readFileSync('/proc/' + d + '/comm', 'utf8').trim();
      if (comm !== 'ffmpeg' && comm !== 'ffprobe') continue;
      if (myUid >= 0 && fs.statSync('/proc/' + d).uid !== myUid) continue;
      const st = _statOf(d);
      if (st.ppid !== 1) continue;                // still someone's child (including ours)
      const args = fs.readFileSync('/proc/' + d + '/cmdline', 'utf8').split('\0');
      if (args[args.length - 1] === '') args.pop();
      const m = args.join(' ').match(/\/var\/lib\/orion\/sf\/hls\/([0-9a-f-]{36})\//);
      // args excludes argv[0] so it compares directly with the vector passed to spawn()
      found.push({ pid: Number(d), comm, args: args.slice(1), channelId: m ? m[1] : null, startTicks: st.startTicks,
                   startMs: Date.now() - ageSec(st.startTicks) * 1000 });
    } catch { /* process vanished */ }
  }
  return found;
}

function init() {
  const noAdopt = _flagNoAdopt();
  const all = _scan();
  for (const o of all) {
    stats.found++;
    if (!o.channelId || noAdopt) { _kill(o.pid); stats.killed++; continue; }   // not a channel output / adoption off
    if (!orphans.has(o.channelId)) orphans.set(o.channelId, []);
    orphans.get(o.channelId).push(o);
  }
  for (const list of orphans.values()) list.sort((a, b) => b.startMs - a.startMs);
  console.log('[RestartSurvive] found ' + all.length + ' orphan ffmpeg: ' + [...orphans.values()].reduce((n, l) => n + l.length, 0) +
    ' channel outputs held for adoption, ' + stats.killed + ' killed' + (noAdopt ? ' (adoption disabled)' : ''));
  // Whatever nobody claims is dead weight (disabled / removed / unchanged-source channels).
  setTimeout(sweep, 180000).unref();
}

// Returns the newest orphan for the channel (others for that channel are killed) or null.
// The caller must adopt it (stub()) or discard it (kill()).
function takeOrphan(channelId) {
  const list = orphans.get(channelId);
  if (!list || !list.length) return null;
  orphans.delete(channelId);
  for (const extra of list.slice(1)) { _kill(extra.pid); stats.killed++; }
  return list[0];
}
function kill(o) { if (o) { _kill(o.pid); stats.killed++; stats.rejected++; } }

function sweep() {
  for (const [id, list] of orphans) for (const o of list) { _kill(o.pid); stats.swept++; }
  if (orphans.size) console.log('[RestartSurvive] killed ' + stats.swept + ' unclaimed orphan ffmpeg after grace period');
  orphans.clear();
}

// Stand-in for a ChildProcess we did not spawn. Emits 'exit' when the pid goes away.
class AdoptedProc extends EventEmitter {
  constructor(o, exitCodeFn) {
    super();
    this.pid = o.pid; this.killed = false; this.exitCode = null; this.signalCode = null; this.adopted = true;
    this._o = o; this._exitCodeFn = exitCodeFn; this._gone = false;
    this._t = setInterval(() => this._poll(), 1000); this._t.unref();
  }
  _alive() {
    try { const st = _statOf(this.pid); return st.startTicks === this._o.startTicks && st.state !== 'Z'; } catch { return false; }
  }
  _poll() {
    if (this._gone || this._alive()) return;
    this._gone = true; clearInterval(this._t);
    let code = 1; try { if (this._exitCodeFn) code = this._exitCodeFn(); } catch {}
    this.exitCode = code;
    this.emit('exit', code, null);
  }
  kill(sig) { this.killed = true; return _kill(this.pid, sig || 'SIGTERM'); }
}
function stub(o, exitCodeFn) { stats.adopted++; return new AdoptedProc(o, exitCodeFn); }

// Called from Orion's SIGTERM/SIGINT handler: channel outputs keep running, everything else
// (preseg builds, probes, one-off transcodes) is ended as it was before KillMode=process.
function killNonChannelChildren() {
  let n = 0;
  try {
    for (const d of fs.readdirSync('/proc')) {
      if (d.charCodeAt(0) < 48 || d.charCodeAt(0) > 57) continue;
      try {
        if (_statOf(d).ppid !== process.pid) continue;
        const comm = fs.readFileSync('/proc/' + d + '/comm', 'utf8').trim();
        if (comm !== 'ffmpeg' && comm !== 'ffprobe') continue;
        const cmd = fs.readFileSync('/proc/' + d + '/cmdline', 'utf8');
        if (cmd.indexOf(HLS_ROOT) !== -1) continue;       // channel output: leave running
        process.kill(Number(d), 'SIGTERM'); n++;
      } catch {}
    }
  } catch {}
  return n;
}

// Compare argument vectors ignoring values that legitimately differ between launches.
function normArgs(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-ss' || a === '-output_ts_offset' || a === '-gpu' || a === '-hwaccel_device' || a === '-start_number') { i++; continue; }
    if (a === '-hls_flags') { out.push(a, String(args[i + 1]).replace('+discont_start', '')); i++; continue; }
    out.push(a);
  }
  return out;
}
// First difference between two argument vectors (for the log when a process is not adoptable).
function diffArgs(want, have) {
  const a = normArgs(want), b = normArgs(have);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) return 'arg ' + i + ': want ' + JSON.stringify(a[i]) + ' have ' + JSON.stringify(b[i]);
  }
  return 'identical';
}
function argVal(args, flag) { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; }

init();
module.exports = { takeOrphan, kill, stub, normArgs, diffArgs, argVal, ageSec, killNonChannelChildren, sweep, stats, HLS_ROOT };
