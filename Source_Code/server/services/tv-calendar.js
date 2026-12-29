'use strict';
/** The TV year: which holiday it is on a day, the holiday an episode or special is about, and when the summer reruns are. */
const nthWeekday = (year, month, weekday, nth) => 1 + (weekday - new Date(year, month, 1).getDay() + 7) % 7 + (nth - 1) * 7;
const dayOf = (year, month, date) => new Date(year, month, date).getTime();
const thanksgiving = year => nthWeekday(year, 10, 4, 4);

/** from and to are the first and last day its shows are on. */
const HOLIDAYS = [
  { id: 'valentine', days: y => [dayOf(y, 1, 7), dayOf(y, 1, 14)], words: /\bvalentine/i },
  { id: 'independence', days: y => [dayOf(y, 6, 1), dayOf(y, 6, 4)], words: /\b(fourth|4th) of july\b|\bindependence day\b/i },
  { id: 'halloween', days: y => [dayOf(y, 9, 17), dayOf(y, 9, 31)], words: /\bhalloween\b|\btrick[- ]or[- ]treat|\bgreat pumpkin\b/i },
  { id: 'thanksgiving', days: y => [dayOf(y, 10, thanksgiving(y) - 7), dayOf(y, 10, thanksgiving(y))], words: /\bthanksgiving\b/i },
  { id: 'christmas', days: y => [dayOf(y, 11, 1), dayOf(y, 11, 25)], words: /\b(christmas|xmas|santa claus|noël|nativity|grinch|rudolph the red|frosty the snowman)\b/i },
  { id: 'new-year', days: y => [dayOf(y, 11, 29), dayOf(y, 11, 31)], words: /\bnew year['’]?s?( eve)?\b/i },
];

/** The holiday whose shows are on at this moment, or null. */
function holidayAt(moment) {
  const year = new Date(moment).getFullYear();
  return HOLIDAYS.find(({ days }) => {
    const [first, last] = days(year).map(day => new Date(day));
    return moment >= first && moment < dayOf(year, last.getMonth(), last.getDate() + 1);
  })?.id || null;
}

/** The holiday something is about. A title says it plainly; a description counts for episodes only. */
const holidayOf = (...texts) => HOLIDAYS.find(({ words }) => texts.some(text => words.test(String(text || ''))))?.id || null;

const isSummer = moment => { const month = new Date(moment).getMonth(); return month >= 5 && month <= 7; };
/** The TV season a day belongs to: it starts in the middle of September. */
const seasonOf = moment => { const date = new Date(moment); return date.getFullYear() - (date.getMonth() < 8 || (date.getMonth() === 8 && date.getDate() < 15) ? 1 : 0); };

module.exports = { HOLIDAYS, holidayAt, holidayOf, isSummer, seasonOf };
