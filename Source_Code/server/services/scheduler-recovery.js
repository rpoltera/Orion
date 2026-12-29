'use strict';
// A task marked "running" when the server starts was cut off by the restart.
// Left alone it blocks "Run now" for good, so hand it back as a failed run.
function releaseInterruptedTasks(tasks) {
  const stuck = (tasks || []).filter(task => task.lastStatus === 'running');
  for (const task of stuck) {
    task.lastStatus = 'error';
    task.lastError = 'Interrupted by a server restart';
  }
  return stuck.map(task => task.name);
}

module.exports = { releaseInterruptedTasks };
