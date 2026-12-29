import React, { useCallback, useEffect, useState } from 'react';
import sendJson from '../utils/sendJson';
import PortGuide from './PortGuide';
import './OutsideAccess.css';

/** Whether Orion can be reached from outside the home, and when it cannot, why. Used in Settings and in the first set-up. */

const STATES = {
  checking: { color: '#60a5fa', sign: '…', title: 'Checking…', text: () => 'This takes up to half a minute.' },
  unknown: { color: '#94a3b8', sign: '?', title: 'Not checked yet', text: () => 'Press Check now to find out.' },
  reachable: { color: '#34d399', sign: '✓', title: 'Yes, Orion can be reached from outside', text: ({ address }) => `Anywhere in the world, open ${address}` },
  unreachable: { color: '#f87171', sign: '✕', title: 'No, Orion cannot be reached from outside', text: () => 'It works in your home. To watch somewhere else too, see what is in the way.' },
  unsure: { color: '#fbbf24', sign: '?', title: 'Orion could not find out', text: () => 'See what you can try.' },
};
const SIGNS = { true: ['✓', '#34d399', 'yes'], false: ['✕', '#f87171', 'no'], null: ['?', '#fbbf24', 'not known'] };

export default function OutsideAccess({ atOnce = false }) {
  const [address, setAddress] = useState('');
  const [last, setLast] = useState(null);
  const [checking, setChecking] = useState(atOnce);
  const [troubleshooting, setTroubleshooting] = useState(false);
  const [rule, setRule] = useState(null);
  const [learning, setLearning] = useState(false);
  const [failure, setFailure] = useState('');

  const check = useCallback(async () => {
    setChecking(true); setFailure('');
    try {
      setLast(await sendJson('/outside/check'));
      setRule((await sendJson('/outside', 'GET')).rule);
    } catch (error) { setFailure(error.message); }
    setChecking(false);
  }, []);
  useEffect(() => {
    sendJson('/outside', 'GET').then(known => { setAddress(known.address); setLast(known.last); setRule(known.rule); }).catch(error => setFailure(error.message));
    if (atOnce) check();
  }, [atOnce, check]);

  const save = async event => {
    event.preventDefault();
    setFailure('');
    try { setAddress((await sendJson('/outside', 'PUT', { address })).address); } catch (error) { setFailure(error.message); return; }
    check();
  };
  const guided = troubleshooting && last?.reason?.guide;
  const name = checking ? 'checking' : last?.state || 'unknown', { color, sign, title, text } = STATES[name];
  return (
    <section className={`outside is-${name}`} style={{ '--outside': color }}>
      <h2>Can Orion be reached from outside your home?</h2>
      <div className="outside-answer" role="status">
        <span aria-hidden="true">{sign}</span>
        <div><strong>{title}</strong><p>{text(last || {})}</p>{name === 'reachable' && <Remarks last={last} />}</div>
      </div>
      {failure && <p role="alert" className="outside-failure">{failure}</p>}
      <div className="outside-buttons">
        {last?.reason && !checking && <button type="button" className="btn btn-primary btn-sm" aria-expanded={troubleshooting} onClick={() => setTroubleshooting(now => !now)}>Troubleshoot</button>}
        <button type="button" className="btn btn-secondary btn-sm" disabled={checking} onClick={check}>{last ? 'Check again' : 'Check now'}</button>
        {rule && !checking && !guided && last?.state !== 'reachable' && <button type="button" className="btn btn-secondary btn-sm" aria-expanded={learning} onClick={() => setLearning(now => !now)}>How to open a port</button>}
      </div>
      {last?.reason && troubleshooting && !checking && <Trouble last={last} />}
      {rule && !checking && (guided || learning) && <PortGuide rule={rule} reason={last?.reason?.id} onCheck={check} />}
      <form onSubmit={save}>
        <label htmlFor="outside-address" style={{ width: '100%', margin: 0 }}>Your own address, if you have one</label>
        <input id="outside-address" value={address} onChange={event => setAddress(event.target.value)} placeholder="https://orion.example.com" autoComplete="off" />
        <button type="submit" className="btn btn-secondary btn-sm" disabled={checking}>Save and check</button>
      </form>
      <p className="outside-note">Orion only looks and never changes your router. For the check, ipify.org and ifconfig.co see your internet address, as every website does.</p>
    </section>
  );
}

function Remarks({ last }) {
  return (
    <>
      {!last.sure && <p>Something answers there, but Orion could not see that it is Orion. Open it once on a phone with Wi-Fi off to be sure.</p>}
      {!last.secure && <p>This address starts with http, so passwords travel unprotected. An https address is safer.</p>}
    </>
  );
}

function Trouble({ last: { reason, checks } }) {
  return (
    <div className="outside-trouble">
      <h3>{reason.title}</h3>
      <p>{reason.why}</p>
      <ol>{reason.steps.map(step => <li key={step}>{step}</li>)}</ol>
      <ul className="outside-checks">
        {checks.map(({ label, ok, detail }) => {
          const [sign, color, word] = SIGNS[ok];
          return <li key={label}><b style={{ color }} role="img" aria-label={word}>{sign}</b><span>{label}{detail && <> <small>{detail}</small></>}</span></li>;
        })}
      </ul>
    </div>
  );
}
