import React, { useEffect, useState } from 'react';
import sendJson from '../utils/sendJson';

/** Somebody's own yes or no to the weekly email. Nothing at all when it is off or they have no email address. */
export default function WeeklyEmailChoice() {
  const [letter, setLetter] = useState(null);
  const [problem, setProblem] = useState('');
  const settle = work => work.then(answer => { setLetter(answer.letter); setProblem(''); }).catch(error => setProblem(error.message));
  useEffect(() => { settle(sendJson('/your-year', 'GET')); }, []);
  if (!letter?.isOn || !letter.hasEmail) return null;
  return (
    <section>
      <h2>Weekly email</h2>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 14, cursor: 'pointer' }}>
        <input type="checkbox" checked={letter.gets} onChange={event => settle(sendJson('/your-year/letter', 'POST', { wants: event.target.checked }))} />
        Send me an email every week with what is new
      </label>
      {problem && <p className="watch-hint">{problem}</p>}
    </section>
  );
}
