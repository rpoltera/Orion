import React, { useState } from 'react';
import './AppUpdate.css';

/** Tells somebody who stays on a page that Orion was updated meanwhile. */
export default function NewVersion({ onReload }) {
  const [later, setLater] = useState(false);
  if (later) return null;
  return (
    <aside className="app-update" role="status">
      <p><strong>Orion was updated.</strong> Reload to get the new version.</p>
      <div>
        <button type="button" className="btn btn-primary btn-sm" onClick={onReload}>Reload</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLater(true)}>Not now</button>
      </div>
    </aside>
  );
}
