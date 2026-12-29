import React, { useEffect, useState } from 'react';
import browserId from '../utils/browserId';
import sendJson from '../utils/sendJson';
import { here, playerOrigin } from '../utils/site';
import { APPS, thisDevice } from '../utils/playerApps';
import './Invitation.css';

const SHORTEST = 8;

/** What somebody sees who was invited to the library: first their own name and password, then the apps. */
export default function InvitationPage({ token, signedInAs, onJoined, onDone }) {
  const [welcome, setWelcome] = useState(null);
  const [failure, setFailure] = useState('');
  useEffect(() => { sendJson('/auth/invitation', 'POST', { token }).then(setWelcome, error => setFailure(error.message)); }, [token]);

  const joined = user => { setWelcome(now => ({ ...now, joined: user.name, isNew: true })); onJoined(user); };
  return (
    <div className="invitation">
      <div className="invitation-sheet">
        <img className="invitation-logo" src="/logo.png" alt="Orion" />
        {failure && <><h1>Invitation</h1><p role="alert">{failure}</p><button type="button" className="invitation-main" onClick={onDone}>Go to Orion</button></>}
        {welcome && !welcome.joined && <JoinForm token={token} welcome={welcome} signedInAs={signedInAs} onJoined={joined} />}
        {welcome?.joined && <GetTheApp welcome={welcome} onDone={onDone} />}
      </div>
    </div>
  );
}

function JoinForm({ token, welcome, signedInAs, onJoined }) {
  const [asked, setAsked] = useState({ name: welcome.name, password: '', again: '' });
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const typed = event => { const { name, value } = event.target; setAsked(now => ({ ...now, [name]: value })); setFailure(''); };
  const join = async event => {
    event.preventDefault();
    if (asked.password.length < SHORTEST) { setFailure(`Use at least ${SHORTEST} characters for the password.`); return; }
    if (asked.password !== asked.again) { setFailure('The two passwords are not the same.'); return; }
    setBusy(true);
    try {
      const { token: signIn, user } = await sendJson('/auth/join', 'POST', { token, name: asked.name, password: asked.password, browser: browserId() });
      window.orionSetToken(signIn);
      onJoined(user);
    } catch (error) { setFailure(error.message); setBusy(false); }
  };
  return (
    <form onSubmit={join}>
      <h1>{welcome.by} invited you to Orion</h1>
      <p style={{ textAlign: 'center' }}>Choose the name and password you will sign in with, here and on your TV.</p>
      {signedInAs && <p style={{ textAlign: 'center' }}>You are signed in as {signedInAs}. Joining signs {signedInAs} out in this browser.</p>}
      <label>Your name<input name="name" value={asked.name} onChange={typed} required minLength={2} maxLength={40} autoComplete="username" /></label>
      <label>Password, {SHORTEST} characters or more<input name="password" type="password" value={asked.password} onChange={typed} required autoComplete="new-password" /></label>
      <label>The same password again<input name="again" type="password" value={asked.again} onChange={typed} required autoComplete="new-password" /></label>
      {failure && <p role="alert" className="invitation-failure">{failure}</p>}
      <button type="submit" className="invitation-main" disabled={busy}>{busy ? 'One moment…' : 'Join'}</button>
    </form>
  );
}

function GetTheApp({ welcome, onDone }) {
  const device = thisDevice(), server = playerOrigin();
  const apps = [...APPS].sort((a, b) => (b.id === device) - (a.id === device));
  const watch = () => (here().isServer ? window.location.assign(`${server}/`) : onDone());      // the server's own pages are for admins
  return (
    <>
      <h1>{welcome.isNew ? `Welcome, ${welcome.joined}!` : 'Get the Orion app'}</h1>
      <p>{welcome.isNew ? 'You can start watching right away, or get the app for your devices.' : `You joined as ${welcome.joined}. Sign in with that name.`}</p>
      <button type="button" className="invitation-main" onClick={watch}>Watch in this browser</button>
      <h2>Get the app</h2>
      {apps.map(app => <PlayerApp key={app.id} app={app} isHere={app.id === device} server={server} by={welcome.by} link={app.id === 'roku' ? welcome.roku : app.link} />)}
    </>
  );
}

function PlayerApp({ app, isHere, server, by, link }) {
  const steps = (link && app.linkSteps) || app.steps;
  return (
    <div className={`invitation-app${isHere ? ' is-here' : ''}`}>
      <span aria-hidden="true">{app.icon}</span>
      <div><strong>{app.label}{isHere && ' (this device)'}</strong><p>{steps.replace('{server}', server).replace('{by}', by)}</p></div>
      {link && <a href={link} target="_blank" rel="noreferrer">Get it</a>}
    </div>
  );
}
