'use strict';
/**
 * How long each person watched what, kept on this server only, for their own summary of the year.
 *
 * Every minute it notes who is watching something. Nobody but the person sees it, not even an admin.
 */
const { KeptFile } = require('./kept-file');

const YEARS = 3, MOST_TITLES = 3000;
const SAVE_EVERY = 5 * 60 * 1000;
const two = number => String(number).padStart(2, '0');
const minutes = seconds => Math.round(seconds / 60);
const nothing = () => ({ since: 0, months: Array(12).fill(0), days: {}, titles: {} });

class ViewingDiary {
  /** itemOf(id) answers a movie or an episode. isPerson(id): whether somebody still has an account. */
  constructor({ file, itemOf, isPerson = () => true, now = () => new Date() }) {
    Object.assign(this, { kept: new KeptFile(file, { people: {} }), itemOf, isPerson, now, changed: false });
    this.people = this.kept.read().people;
  }

  /** watching: [{ userId, id }], each for so many seconds. The same title on two screens of one person counts once. */
  note(watching, seconds) {
    const now = this.now(), year = now.getFullYear(), day = `${two(now.getMonth() + 1)}-${two(now.getDate())}`;
    const once = new Map(watching.filter(({ userId, id }) => userId && id).map(entry => [`${entry.userId} ${entry.id}`, entry]));
    for (const { userId, id } of once.values()) {
      const item = this.itemOf(id);
      if (!item) continue;
      const years = (this.people[userId] ||= {}), diary = (years[year] ||= { ...nothing(), since: now.getTime() });
      const isShow = Boolean(item.seriesTitle), key = isShow ? `show ${item.seriesTitle}` : String(item.id);
      if (!diary.titles[key] && Object.keys(diary.titles).length >= MOST_TITLES) continue;
      const title = (diary.titles[key] ||= { name: item.seriesTitle || item.title || '', kind: isShow ? 'show' : 'movie', id: item.id, genres: (item.genres || []).slice(0, 3), seconds: 0, parts: [] });
      title.seconds += seconds;
      if (isShow && !title.parts.includes(item.id)) title.parts.push(item.id);
      diary.months[now.getMonth()] += seconds;
      diary.days[day] = (diary.days[day] || 0) + seconds;
      for (const old of Object.keys(years)) if (Number(old) <= year - YEARS) delete years[old];
      this.changed = true;
    }
  }

  /** Whoever's account is gone is forgotten here too. */
  save() {
    const gone = Object.keys(this.people).filter(id => !this.isPerson(id));
    for (const id of gone) delete this.people[id];
    if (this.changed || gone.length) this.kept.write({ people: this.people });
    this.changed = false;
  }

  /** The years there is something to tell about, the newest first. */
  years(userId) { return Object.keys(this.people[userId] || {}).map(Number).sort((a, b) => b - a); }

  /** One year of one person, or null. */
  year(userId, year) {
    const diary = this.people[userId]?.[year];
    if (!diary) return null;
    const titles = Object.values(diary.titles).filter(({ seconds }) => seconds >= 300).sort((a, b) => b.seconds - a.seconds), of = kind => titles.filter(title => title.kind === kind);
    const genres = new Map();
    for (const { genres: names, seconds } of titles) for (const name of names) genres.set(name, (genres.get(name) || 0) + seconds);
    const [day, longest] = Object.entries(diary.days).sort(([, a], [, b]) => b - a)[0] || ['', 0];
    const told = ({ name, id, seconds, parts }) => ({ name, id, minutes: minutes(seconds), episodes: parts.length });
    return {
      year, since: diary.since, minutes: minutes(diary.months.reduce((sum, seconds) => sum + seconds, 0)), months: diary.months.map(minutes), daysWatched: Object.keys(diary.days).length,
      movies: of('movie').length, shows: of('show').length, episodes: of('show').reduce((sum, { parts }) => sum + parts.length, 0),
      topMovies: of('movie').slice(0, 5).map(told), topShows: of('show').slice(0, 5).map(told), topGenres: [...genres].sort(([, a], [, b]) => b - a).slice(0, 5).map(([name, seconds]) => ({ name, minutes: minutes(seconds) })),
      longestDay: day && { day: `${year}-${day}`, minutes: minutes(longest) },
    };
  }

  /** watching() is asked every minute while Orion runs. */
  start(watching, every = 60 * 1000) {
    setInterval(() => { try { this.note(watching(), every / 1000); } catch (error) { console.warn('[Diary]', error.message); } }, every).unref();
    setInterval(() => this.save(), SAVE_EVERY).unref();
    process.once('exit', () => { try { this.save(); } catch { /* the last minutes are lost */ } });
  }
}

module.exports = { ViewingDiary };
