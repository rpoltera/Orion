'use strict';
// Event-loop watchdog. Orion runs every channel on one Node event loop, so a loop that stops
// responding freezes all channels while systemd still sees a healthy process. The main thread
// writes a heartbeat into shared memory once a second; a worker thread (which keeps running when
// the main loop is blocked) checks it. If the heartbeat is older than LIMIT seconds the worker
// logs the event and SIGKILLs the process; systemd restarts it and the channel ffmpegs survive
// the restart (restart-survival.js), so the cost is the ~28 s restart instead of a dead server.
//
// Env: ORION_WATCHDOG_LIMIT (seconds, default 60, 0 disables), ORION_WATCHDOG_LOG (log path),
//      ORION_WATCHDOG_DRYRUN=1 (log only, do not kill).
const { dataPath } = require('./platform');
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const fs = require('fs');

const LIMIT = Number(process.env.ORION_WATCHDOG_LIMIT !== undefined ? process.env.ORION_WATCHDOG_LIMIT : 60);
const LOG = process.env.ORION_WATCHDOG_LOG || dataPath('loop-watchdog.log');

if (isMainThread) {
  let worker = null;
  let timer = null;
  function start() {
    if (worker || !(LIMIT > 0)) return;
    const sab = new SharedArrayBuffer(8);
    const beat = new Int32Array(sab);
    const tick = () => Atomics.store(beat, 0, Math.floor(Date.now() / 1000));
    tick();
    timer = setInterval(tick, 1000);
    timer.unref();
    worker = new Worker(__filename, { workerData: { sab, limit: LIMIT, log: LOG, dry: process.env.ORION_WATCHDOG_DRYRUN === '1', pid: process.pid,
      t0: Date.now(),
      bootSecs: Number(process.env.ORION_WATCHDOG_BOOTSECS !== undefined ? process.env.ORION_WATCHDOG_BOOTSECS : 300),
      bootLimit: Number(process.env.ORION_WATCHDOG_BOOTLIMIT !== undefined ? process.env.ORION_WATCHDOG_BOOTLIMIT : 240) } });
    worker.unref();
    worker.on('error', (e) => console.error('[LoopWatchdog] worker error: ' + e.message));
  }
  function stop() {
    try { if (timer) clearInterval(timer); } catch {}
    try { if (worker) worker.postMessage('stop'); } catch {}
  }
  if (!process.env.ORION_WATCHDOG_NOAUTOSTART) start();
  module.exports = { start, stop, LIMIT };
} else {
  const beat = new Int32Array(workerData.sab);
  let stopped = false;
  parentPort.on('message', (m) => { if (m === 'stop') stopped = true; });
  let fired = false;
  const t = setInterval(() => {
    if (stopped || fired) return;
    const age = Math.floor(Date.now() / 1000) - Atomics.load(beat, 0);
    // Boot is slow under load (the 03:00 restart on 2026-11-10 blocked the loop for 60+ s while the
    // 720p builder had the box at load 60+, and the 60 s limit killed a healthy boot). During the
    // first BOOTSECS seconds use the longer BOOTLIMIT.
    const booting = (Date.now() - workerData.t0) < workerData.bootSecs * 1000;
    if (age <= (booting ? Math.max(workerData.limit, workerData.bootLimit) : workerData.limit)) return;
    fired = true;
    try {
      fs.appendFileSync(workerData.log, new Date().toISOString() + ' event loop unresponsive for ' + age + 's' +
        (workerData.dry ? ' (dry run, not killing)' : ', killing pid ' + workerData.pid) + '\n');
    } catch {}
    if (!workerData.dry) { try { process.kill(workerData.pid, 'SIGKILL'); } catch {} }
  }, 2000);
  t.unref && t.ref(); // keep the worker alive for as long as the process is
}
