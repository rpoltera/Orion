const SAME_AGE = 0.15;                                      // what the same age rating is worth, beside the kinds in common

/** How much two titles have in common, 0 when nothing: their kinds first, then the age they are for, then how good they are. */
function likeness(title, other) {
  const kinds = new Set(title.genres || []), others = other.genres || [];
  const shared = others.filter(kind => kinds.has(kind)).length;
  if (!shared) return 0;
  const forTheSameAge = title.contentRating && title.contentRating === other.contentRating;
  return shared / (kinds.size + others.length - shared) + (forTheSameAge ? SAME_AGE : 0) + (parseFloat(other.rating) || 0) / 100;
}

/** The titles of a library that are most like this one. */
export function similarTo(title, library, most = 12) {
  return library.filter(other => other.id !== title.id && other.thumbnail)
    .map(other => ({ other, score: likeness(title, other) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map(({ other }) => other);
}
