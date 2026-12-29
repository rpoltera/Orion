'use strict';
// Eases off a conversion that is already far ahead of the viewer: it then runs
// one second in every five, so it still finishes, but leaves the graphics card
// and the drives to everyone else.
const fs = require('fs');
const path = require('path');

const AHEAD = 300;        // pieces of video (about ten minutes) the viewer always has waiting
const CYCLE = 5;          // seconds
const canPause = process.platform !== 'win32';

const pieceNumber = name => Number((/^seg(\d+)\.ts$/.exec(name) || [])[1]);
const pieceName = number => `seg${String(number).padStart(5, '0')}.ts`;

function noteWatched(session, piece) {
  const number = pieceNumber(piece);
  if (Number.isFinite(number)) session.watched = number;
}

function signal(session, name) {
  try { process.kill(session.proc.pid, name); } catch { /* it just finished */ }
}

function pace(session, second) {
  if (!canPause || !session.proc || session.proc.exitCode !== null) return;
  const farAhead = fs.existsSync(path.join(session.segDir, pieceName((session.watched || 0) + AHEAD)));
  const rest = farAhead && second % CYCLE !== 0;
  if (rest === Boolean(session.resting)) return;
  session.resting = rest;
  signal(session, rest ? 'SIGSTOP' : 'SIGCONT');
}

module.exports = { noteWatched, pace, AHEAD };
