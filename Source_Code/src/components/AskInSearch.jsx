import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import useAskFor from '../hooks/useAskFor';
import sendJson from '../utils/sendJson';
import AskForTitles from './AskForTitles';
import Notice from './Notice';

const NOTHING = { text: '', failed: false };

/** Part of the search results: what goes by that name and isn’t in Orion, ready to be requested. children: what to show when there is nothing to request either. */
export default function AskInSearch({ words, children = null }) {
  const { setActiveSection, search } = useApp();
  const { titles, words: lookedFor, settle } = useAskFor(words);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(NOTHING);
  const missing = titles.filter(({ state }) => state !== 'ready');
  const askFor = async title => {
    setBusy(true); setNotice(NOTHING);
    try { await sendJson('/requests', 'POST', { type: title.type, tmdbId: title.tmdbId }); settle(title, 'asked'); setNotice({ text: `You requested ${title.title}.`, failed: false }); }
    catch (error) { setNotice({ text: error.message, failed: true }); } finally { setBusy(false); }
  };
  if (!missing.length) return lookedFor === words.trim() ? children : null;
  return (
    <section className="requests-in-search" aria-labelledby="requests-in-search">
      <Notice notice={notice} onClose={() => setNotice(NOTHING)} />
      <div>
        <h2 id="requests-in-search">Not in Orion yet</h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setActiveSection('requests'); search(''); }}>All requests</button>
      </div>
      <AskForTitles titles={missing} busy={busy} onAsk={askFor} />
    </section>
  );
}
