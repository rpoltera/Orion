'use strict';
/**
 * Groups of shows a channel can be made from, like "90s cartoons": put together by hand, by the AI, or by a rule, which
 * keeps itself up to date when the library grows.
 */
const { randomUUID } = require('crypto');
const { KeptFile } = require('./kept-file');

const MOST_LISTS = 100, MOST_SHOWS = 500;
const words = value => (Array.isArray(value) ? value : []).map(String).slice(0, 20);
const shares = (some, others) => others.some(name => some.some(own => own.toLowerCase() === name.toLowerCase()));

/** A rule as it is kept, or null when it would let everything in. */
function checkedRule({ genres, networks, years } = {}) {
  const rule = { genres: words(genres), networks: words(networks), years: null }, [from, to] = [Number(years?.from), Number(years?.to)];
  if (from >= 1900 && to >= from) rule.years = { from, to };
  return rule.genres.length || rule.networks.length || rule.years ? rule : null;
}

const fits = ({ genres, networks, years }) => show => (!genres.length || shares(show.genres, genres)) && (!networks.length || shares(show.networks, networks))
  && (!years || (show.year && show.year <= years.to && show.ended >= years.from));

class ShowLists {
  /** library() answers the LineupLibrary. */
  constructor({ file, library, mistake = message => new Error(message) }) { Object.assign(this, { kept: new KeptFile(file, { lists: [] }), library, mistake }); }

  need(right, message) { if (!right) throw this.mistake(message); }

  showsOf({ rule, shows }) {
    const library = this.library();
    return rule ? [...library.shows.values()].filter(fits(rule)) : shows.map(title => library.show(title)).filter(Boolean);
  }

  all() { return this.kept.read().lists.map(list => ({ id: list.id, name: list.name, rule: list.rule, shows: this.showsOf(list).map(({ title }) => title).sort((a, b) => a.localeCompare(b)) })); }

  /** The keys of the shows in a group, or null when there is no such group. */
  keysOf(id) { const list = this.kept.read().lists.find(other => other.id === id); return list ? new Set(this.showsOf(list).map(({ key }) => key)) : null; }

  has(id) { return this.kept.read().lists.some(list => list.id === id); }

  save({ id, name, rule, shows }) {
    const { lists } = this.kept.read(), title = String(name || '').trim().slice(0, 60), known = lists.find(list => list.id === id);
    this.need(title, 'Give the group a name.');
    this.need(!lists.some(list => list !== known && list.name.toLowerCase() === title.toLowerCase()), `There is a group called ${title} already.`);
    this.need(known || lists.length < MOST_LISTS, `${MOST_LISTS} groups is the most.`);
    const list = { id: known?.id || randomUUID(), name: title, rule: rule ? checkedRule(rule) : null, shows: [] };
    this.need(!rule || list.rule, 'Choose at least one genre, network or time for the rule.');
    if (!list.rule) list.shows = [...new Set((Array.isArray(shows) ? shows : []).map(show => this.library().show(show)?.title).filter(Boolean))].slice(0, MOST_SHOWS);
    this.need(this.showsOf(list).length, list.rule ? 'No show in your library fits that.' : 'Add at least one show from your library.');
    this.kept.write({ lists: known ? lists.map(other => (other === known ? list : other)) : [...lists, list] });
    return list.id;
  }

  remove(id) { const { lists } = this.kept.read(); this.kept.write({ lists: lists.filter(list => list.id !== id) }); }
}

module.exports = { ShowLists };
