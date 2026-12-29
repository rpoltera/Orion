'use strict';
// A task marked "running" when the server starts was cut off by the restart.
// Left alone it blocks "Run now" for good, so hand it back as a failed run.
const CUT_OFF = 'Interrupted by a server restart';
const SETTLED = 5 * 60 * 1000;              // by then the channels are up again
const ONCE_IN = 20 * 60 * 60 * 1000;        // a task that ends the server itself must not do so again and again

function releaseInterruptedTasks(tasks) {
  const stuck = (tasks || []).filter(task => task.lastStatus === 'running');
  for (const task of stuck) {
    task.lastStatus = 'error';
    task.lastError = CUT_OFF;
  }
  return stuck.map(task => task.name);
}

/** Runs the tasks that a restart cut off once more. One set for the minute of a nightly restart would never finish otherwise. */
function runAgain(tasks, { run, wait = SETTLED, now = Date.now, log = console }) {
  const due = (tasks || []).filter(task => task.enabled && task.lastStatus === 'error' && task.lastError === CUT_OFF
    && !(now() - Date.parse(task.repeatedAt || 0) < ONCE_IN));
  if (!due.length) return due;
  setTimeout(async () => {
    for (const task of due) {
      if (task.lastStatus === 'running') continue;       // somebody pressed "Run now"
      task.repeatedAt = new Date(now()).toISOString();
      log.log(`[Scheduler] running again after the restart: ${task.name}`);
      try { await run(task); } catch (error) { log.error('[Scheduler] task error:', error?.message); }
    }
  }, wait).unref?.();
  return due;
}

module.exports = { releaseInterruptedTasks, runAgain };
