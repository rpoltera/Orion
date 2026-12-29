/** The words for a program of the guide, the same in the guide and in the player. */
export const seLabel = program => (program?.season != null && program.episode != null ? `S${program.season} · E${program.episode}` : '');

/** The name of the show: the episode has a line of its own. */
export const nameOnly = program => (seLabel(program) ? program.title.replace(/\s+S\d+E\d+$/i, '') : program?.title);

/** "S2 · E20  Tickle Crabs" */
export const episodeLine = program => {
  const name = program?.episodeTitle;
  return [seLabel(program), name && name !== nameOnly(program) && name].filter(Boolean).join('  ');
};

export const clock = time => (time ? new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
export const times = program => (program?.start && program.end ? `${clock(program.start)} – ${clock(program.end)}` : '');
