import { useCallback, useEffect, useState } from 'react';
import sendJson from '../utils/sendJson';

const PAUSE = 500;          // ms without typing before Orion looks
const NOTHING = { titles: [], words: '', problem: '' };

/** Titles anywhere in the world by name, to ask for: { titles, words (what they were found for), problem, settle }. isOn: whether to look at all. */
export default function useAskFor(words, isOn = true) {
  const [found, setFound] = useState(NOTHING);
  useEffect(() => {
    const wanted = words.trim();
    if (!isOn || wanted.length < 2) { setFound(NOTHING); return undefined; }
    let gone = false;
    const timer = setTimeout(() => {
      sendJson(`/requests/find?q=${encodeURIComponent(wanted)}`, 'GET')
        .then(({ titles = [] }) => { if (!gone) setFound({ titles, words: wanted, problem: '' }); })
        .catch(error => { if (!gone) setFound({ titles: [], words: wanted, problem: error.message }); });
    }, PAUSE);
    return () => { gone = true; clearTimeout(timer); };
  }, [words, isOn]);
  /** Shows at once how a title stands now. */
  const settle = useCallback((title, state) => setFound(now => ({ ...now, titles: now.titles.map(other => (other === title ? { ...other, state } : other)) })), []);
  return { ...found, settle };
}
