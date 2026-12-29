'use strict';
/**
 * Movements Orion can give a still logo. Every one plays once at the start of a round and then holds still,
 * so a logo that comes and goes moves as it comes, and one that stays moves now and then.
 */
const RATE = 15, ROUND = 20, MOVING = 3;        // pictures a second, and seconds
const DONE = 'min(T/2.4,1)', SMOOTH = `(${DONE}*${DONE}*(3-2*${DONE}))`;
const glow = (at, wide) => `220*exp(-pow((X+Y*0.5-${at})/(W*${wide}),2))`;

/** Where a point of the logo comes from (x, y), the light on it and how much of it is seen, at the time T. */
const MOVES = {
  shine: { light: glow(`(W+H)*1.3*${DONE}+W*0.15`, 0.07) },
  spin: { x: `(X-W/2)/max(abs(cos(2*PI*${SMOOTH})),0.02)+W/2` },
  pulse: { x: `(X-W/2)/(1-0.2*abs(sin(2*PI*${DONE})))+W/2`, y: `(Y-H/2)/(1-0.2*abs(sin(2*PI*${DONE})))+H/2` },
  drop: { y: `Y+H*abs(cos(2.5*PI*${DONE}))*pow(1-${DONE},1.5)` },
  draw: { light: glow(`(W*1.3+H)*${DONE}`, 0.05), seen: `clip(((W*1.3+H)*${DONE}-X-Y*0.5)/(W*0.04),0,1)` },
};

/** The movement as ffmpeg filters that turn one picture into a whole round. */
function moveFilters(move) {
  const { x = 'X', y = 'Y', light = '0', seen = '1' } = MOVES[move];
  const color = plane => `${plane}='min(255,${plane}(${x},${y})+${light})'`;
  return [`loop=loop=-1:size=1`, `settb=1/${RATE}`, 'setpts=N', `fps=${RATE}`, `trim=duration=${MOVING}`, 'format=gbrap',
    `geq=${['r', 'g', 'b'].map(color).join(':')}:a='alpha(${x},${y})*between(${x},0,W-1)*between(${y},0,H-1)*${seen}'`,
    `tpad=stop_mode=clone:stop_duration=${ROUND - MOVING}`].join(',');
}

module.exports = { MOVES: Object.keys(MOVES), moveFilters, RATE, ROUND };
