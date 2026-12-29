import { useEffect, useState } from 'react';

const kept = new Map();                    // address → promise, for this visit

/** The answer of an address, or null while there is none. */
function useWords(address) {
  const [answer, setAnswer] = useState({});
  useEffect(() => {
    if (!address) return undefined;
    let current = true;
    if (!kept.has(address)) kept.set(address, fetch(address).then(r => (r.ok ? r.json() : null)).catch(() => null));
    kept.get(address).then(words => {
      if (!words) kept.delete(address);
      if (current) setAnswer({ address, words });
    });
    return () => { current = false; };
  }, [address]);
  return answer.address === address ? answer.words || null : null;
}

/** { title, cover, subtitle, facts, people, story, picture } of a title of the library. */
export const useTitleWords = (API, { show, id } = {}) =>
  useWords(show ? `${API}/title-words/show/${encodeURIComponent(show)}` : id ? `${API}/title-words/${encodeURIComponent(id)}` : null);

/** { [episode's id]: { name, story, picture, length } } */
export const useSeasonWords = (API, show, season) => useWords(`${API}/title-words/season/${encodeURIComponent(show)}/${season}`);

/** For BannerWords: what the server knows, else what the page knew already. */
export const bannerWords = (words, { facts, description }) => ({
  subtitle: words?.subtitle, facts: words?.facts?.length ? words.facts : facts, people: words?.people, description: words?.story || description,
});
