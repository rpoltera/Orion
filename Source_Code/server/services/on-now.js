'use strict';
/**
 * What IPTV channels show: { title, episode, description, cover, picture, start, end }.
 *
 * A source is asked with programs(channel, from, to). They are asked in turn, and the first one that knows the channel answers.
 */
const between = (programs, from, to) => (programs || []).filter(({ start, end }) => start < to && end > from);

/** "A&E East (720p) [Not 24/7]" and "A&E HD" are the same channel. */
const plain = name => String(name || '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\b(4k|uhd|fhd|hd|sd|feed|east)\b/g, ' ').replace(/[^a-z0-9]/g, '');

/** A guide with its channels by id or name. guide() answers { made, channels: [{ id, tvgId, name }], programs: Map of id → [{ start, stop, title, episode, desc, icon }] }. */
function byChannel(guide) {
  let made = null, ids = new Map();
  return {
    programs({ name, tvgId }, from, to) {
      const now = guide();
      if (!now) return [];
      if (made !== now) {
        ids = new Map(now.channels.map(channel => [`name ${plain(channel.name)}`, channel.id]));
        for (const channel of now.channels) ids.set(`id ${String(channel.tvgId).toLowerCase()}`, channel.id);
        made = now;
      }
      const id = (tvgId && ids.get(`id ${String(tvgId).toLowerCase()}`)) || (plain(name) && ids.get(`name ${plain(name)}`));
      const found = (id !== undefined && now.programs.get(id)) || [];
      return found.filter(({ start, stop }) => start < to && stop > from)
        .map(({ start, stop, title, episode, desc, icon }) => ({ title, episode: episode || '', description: desc || '', cover: icon || '', picture: '', start, end: stop }));
    },
  };
}

/** The guide that was loaded into Orion's own live TV. guide() gives { channels, programs, importedAt }. */
function loadedGuide(guide) {
  let importedAt = null, made = null;
  return byChannel(() => {
    const now = guide();
    if (!now?.programs?.length) return null;
    if (importedAt !== now.importedAt) {
      const programs = new Map();
      for (const program of now.programs) (programs.get(program.channel) || programs.set(program.channel, []).get(program.channel)).push(program);
      made = { channels: now.channels.map(({ id, name }) => ({ id, tvgId: id, name })), programs };
      importedAt = now.importedAt;
    }
    return made;
  });
}

/** What the sources know together: programs(channel, from, to) and onNow(channel), which answers null when nobody knows. */
class ChannelGuide {
  constructor(sources, { now = Date.now } = {}) { Object.assign(this, { sources, now }); }

  async programs(channel, from, to) {
    for (const source of this.sources) { const found = await source.programs(channel, from, to); if (found.length) return found; }
    return [];
  }

  async onNow(channel) { const time = this.now(); return (await this.programs(channel, time, time + 1))[0] || null; }

  /** Some of the channels that surely have a show on, in chance order. */
  async someOnAir(channels, number) {
    const known = (await Promise.all(channels.map(async channel => ({ id: channel.id, program: await this.onNow(channel) })))).filter(({ program }) => program?.cover && program.description);
    return known.map(entry => [Math.random(), entry]).sort(([a], [b]) => a - b).slice(0, number).map(([, { id }]) => id);
  }
}

module.exports = { ChannelGuide, loadedGuide, byChannel, plain };
