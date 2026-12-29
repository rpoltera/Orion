/** Days and times of a channel's week. Times are minutes after midnight. */
export const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const WORKDAYS = WEEK.slice(1, 6);
export const WEEKEND = ['saturday', 'sunday'];
export const DAY = 24 * 60;

export const dayName = day => day[0].toUpperCase() + day.slice(1);

export function clock(minutes) {
  if (minutes === DAY) return 'Midnight';
  if (minutes === 720) return 'Noon';
  const hour = Math.floor(minutes / 60), rest = String(minutes % 60).padStart(2, '0');
  return `${hour % 12 || 12}:${rest} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** The part of a week outside those days and hours; a slot that reaches into them is cut. */
export function without(slots, { days, from, to }) {
  return slots.flatMap(slot => {
    if (!days.includes(slot.day) || slot.to <= from || slot.from >= to) return [slot];
    return [{ ...slot, to: Math.min(slot.to, from) }, { ...slot, from: Math.max(slot.from, to) }].filter(part => part.to - part.from > 0);
  });
}

/** Puts a new plan over a week that is already there. */
export const layOver = (slots, plan, recipe) => [...without(slots, recipe), ...plan];
