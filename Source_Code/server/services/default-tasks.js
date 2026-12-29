'use strict';
/** The jobs a new Orion starts with. Every installer gets the same ones. */
const { randomUUID } = require('crypto');

const daily = (name, type, icon, scheduleTime, description) => ({ name, type, icon, scheduleTime, description, schedule: 'daily' });
const weekly = (...job) => ({ ...daily(...job), schedule: 'weekly' });

const DEFAULT_TASKS = [
  daily('Scan Libraries', 'scan', '📁', '02:00', 'Scan all library folders for new or removed media'),
  daily('Refresh Metadata', 'metadata', '🎭', '03:00', 'Re-fetch metadata for items missing posters/info'),
  daily('Collect Posters and Album Art', 'artwork', '🖼', '03:30', 'Find the real poster or album cover for everything that has none, or only a snapshot of the video'),
  daily('Build Collections', 'collections', '📁', '04:00', 'Rebuild auto genre, decade and franchise collections'),
  weekly('Database Backup', 'backup', '💾', '01:00', 'Backup the library database to a .bak file'),
  weekly('Database Optimize', 'optimize', '🔧', '01:30', 'Remove orphaned entries and compact the database'),
  daily('Clear Debug Log', 'clearlog', '🗑', '06:00', 'Automatically clear the debug log'),
  daily('Check for Updates', 'checkupdate', '🔄', '07:00', 'Check if a new version of Orion is available'),
  daily('Generate Missing Thumbnails', 'thumbnails', '🖼', '05:00', 'Auto-generate video screenshots for items with no poster art'),
  daily('Fetch Music Video Metadata', 'musicvideo-meta', '🎵', '04:00', 'Fetch album art and artist info for music videos via MusicBrainz/Last.fm'),
];

/** Fills in the jobs on a brand-new server only: one that is set up keeps whatever its owner chose. */
function addDefaultTasks(db) {
  const isNew = !(db.users || []).length && !(db.scheduledTasks || []).length;
  if (isNew) db.scheduledTasks = DEFAULT_TASKS.map(task => ({ id: randomUUID(), ...task, enabled: true, lastRun: null }));
  return isNew;
}

/** Jobs that came with a later version, for a server that is set up already: offered once, so one its owner removes stays away. */
const LATER_TASKS = ['artwork'];
function offerLaterTasks(db, { offered = [], keep }) {
  const news = LATER_TASKS.filter(type => !offered.includes(type));
  if (!news.length) return [];
  const added = DEFAULT_TASKS.filter(({ type }) => news.includes(type) && !(db.scheduledTasks || []).some(task => task.type === type));
  db.scheduledTasks = [...(db.scheduledTasks || []), ...added.map(task => ({ id: randomUUID(), ...task, enabled: true, lastRun: null }))];
  keep([...offered, ...news]);
  return added;
}

module.exports = { addDefaultTasks, offerLaterTasks, DEFAULT_TASKS };
