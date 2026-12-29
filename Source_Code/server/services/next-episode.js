'use strict';
/** The episodes of a show in the order they are watched, and the one after any of them. */

const numberOf = item => Number(item.episodeNum || item.episode || 0);

function inOrder(episodes, seasonOf) {
  return [...episodes].sort((a, b) => seasonOf(a) - seasonOf(b) || numberOf(a) - numberOf(b));
}

function inChanceOrder(episodes) {
  const order = [...episodes];
  for (let last = order.length - 1; last > 0; last -= 1) {
    const other = Math.floor(Math.random() * (last + 1));
    [order[last], order[other]] = [order[other], order[last]];
  }
  return order;
}

/** Two copies of the same episode count as one. Extras (season 0) are not what follows a normal season, and lead nowhere. */
function episodeAfter(episodes, current, seasonOf) {
  const season = seasonOf(current), number = numberOf(current);
  if (!season || !number) return null;
  return inOrder(episodes, seasonOf).find(item =>
    seasonOf(item) > season || (seasonOf(item) === season && numberOf(item) > number)) || null;
}

module.exports = { inOrder, inChanceOrder, episodeAfter };
