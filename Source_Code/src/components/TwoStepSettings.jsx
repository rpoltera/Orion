import React, { useState } from 'react';
import QrCode from './QrCode';
import sendJson from '../utils/sendJson';

const START = { stage: 'idle', password: '', code: '', problem: '' };
const inFours = secret => secret.match(/.{1,4}/g).join(' ');

/** Turning two-step sign-in on (password, scan, first code, spare codes) and off. onChange(state) gets what Orion answers. */
export default function TwoStepSettings({ state, onChange }) {
  const [step, setStep] = useState(START);
  const typed = event => { const { name, value } = event.target; setStep(now => ({ ...now, [name]: value, problem: '' })); };
  const send = (path, body, then) => async event => {
    event.preventDefault();
    try { then(await sendJson(`/sign-in-safety/two-step${path}`, 'POST', body)); } catch (error) { setStep(now => ({ ...now, problem: error.message })); }
  };
  const problem = step.problem && <p role="alert" className="watch-closed">{step.problem}</p>;

  if (step.stage === 'spare') return (
    <div className="safety-steps"><div>
      <b>Two-step sign-in is on. Write down these spare codes.</b>
      <p>Each one lets you in once if you lose your phone. They are not shown again.</p>
      <ul>{step.spare.map(code => <li key={code}>{code}</li>)}</ul>
      <button className="btn btn-primary btn-sm" onClick={() => setStep(START)}>I wrote them down</button>
    </div></div>
  );

  if (step.stage === 'scan') return (
    <div className="safety-steps">
      <div>
        <p><b>1.</b> Scan this with an authenticator app, such as Google Authenticator or Microsoft Authenticator.</p>
        <QrCode text={step.link} label="Code to scan with an authenticator app" />
        <p>On this phone already? <a href={step.link}>Open it in the app</a>, or type this key: <code>{inFours(step.secret)}</code></p>
      </div>
      <form onSubmit={send('/confirm', { code: step.code }, ({ spare, ...now }) => { setStep({ ...START, stage: 'spare', spare }); onChange(now); })}>
        <p><b>2.</b> Type the 6-digit code the app shows.</p>
        <p className="safety-form">
          <input className="search-input" name="code" inputMode="numeric" autoComplete="one-time-code" aria-label="6-digit code" value={step.code} onChange={typed} />
          <button className="btn btn-primary btn-sm" disabled={!step.code}>Turn it on</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStep(START)}>Cancel</button>
        </p>
        {problem}
      </form>
    </div>
  );

  const next = state.on ? send('/off', { password: step.password }, now => { setStep(START); onChange(now); }) : send('', { password: step.password }, answer => setStep({ ...START, stage: 'scan', ...answer }));
  return (
    <div className="safety-steps"><div>
      <b>{state.on ? 'It’s on' : 'It’s off'}</b>
      <p>{state.on ? `Orion asks for a code from your authenticator app each time you sign in. ${state.spareLeft} spare codes left.` : 'Signing in then takes your password and a code from an app on your phone, so a stolen password alone is not enough.'}</p>
      <p>On a TV, type the code right after your password.</p>
      {step.stage === 'password' ? (
        <form className="safety-form" onSubmit={next}>
          <input className="search-input" name="password" type="password" autoComplete="current-password" autoFocus aria-label="Your password" placeholder="Your password" value={step.password} onChange={typed} />
          <button className="btn btn-primary btn-sm" disabled={!step.password}>{state.on ? 'Turn it off' : 'Next'}</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStep(START)}>Cancel</button>
        </form>
      ) : <button className={`btn btn-sm ${state.on ? 'btn-secondary' : 'btn-primary'}`} onClick={() => setStep({ ...START, stage: 'password' })}>{state.on ? 'Turn it off' : 'Turn it on'}</button>}
      {problem}
    </div></div>
  );
}
