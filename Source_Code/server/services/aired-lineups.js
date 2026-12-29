'use strict';
/**
 * What the American networks really showed, season by season: evenings, daytime and Saturday-morning cartoons.
 * Read from Wikipedia's schedule grids and remembered, so each season is fetched once.
 */
const fs = require('fs');
const path = require('path');

const API = 'https://en.wikipedia.org/w/api.php';
const PAGES = ['', ' (daytime)', ' (Saturday morning)'];
const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** The day a heading is about: one of the week, or 'weekdays' when it covers Monday to Friday. */
const dayOf = heading => (/weekday|monday\s*(–|-|to|through)\s*friday/i.test(heading) ? 'weekdays' : WEEK.find(day => new RegExp(`^\\W*${day}`, 'i').test(heading)));
/** Whether something listed for one day is on this day. */
const isOn = (listed, day) => listed === day || (listed === 'weekdays' && !['saturday', 'sunday'].includes(day));
const NOT_A_SHOW = /local|syndicated|programming|^news$|^sports?$|^various|paid|infomercial/i;
const WAIT = 20000;
const PAUSE = 2000;               // Wikipedia is asked for one page at a time, with a rest in between
const TRIES = 4;
const RETRY_AFTER = 24 * 60 * 60 * 1000;

const seasonName = year => `${year}–${year % 100 === 99 ? year + 1 : String(year + 1).slice(2)}`;

/** The text of a cell without its references, notes and markup. Links keep the words shown. */
const plain = text => text.replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>|<!--[\s\S]*?-->/g, '').replace(/\{\{[^{}]*\}\}/g, '')
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/<[^>]+>/g, ' ').replace(/'{2,}/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** Titles are the words in italics; one cell can hold several. */
function titlesIn(cell) {
  const clean = cell.replace(/\{\{highlight\|/gi, '').replace(/<small>[\s\S]*?<\/small>/gi, '').replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>|\{\{[^{}]*\}\}/g, '');
  const italics = [...clean.matchAll(/'{2,5}([\s\S]+?)'{2,5}/g)].map(match => plain(match[1]));
  return [...new Set(italics)].filter(title => title.length > 1 && !NOT_A_SHOW.test(title));
}

/** Splits "a|b" at the first bar that is not inside a link or template. */
function attributesAndText(cell) {
  let depth = 0;
  for (let index = 0; index < cell.length; index += 1) {
    const pair = cell.slice(index, index + 2);
    if (pair === '[[' || pair === '{{') { depth += 1; index += 1; }
    else if (pair === ']]' || pair === '}}') { depth -= 1; index += 1; }
    else if (cell[index] === '|' && depth === 0) return [cell.slice(0, index), cell.slice(index + 1)];
  }
  return ['', cell];
}

const span = (attributes, name) => Number(new RegExp(`${name}\\s*=\\s*"?(\\d+)`, 'i').exec(attributes)?.[1]) || 1;

/** A wiki table as a grid: grid[row][column], with cells that span several repeated in each. */
function gridOf(table) {
  const grid = [];
  let row = -1;
  const place = source => {
    const [attributes, text] = attributesAndText(source);
    grid[row] ??= [];
    let column = 0;
    while (grid[row][column] !== undefined) column += 1;
    const cell = { text, first: true };
    for (let down = 0; down < span(attributes, 'rowspan'); down += 1) {
      grid[row + down] ??= [];
      for (let across = 0; across < span(attributes, 'colspan'); across += 1) grid[row + down][column + across] = cell;
    }
  };
  let open = null;
  const close = () => { if (open !== null) place(open); open = null; };
  for (const line of table.split('\n').slice(1)) {
    const text = line.trim();
    if (text.startsWith('|}')) break;
    if (text.startsWith('|-')) { close(); row += 1; continue; }
    if (text.startsWith('|+')) continue;
    if (/^[|!]/.test(text)) {
      close();
      if (row < 0) row = 0;
      const cells = text.slice(1).split(text[0] === '!' ? /!!|\|\|/ : /\|\|/);
      cells.slice(0, -1).forEach(place);
      open = cells[cells.length - 1];
    } else if (open !== null) open += `\n${line}`;
  }
  close();
  return grid.filter(Boolean);
}

/** "7:30 am", "noon" in minutes after midnight. */
function minutesOf(text) {
  const label = plain(text).toLowerCase();
  if (/^(12:00 )?noon/.test(label)) return 720;
  const [, hour, minute = '0', half] = /^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m/.exec(label) || [];
  return hour ? (Number(hour) % 12) * 60 + Number(minute) + (half === 'p' ? 720 : 0) : null;
}

/** Everything a page lists: [{day, network, title, from, to}], times in minutes. */
function showsOn(wikitext) {
  const found = [];
  let day = null;
  for (const part of wikitext.split(/(?=^={2,}[^=\n]+={2,}\s*$)|(?=^\{\|)/m)) {
    const heading = /^={2,}([^=\n]+)={2,}/.exec(part);
    if (heading) day = dayOf(heading[1]) || day;
    if (!part.startsWith('{|') || !day) continue;
    const grid = gridOf(part);
    const times = (grid[0] || []).map(cell => (cell ? minutesOf(cell.text) : null));
    if (times.filter(time => time !== null).length < 4) continue;
    for (const row of grid.slice(1)) {
      const network = row[0] ? plain(row[0].text) : '';
      let column = 0;
      while (column < row.length) {
        const cell = row[column];
        let end = column + 1;
        while (end < row.length && row[end] === cell) end += 1;
        if (cell && Number.isFinite(times[column])) {
          const to = Number.isFinite(times[end]) ? times[end] : times[end - 1] + 30;
          for (const title of titlesIn(cell.text)) found.push({ day, network, title, from: times[column], to });
        }
        column = end;
      }
    }
  }
  const seen = new Set();
  return found.filter(show => { const key = JSON.stringify(show); return !seen.has(key) && seen.add(key); });
}

class AiredLineups {
  constructor({ store, get = fetch, now = Date.now, rest = ms => new Promise(done => setTimeout(done, ms)) }) {
    Object.assign(this, { store, get, now, rest });
    this.line = Promise.resolve();
    try { this.seasons = JSON.parse(fs.readFileSync(store, 'utf8')); } catch { this.seasons = {}; }
    this.asking = new Map();
  }

  isKnown(year) {
    const known = this.seasons[year];
    return Boolean(known && (known.shows.length || this.now() - known.at < RETRY_AFTER));
  }

  /** One season's grid, or [] when there is no page for it. */
  async season(year) {
    if (this.isKnown(year)) return this.seasons[year].shows;
    if (!this.asking.has(year)) this.asking.set(year, this.read(year).finally(() => this.asking.delete(year)));
    return this.asking.get(year);
  }

  async read(year) {
    const found = new Map();
    for (const page of PAGES) {
      const query = new URLSearchParams({ action: 'parse', page: `${seasonName(year)} United States network television schedule${page}`, prop: 'wikitext', format: 'json', formatversion: '2', redirects: '1' });
      for (const show of showsOn((await this.ask(`${API}?${query}`)).parse?.wikitext || '')) found.set(Object.values(show).join('|'), show);
    }
    return this.remember(year, [...found.values()]);
  }

  /** Requests wait in line. When Wikipedia is busy, it says how long to stay away. */
  ask(address) {
    const mine = this.line.then(async () => {
      for (let attempt = 1; ; attempt += 1) {
        const answer = await this.get(address, { headers: { 'User-Agent': 'OrionMediaServer/1.0' }, signal: AbortSignal.timeout(WAIT) });
        if (answer.ok) { await this.rest(PAUSE); return answer.json(); }
        if (answer.status !== 429 || attempt === TRIES) throw new Error(`The TV schedules answered ${answer.status}`);
        await this.rest(Math.max((Number(answer.headers?.get('retry-after')) || 0) * 1000, PAUSE * 2 ** attempt));
      }
    });
    this.line = mine.catch(() => {});
    return mine;
  }

  remember(year, shows) {
    this.seasons[year] = { at: this.now(), shows };
    fs.mkdirSync(path.dirname(this.store), { recursive: true });
    fs.writeFileSync(`${this.store}.new`, JSON.stringify(this.seasons));
    fs.renameSync(`${this.store}.new`, this.store);
    return shows;
  }

  /** What a network showed on one day of a season: [{ day, network, title, from, to }]. Without a network, everything. */
  async on({ year, day, network = '' }) {
    const wanted = network.toLowerCase();
    return (await this.season(year)).filter(show => isOn(show.day, day) && show.network.toLowerCase().startsWith(wanted));
  }

  /** How many of these seasons are here already; the others are fetched one after the other. */
  ready({ from, to }) {
    const years = Array.from({ length: to - from + 1 }, (_, index) => from + index);
    const missing = years.filter(year => !this.isKnown(year));
    missing.forEach(year => this.season(year).catch(error => console.warn(`[Lineups] ${year}: ${error.message}`)));
    return { of: years.length, read: years.length - missing.length };
  }
}

module.exports = { AiredLineups, showsOn, seasonName, WEEK };
