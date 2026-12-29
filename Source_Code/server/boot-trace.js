'use strict';
// Temporary boot profiler: logs any require() that takes > 100 ms (inclusive of its children).
const Module = require('module');
const orig = Module.prototype.require;
let depth = 0;
Module.prototype.require = function (id) {
  const t = process.hrtime.bigint(); depth++;
  try { return orig.apply(this, arguments); }
  finally {
    depth--;
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    if (ms > 100) console.log('[BootTrace] ' + '  '.repeat(depth) + 'require(' + id + ') ' + ms.toFixed(0) + 'ms (t=' + process.uptime().toFixed(1) + 's)');
  }
};
console.log('[BootTrace] preload t=' + process.uptime().toFixed(2) + 's');
