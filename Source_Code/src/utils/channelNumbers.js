/** Which channel numbers are free. channels: [{ id, num, name }]; own: the id of the channel being changed, whose number counts as free. */
const GAPS = 100;                        // so that one channel with number 9000 doesn't fill the list with thousands
const AFTER_THE_LAST = 20;

export const holderOf = (channels, number, own) => channels.find(({ id, num }) => Number(num) === Number(number) && id !== own);

/** The gaps, then the first ones after the last channel. */
export function freeNumbers(channels) {
  const taken = new Set(channels.map(({ num }) => Number(num))), last = Math.max(0, ...taken), gaps = [];
  for (let number = 1; number < last && gaps.length < GAPS; number += 1) if (!taken.has(number)) gaps.push(number);
  return [...gaps, ...Array.from({ length: AFTER_THE_LAST }, (_, index) => last + 1 + index)];
}
