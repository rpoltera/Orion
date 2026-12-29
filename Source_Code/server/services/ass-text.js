'use strict';
/** Builds the text and boxes ffmpeg draws over a picture (an ASS file), measured on a screen of 854 by 480. */
const WIDTH = 854, HEIGHT = 480;

const at = seconds => { const c = Math.round(seconds * 100); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
/** Titles come from anywhere: nothing in them may work as a command. */
const plain = text => String(text ?? '').replace(/[{}\\]/g, ' ').replace(/\s+/g, ' ').trim();
/** 0xRRGGBB as ASS writes it. */
const colour = rgb => `&H${[rgb & 255, (rgb >> 8) & 255, rgb >> 16].map(part => part.toString(16).padStart(2, '0')).join('').toUpperCase()}&`;

class AssText {
  constructor() { this.events = []; }

  /** how: size, colour, bold, align (7 is top left, 5 the middle), from and to in seconds, tags: anything else. */
  add(text, { x, y, size = 24, color = 0xffffff, bold = false, align = 5, from = 0, to = 36000, layer = 1, place = `\\pos(${x},${y})`, tags = '' }) {
    this.events.push(`Dialogue: ${layer},${at(from)},${at(to)},Plain,,0,0,0,,{\\an${align}${place}\\fs${size}\\c${colour(color)}\\b${bold ? 1 : 0}${tags}}${plain(text)}`);
    return this;
  }

  box({ x, y, width, height, color = 0, from = 0, to = 36000, layer = 0, place = `\\pos(${x},${y})`, tags = '' }) {
    this.events.push(`Dialogue: ${layer},${at(from)},${at(to)},Plain,,0,0,0,,{\\an7${place}\\c${colour(color)}${tags}\\p1}m 0 0 l ${width} 0 ${width} ${height} 0 ${height}{\\p0}`);
    return this;
  }

  toString() {
    return ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${WIDTH}`, `PlayResY: ${HEIGHT}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '', '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      'Style: Plain,DejaVu Sans,24,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1', '', '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...this.events, ''].join('\n');
  }
}

/** As much of a text as fits in so many pixels. */
const fitting = (text, width, size) => {
  const clean = plain(text), most = Math.max(1, Math.floor(width / (size * 0.62)));
  return clean.length <= most ? clean : `${clean.slice(0, most - 1).trimEnd()}…`;
};
const clock = moment => new Date(moment).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

module.exports = { AssText, WIDTH, HEIGHT, clock, fitting, plain };
