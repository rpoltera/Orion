import React, { useState } from 'react';
import { FIELD, HELP, Line, Pick } from './LineupParts';

const PATIENCE = 5 * 60000;             // the AI may think for minutes

/** hasAI: undefined for a server from before this page. Answers what stands in the way, if anything does. */
const hurdle = hasAI => ({ undefined: 'This works after Orion’s next restart.', false: 'Choose an AI in Settings first.' })[hasAI];

/**
 * The AI Scheduler, at the top of the Channel Builder: the owner says what the channel should be, and the AI makes the week.
 * onIdea(idea) gets its choices. onGuide() to follow a TV guide instead, which is on when isGuide.
 */
export default function LineupIdea({ call, hasAI, onIdea, isGuide, onGuide }) {
  const [words, setWords] = useState('');
  const [now, setNow] = useState({ busy: false, problem: '' });
  const ask = async event => {
    event.preventDefault();
    setNow({ busy: true, problem: '' });
    try { onIdea(await call('POST', '/api/lineups/idea', { words }, PATIENCE)); setNow({ busy: false, problem: '' }); } catch (error) { setNow({ busy: false, problem: error.message }); }
  };
  const inTheWay = hurdle(hasAI);
  return (
    <Line label="AI Scheduler" help="Say what you want. The AI makes the whole week from your own library, and you can still change everything.">
      <form onSubmit={ask} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, width: '100%' }}>
        <input aria-label="Tell the AI what you want" placeholder="NBC from the 90s, with cartoons on Saturday morning from 7 to noon" maxLength={500} disabled={Boolean(inTheWay)} value={words} onChange={event => setWords(event.target.value)} style={{ ...FIELD, flex: 1, minWidth: 240 }} />
        <button className="btn btn-primary btn-sm" disabled={Boolean(inTheWay) || now.busy || words.trim().length < 3}>{now.busy ? 'Thinking…' : 'Make it'}</button>
        <Pick on={isGuide} onClick={onGuide}>Follow a TV guide instead</Pick>
      </form>
      {inTheWay && <span role="status" style={HELP}>{inTheWay}</span>}
      {now.busy && <span role="status" style={HELP}>This can take a minute.</span>}
      {now.problem && <span role="alert" style={{ fontSize: 15, color: '#ef4444' }}>{now.problem}</span>}
    </Line>
  );
}
