'use strict';

const TZ = 'America/Los_Angeles';
const OWNER = 'seasonal-holidays';
const DAY = 86400000;

function fourthThursday(year) {
  const first = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  return 22 + (4 - first + 7) % 7;
}

function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

const HOLIDAYS = [
  {
    id: 'new-year', name: 'New Year’s', window: 'December 31 through January 7',
    dates: y => [Date.UTC(y, 11, 31), Date.UTC(y + 1, 0, 7)],
    words: /\bnew year(?:['’]s)?\b/i,
  },
  {
    id: 'valentine', name: 'Valentine’s Day', window: 'February 1–14',
    dates: y => [Date.UTC(y, 1, 1), Date.UTC(y, 1, 14)],
    words: /\bvalentine(?:['’]s)? day\b|\bvalentine['’]s (?:dance|date|party)\b/i,
  },
  {
    id: 'easter', name: 'Easter', window: 'The week before Easter through Easter Sunday',
    dates: y => [easter(y) - 7 * DAY, easter(y)],
    words: /\beaster\b(?![ -]eggs?\b)/i,
    movieTitles: ['hop'],
  },
  {
    id: 'independence-day', name: 'Fourth of July', window: 'July 1–4',
    dates: y => [Date.UTC(y, 6, 1), Date.UTC(y, 6, 4)],
    words: /\b(?:fourth|4th) of july\b|\bjuly (?:4th|fourth)\b|\bindependence day\b/i,
  },
  {
    id: 'halloween', name: 'Halloween', window: 'October 1–31',
    dates: y => [Date.UTC(y, 9, 1), Date.UTC(y, 9, 31)],
    words: /\bhalloween\b|\btrick[- ]or[- ]treat(?:ing)?\b/i,
    movieTitles: ['hocus pocus', 'hocus pocus 2'],
  },
  {
    id: 'thanksgiving', name: 'Thanksgiving', window: 'The week before U.S. Thanksgiving through Thanksgiving Day',
    dates: y => [Date.UTC(y, 10, fourthThursday(y) - 7), Date.UTC(y, 10, fourthThursday(y))],
    words: /\bthanksgiving\b/i,
    movieTitles: ['planes, trains and automobiles'],
  },
  {
    id: 'christmas', name: 'Christmas', window: 'The day after U.S. Thanksgiving through December 31',
    dates: y => [Date.UTC(y, 10, fourthThursday(y) + 1), Date.UTC(y, 11, 31)],
    words: /\b(?:christmas|xmas|noël|nativity|santa claus)\b/i,
    movieTitles: ['home alone', 'home alone 2: lost in new york', 'elf', 'the polar express', 'the santa clause',
      'the santa clause 2', 'the santa clause 3: the escape clause', 'how the grinch stole christmas',
      'the grinch', 'the holiday', 'miracle on 34th street', 'a charlie brown christmas'],
  },
];

const formatter = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric' });

function localDay(date) {
  const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, Number(value)]));
  return { year: parts.year, stamp: Date.UTC(parts.year, parts.month - 1, parts.day) };
}

function forSeason(holiday, date) {
  const { year, stamp } = date;
  return [year - 1, year].some(y => {
    const [start, end] = holiday.dates(y);
    return stamp >= start && stamp <= end;
  });
}

function wordsOf(value) {
  if (Array.isArray(value)) return value.map(wordsOf).join(' ');
  if (value && typeof value === 'object') return wordsOf(value.name ?? value.keywords ?? value.results);
  return typeof value === 'string' ? value.replace(/_/g, ' ') : '';
}

function holidayMatches(item, type) {
  if (!item?.id) return [];
  const title = wordsOf(item.episodeTitle || item.title).trim();
  if (type === 'movies') {
    const canonicalTitle = title.toLowerCase().replace(/\s*\(\d{4}\)$/, '');
    const curated = HOLIDAYS.filter(holiday => holiday.movieTitles?.includes(canonicalTitle));
    if (curated.length) return curated;
  }
  const titleMatches = HOLIDAYS.filter(holiday => holiday.words.test(title));
  if (titleMatches.length) return titleMatches;

  const keywords = [item.tags, item.keywords, item.genres].map(wordsOf);
  const tagged = HOLIDAYS.filter(holiday => keywords.some(value => holiday.words.test(value)));
  if (tagged.length) return tagged;

  const synopsis = [item.overview, item.plot, item.description].map(wordsOf);
  return HOLIDAYS.filter(holiday => synopsis.some(value => holiday.words.test(value)));
}

function preferences(config) {
  const options = config?.autocollections || {};
  return { enabled: (options.autoCollections?.byHoliday ?? options.byHoliday ?? true) === true, selected: options.holidays || {} };
}

function holidaySettings(config, now = new Date()) {
  const { enabled, selected } = preferences(config);
  const date = localDay(now);
  return {
    enabled, timeZone: TZ,
    holidays: HOLIDAYS.map(holiday => ({
      id: holiday.id, name: holiday.name, window: holiday.window,
      enabled: selected[holiday.id] !== false,
      active: enabled && selected[holiday.id] !== false && forSeason(holiday, date),
    })),
  };
}

function syncHolidayCollections({ db, saveDB }, config, now = new Date()) {
  const { enabled, selected } = preferences(config);
  const old = db.collections || [];
  const previous = new Map(old.filter(c => c.generatedBy === OWNER).map(c => [c.id, c]));
  const next = [];
  const timestamp = now.toISOString();
  const selectedHolidays = enabled ? HOLIDAYS.filter(holiday => selected[holiday.id] !== false) : [];
  let changed = false;
  for (const [mediaType, label] of [['movies', 'Movies'], ['tvShows', 'TV Episodes']]) {
    const matches = new Map(selectedHolidays.map(holiday => [holiday, []]));
    if (!matches.size) continue;
    for (const item of db[mediaType] || []) {
      for (const holiday of holidayMatches(item, mediaType)) matches.get(holiday)?.push(item);
    }
    for (const [holiday, items] of matches) {
      if (!items.length) continue;
      const id = `holiday-${holiday.id}-${mediaType}`;
      const existing = previous.get(id);
      const mediaIds = [...new Set(items.map(item => item.id))];
      const artwork = items.find(item => item.thumbnail || item.poster || item.backdrop);
      const thumbnail = artwork?.thumbnail || artwork?.poster || artwork?.backdrop || null;
      if (existing && existing.thumbnail === thumbnail &&
          JSON.stringify(existing.mediaIds) === JSON.stringify(mediaIds)) {
        next.push(existing);
        continue;
      }
      changed = true;
      next.push({
        id, name: `${holiday.name} ${label}`, type: 'holiday', mediaType, mediaIds,
        thumbnail, poster: thumbnail, sortBy: 'title', generatedBy: OWNER,
        createdAt: existing?.createdAt || timestamp, updatedAt: timestamp,
      });
    }
  }
  if (!changed && previous.size === next.length) return false;
  db.collections = [...old.filter(c => c.generatedBy !== OWNER), ...next];
  try {
    saveDB(true, 'collections');
  } catch (error) {
    db.collections = old;
    throw error;
  }
  return true;
}

function installHolidayCollections(api, { db, saveDB, getConfig, updateConfig, io }) {
  let lastCheck = null;
  let lastRun = 0;
  const refresh = (forced = false) => {
    try {
      const now = new Date();
      const config = getConfig();
      const settings = preferences(config);
      const signature = JSON.stringify([settings, db.movies?.length, db.tvShows?.length]);
      if (!forced && signature === lastCheck && now.getTime() - lastRun < 15 * 60 * 1000) return;
      if (syncHolidayCollections({ db, saveDB }, config, now)) io?.emit('collections:rebuilt', { type: 'holiday' });
      lastCheck = signature;
      lastRun = now.getTime();
    } catch (error) {
      console.error('[Holidays]', error.message);
    }
  };

  api.get('/autocollections/holidays', (_, res) => res.json(holidaySettings(getConfig())));
  api.get('/autocollections/holidays/featured', (_, res) => {
    refresh();
    const ids = new Set(holidaySettings(getConfig()).holidays
      .filter(holiday => holiday.active)
      .flatMap(holiday => ['movies', 'tvShows'].map(type => `holiday-${holiday.id}-${type}`)));
    const collections = (db.collections || [])
      .filter(collection => collection.generatedBy === OWNER && ids.has(collection.id))
      .map(({ id, name, thumbnail, mediaIds }) => ({ id, name, thumbnail, count: mediaIds.length }));
    res.set('Cache-Control', 'no-store').json({ collections });
  });
  api.put('/autocollections/holidays', (req, res) => {
    const { id, enabled } = req.body || {};
    if (typeof enabled !== 'boolean' || (id !== 'all' && !HOLIDAYS.some(holiday => holiday.id === id))) {
      return res.status(400).json({ error: 'Invalid holiday setting' });
    }
    const config = getConfig().autocollections || {};
    const next = id === 'all'
      ? { ...config, autoCollections: { ...config.autoCollections, byHoliday: enabled } }
      : { ...config, holidays: { ...config.holidays, [id]: enabled } };
    updateConfig({ autocollections: next });
    refresh(true);
    res.json(holidaySettings(getConfig()));
  });

  refresh(true);
  setInterval(refresh, 60000).unref();
}

module.exports = { holidaySettings, syncHolidayCollections, installHolidayCollections };
