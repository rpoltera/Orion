'use strict';
/** A wide picture for every collection: of its best title that no collection of its kind before it shows already. */
const { isSnapshot } = require('./real-posters');

const showOf = item => item.seriesTitle || item.showName || '';

class CollectionPictures {
  constructor({ db }) { this.db = db; this.made = null; }

  /** Titles with a wide picture, by id. Looked up again when the library changed or after a while. */
  titles() {
    const { db } = this, size = [db.movies, db.tvShows].map(list => list?.length || 0).join();
    if (this.made?.size === size && Date.now() - this.made.at < 10 * 60e3) return this.made.titles;
    const titles = new Map();
    for (const list of [db.movies || [], db.tvShows || []]) {
      for (const item of list) if (item.backdrop && !isSnapshot(item.backdrop)) titles.set(item.id, { item, name: showOf(item) || item.id, rating: parseFloat(item.rating) || 0 });
    }
    this.made = { size, at: Date.now(), titles };
    return titles;
  }

  /** The collections, each with `backdrop`. may(item) says whether the person asking may see a title. */
  addTo(collections, may = () => true) {
    const titles = this.titles(), usedBy = new Map();
    return collections.map(collection => {
      const kind = collection.type;
      if (!usedBy.has(kind)) usedBy.set(kind, new Set());
      const used = usedBy.get(kind);
      let best = null, spare = null;
      for (const id of collection.mediaIds || []) {
        const title = titles.get(id);
        if (!title || !may(title.item)) continue;
        spare ||= title;
        if (!used.has(title.name) && !(best?.rating >= title.rating)) best = title;
      }
      const chosen = best || spare;
      if (chosen) used.add(chosen.name);
      return { ...collection, backdrop: chosen?.item.backdrop || null };
    });
  }
}

module.exports = { CollectionPictures };
