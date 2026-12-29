'use strict';
/**
 * What a TV or browser shows when the watch time is over: the words of whoever made the rule, or ready-made ones, on one of
 * Orion's own pictures (public/watch-screens).
 */
const LOOKS = ['night', 'sunset', 'ocean', 'space'];
const TITLE_LENGTH = 60, TEXT_LENGTH = 240;

const READY = {
  hours: { title: 'Watch time is over', text: 'Orion is taking a break now.', look: 'night' },
  limit: { title: 'That\u2019s all for today', text: 'Today\u2019s watch time is used up.', look: 'sunset' },
  stopped: { title: 'Orion is paused', text: 'An admin stopped this.', look: 'night' },
};

const line = (value, longest) => String(value ?? '').replace(/[^\S\n]+/g, ' ').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, longest);

/** The words and the picture chosen for a rule, or null for the ready-made ones. */
function chosenScreen(asked) {
  if (!asked || typeof asked !== 'object') return null;
  const title = line(asked.title, TITLE_LENGTH).replace(/\n/g, ' '), text = line(asked.text, TEXT_LENGTH);
  if (!title && !text) return null;
  return { title, text, look: LOOKS.includes(asked.look) ? asked.look : LOOKS[0], again: asked.again !== false };
}

/** What to show. again: when it plays again, in words. */
function screenFor({ rule, stopped }, again) {
  const own = !stopped && rule?.screen;
  const { title, text, look } = own || READY[stopped ? 'stopped' : rule?.limit ? 'limit' : 'hours'];
  return { title, text, picture: `/watch-screens/${look}.jpg`, again: own && !own.again ? '' : again };
}

/** The same in one line, for players that only show a line. */
const inOneLine = ({ title, text, again }) => [title, text.replace(/\n+/g, ' '), again].filter(Boolean).map(part => (/[.!?\u2026]$/.test(part) ? part : `${part}.`)).join(' ');

module.exports = { LOOKS, chosenScreen, screenFor, inOneLine };
