import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import Notice from '../components/Notice';
import SignInList, { settleSignIn } from '../components/SignInList';
import TwoStepSettings from '../components/TwoStepSettings';
import WeeklyEmailChoice from '../components/WeeklyEmailChoice';
import useOrionList from '../hooks/useOrionList';
import '../components/WatchTimes.css';
import './RequestsPage.css';

/** Two-step sign-in and where somebody is signed in. An admin sees everybody. */
export default function SafetyPage() {
  const { isAdmin } = useApp();
  const { state: known, change, busy, notice, closeNotice } = useOrionList('/sign-in-safety');
  const [newer, setNewer] = useState(null);          // what turning two-step on or off answered
  const state = known && { ...known, ...(newer && { on: newer.on, spareLeft: newer.spareLeft, people: newer.people }) };
  const turnOff = ({ id, name }) => {
    if (window.confirm(`Turn two-step sign-in off for ${name}? Their password alone is enough then.`)) change(`/sign-in-safety/two-step/off/${id}`, 'POST', {}, `Two-step sign-in is off for ${name}.`).then(answer => answer && setNewer(answer));
  };

  return (
    <div className="page safety">
      <Notice notice={notice} onClose={closeNotice} />
      <div className="page-header">
        <div className="page-title">Sign-in safety</div>
        <div className="page-subtitle">A second step for your password, and who signed in where</div>
      </div>
      {state && <>
        <section><h2>Your two-step sign-in</h2><TwoStepSettings state={state} onChange={setNewer} /></section>
        <WeeklyEmailChoice />
        {isAdmin && state.people?.length > 0 && (
          <section>
            <h2>Who has it on</h2>
            {state.people.map(person => (
              <div className="watch-card request-row" key={person.id}>
                <div className="watch-words"><b>{person.name}</b><span>Lost their phone and their spare codes? Turn it off for them.</span></div>
                <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => turnOff(person)}>Turn it off</button>
              </div>
            ))}
          </section>
        )}
        <section>
          <h2>{isAdmin ? 'Sign-ins' : 'Your sign-ins'}</h2>
          {!state.signIns.length && <p className="watch-hint">None yet. Orion lists every sign-in from now on.</p>}
          <SignInList signIns={state.signIns} isAdmin={isAdmin} busy={busy} onSettle={settleSignIn(change)} />
        </section>
      </>}
    </div>
  );
}
