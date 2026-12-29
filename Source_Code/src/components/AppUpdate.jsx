import React, { useEffect, useState } from 'react';
import sendJson from '../utils/sendJson';
import isNewer from '../utils/versions';
import { APPS, thisDevice } from '../utils/playerApps';
import './AppUpdate.css';

/** Tells somebody who watches in Orion's phone or computer app that there is a newer one. A browser never sees this. */

const LATER = 'orion_app_later';
const COMPUTERS = ['windows', 'mac', 'linux'];
const FIRST = '1.0.0';               // the first apps could not say their version

export default function AppUpdate() {
  const [newest, setNewest] = useState('');
  const app = window.OrionApp, device = app ? thisDevice() : '';
  const kind = COMPUTERS.includes(device) ? 'computer' : device;
  const link = APPS.find(({ id }) => id === device)?.link;
  useEffect(() => {
    if (!app || !link) return;
    const own = app.version ? app.version() : FIRST;
    sendJson('/apps/newest', 'GET').then(versions => {
      const found = versions[kind];
      if (found && isNewer(found, own) && localStorage.getItem(LATER) !== found) setNewest(found);
    }).catch(() => {});                // an older server knows no versions
  }, [app, kind, link]);

  if (!newest) return null;
  const later = () => { localStorage.setItem(LATER, newest); setNewest(''); };
  return (
    <aside className="app-update" role="status">
      <p><strong>Orion app {newest} is available.</strong> Download it and open the file. You stay signed in.</p>
      <div>
        <a className="btn btn-primary btn-sm" href={link} target="_blank" rel="noreferrer">Get it</a>
        <button type="button" className="btn btn-secondary btn-sm" onClick={later}>Not now</button>
      </div>
    </aside>
  );
}
