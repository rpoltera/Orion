import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import sendJson from '../utils/sendJson';
import { cardsOf } from '../utils/titleCards';
import usePlayTitle from './usePlayTitle';
import useWatchlist, { showKey } from './useWatchlist';

const NOTHING = { state: 'idle', reply: '', cards: [] };
const BY_ITSELF = 1200;                  // ms after the last letter, for words no title has
const isSentence = words => words.trim().split(/\s+/).length >= 3;
let known = null;                        // whether there is an AI, asked once

/** The AI behind the search bar: { ready, state: 'idle' | 'thinking' | 'answered' | 'failed', reply, cards, ask }. found: how many titles have the words in their name. */
export default function useHelper(found) {
  const { library, searchQuery: words, asked, search, setActiveSection } = useApp();
  const [ready, setReady] = useState(known === true);
  const [answer, setAnswer] = useState(NOTHING);
  const play = usePlayTitle(), watchlist = useWatchlist(), latest = useRef('');
  useEffect(() => { if (known === null) sendJson('/helper', 'GET').then(state => { known = Boolean(state.ready); setReady(known); }).catch(() => {}); }, []);

  const act = useRef(null);
  act.current = (said, cards) => {
    const [first] = cards, name = first?.title;
    if (said.do === 'go') { setActiveSection(said.page); search(''); return ''; }
    if (!first) return said.reply;
    if (said.do === 'play') { play(first); return `Playing ${name}.`; }
    if (said.do === 'save' || said.do === 'unsave') {
      const key = first.type === 'tvShows' ? showKey(first.showName) : first.id, wanted = said.do === 'save';
      if (watchlist.has(key) !== wanted) void watchlist.toggle(key);
      return wanted ? `${name} is on your watchlist.` : `${name} is off your watchlist.`;
    }
    return said.reply;
  };
  const ask = useCallback(async question => {
    latest.current = question;
    setAnswer({ ...NOTHING, state: 'thinking' });
    try {
      const said = await sendJson('/helper', 'POST', { words: question });
      if (latest.current !== question) return;                       // something else was typed meanwhile
      const cards = cardsOf(library, said.titles), reply = act.current(said, cards);
      setAnswer({ state: 'answered', reply, cards });
    } catch (error) { if (latest.current === question) setAnswer({ ...NOTHING, state: 'failed', reply: error.message }); }
  }, [library]);

  useEffect(() => {
    latest.current = ''; setAnswer(NOTHING);
    if (!ready || found || !isSentence(words)) return undefined;
    const timer = setTimeout(() => ask(words), BY_ITSELF);
    return () => clearTimeout(timer);
  }, [words, ready]);
  useEffect(() => { if (ready && asked && asked.words === words && latest.current !== words) void ask(words); }, [asked, ready]);
  return { ready, ...answer, ask: () => ask(words) };
}
