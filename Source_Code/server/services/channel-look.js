'use strict';
/** What is laid over the shows of a channel: its logo, what is coming up next, and the look of an old TV. */
const crypto = require('crypto');
const { AssText, clock, fitting } = require('./ass-text');
const { RATE } = require('./logo-moves');

const CORNERS = { 'top left': ['M', 'M'], 'top right': ['W-w-M', 'M'], 'bottom left': ['M', 'H-h-M'], 'bottom right': ['W-w-M', 'H-h-M'] };
const LOGO_STAYS = [5, 10];             // seconds, when the length is left to chance
const BANNER = { before: 75, lasts: 10, least: 240 };

/** Every part of the retro look as ffmpeg filters, in the order they are put on. */
const RETRO = {
  mono: ['hue=s=0', 'eq=contrast=1.12'],
  vhs: ['gblur=sigma=0.8:steps=1', 'chromashift=cbh=3:crh=-3', 'eq=saturation=1.2:contrast=0.94:brightness=0.02', 'noise=alls=7:allf=t'],
  tube: ['lenscorrection=k1=0.05:k2=0.03:i=bilinear', 'drawgrid=w=0:h=3:t=1:c=black@0.2', 'vignette=PI/5'],
};
const retroFilters = ({ retro } = {}) => (retro?.on ? Object.entries(RETRO).filter(([part]) => retro[part]).flatMap(([, filters]) => filters) : []);

/** A number from 0 to 1 that looks like chance, but is the same again for the same show: tuning in later changes nothing. */
const chance = (...of) => crypto.createHash('sha256').update(of.join('|')).digest().readUInt32BE(0) / 2 ** 32;

/**
 * The times a logo that comes and goes is seen in a show: once in every stretch of about so many minutes, somewhere in it.
 * A moving one comes when its round begins, so that it is seen from the start.
 */
function logoVisits({ seconds, minutes, round }, { seconds: lasts, show }) {
  const count = Math.max(1, Math.round(lasts / (minutes * 60))), stretch = lasts / count, [least, most] = LOGO_STAYS;
  return Array.from({ length: count }, (_, nth) => {
    const by = stretch * (nth + 0.15 + 0.7 * chance(show, nth, 'when')), from = round ? Math.floor(by / round) * round : Math.round(by);
    return { from, to: from + (seconds || Math.round(least + (most - least) * chance(show, nth, 'long'))) };
  });
}

/** When the logo is on the screen: all the time, or during its visits. */
function logoTimes(logo, program) {
  if (logo.show !== 'sometimes') return '';
  const seek = Math.round(program.seek), ahead = logoVisits(logo, program).filter(({ to }) => to > seek);
  return `:enable='${ahead.map(({ from, to }) => `between(t,${+(from - seek).toFixed(3)},${+(to - seek).toFixed(3)})`).join('+') || 0}'`;
}

/** A moving logo goes round and round without drifting, and is as far as it would be had the show been watched from its start. */
const goesRound = ({ round }, seek) => `,loop=loop=-1:size=${Math.round(round * RATE)},setpts=N/${RATE}/TB,trim=start=${(Math.round(seek) % round).toFixed(3)},setpts=PTS-STARTPTS`;

/** The words of the banner, on screen shortly before a show is over. Null when there is no time for it. */
function banner({ next, startsAt, seconds, seek }) {
  const from = seconds - BANNER.before - seek;
  if (!next || seconds < BANNER.least || from < 1) return null;
  const when = { from, to: from + BANNER.lasts, tags: '\\fad(400,400)' };
  const words = fitting(next, 420, 19), width = Math.max(200, words.length * 13 + 34);
  return new AssText().box({ ...when, x: 34, y: 366, width, height: 62, color: 0x0a1836, tags: '\\alpha&H30&\\fad(400,400)' })
    .box({ ...when, x: 34, y: 366, width: 5, height: 62, color: 0x2f7bff, layer: 1 })
    .add(`COMING UP NEXT${startsAt ? `, ${clock(startsAt)}` : ''}`, { ...when, x: 50, y: 374, size: 12, color: 0xb8c6e0, align: 7, layer: 2 })
    .add(words, { ...when, x: 50, y: 393, size: 19, bold: true, align: 7, layer: 2 });
}

/**
 * How a show has to be drawn. Null: exactly as it is, so a ready copy can be sent on.
 * program: { isBreak, show, next, startsAt, seconds, seek }, show naming this one showing. write(text) stores the words and answers the file's path.
 * Answers { inputs, graph(input, firstExtraInput, output) }.
 */
function lookOf(extras, program, { H, write }) {
  if (!extras) return null;
  const logo = !program.isBreak && extras.logo?.file && extras.logo.show !== 'off' ? extras.logo : null;
  const words = !program.isBreak && extras.next ? banner(program) : null, retro = retroFilters(extras);
  if (!logo && !words && !retro.length) return null;
  const inputs = logo ? [...(logo.round ? [] : /\.mov$/.test(logo.file) ? ['-stream_loop', '-1'] : ['-loop', '1', '-framerate', '5']), '-i', logo.file] : [];
  const after = [...(words ? [`ass=${write(String(words))}`] : []), ...retro, 'format=yuv420p'].join(',');
  return { inputs, graph(input, extra, output) {
    if (!logo) return `${input}${after}${output}`;
    const margin = Math.round(H * 0.05), [x, y] = (CORNERS[logo.corner] || CORNERS['bottom right']).map(place => place.replace('M', margin));
    return `[${extra}:v]scale=${Math.round(H * 0.3)}:${Math.round(H * 0.12)}:force_original_aspect_ratio=decrease,format=rgba,colorchannelmixer=aa=0.8${logo.round ? goesRound(logo, program.seek) : ''}[mark];`
      + `${input}[mark]overlay=${x}:${y}:shortest=1${logoTimes(logo, program)}[marked];[marked]${after}${output}`;
  } };
}

/** Whether changing to this channel shows the snow of an old TV. */
const startsWithStatic = ({ lineup }) => Boolean(lineup?.extras?.retro?.on && lineup.extras.retro.static);

module.exports = { lookOf, logoVisits, retroFilters, CORNERS, startsWithStatic };
