'use strict';
// What differs between Linux, Windows and a Mac: where Orion keeps its data, and where ffmpeg is.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const isWindows = process.platform === 'win32';
const HOMES = {
  win32: () => path.join(process.env.ProgramData || 'C:\\ProgramData', 'Orion'),
  darwin: () => path.join(os.homedir(), 'Library', 'Application Support', 'Orion'),
};
const DATA_DIR = process.env.ORION_DATA_DIR || (HOMES[process.platform] || (() => '/var/lib/orion'))();
const dataPath = (...names) => path.join(DATA_DIR, ...names);

/** ORION_FFMPEG / ORION_FFPROBE, else the one of the system, else the bare name. */
function findProgram(name) {
  const chosen = process.env[`ORION_${name.toUpperCase()}`];
  if (chosen) return chosen;
  const usual = `/usr/bin/${name}`;
  if (!isWindows && fs.existsSync(usual)) return usual;
  try { return execFileSync(isWindows ? 'where' : 'which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/)[0].trim() || name; } catch { return name; }
}

/** A command for spawn that leaves the processor to everything else first. Windows has no such command: it runs as usual. */
const quietly = (level, command, args) => (isWindows ? [command, args] : ['nice', ['-n', String(level), command, ...args]]);

module.exports = { isWindows, DATA_DIR, dataPath, FFMPEG: findProgram('ffmpeg'), FFPROBE: findProgram('ffprobe'), quietly };
