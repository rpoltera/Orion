// ── Orion API auth (fix-05) ──────────────────────────────────────
// Installed before the app mounts so every fetch() in the codebase
// carries the bearer token without touching individual call sites.
(function installAuthFetch() {
  const KEY = 'orion_auth_token';
  const nativeFetch = window.fetch.bind(window);
  const DEVICE = 'orion_device_id';              // so that watch times can be set for this browser
  if (!localStorage.getItem(DEVICE)) localStorage.setItem(DEVICE, Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join(''));

  window.orionSetToken = t => {
    if (t) localStorage.setItem(KEY, t);
    else localStorage.removeItem(KEY);
  };
  window.orionGetToken = () => localStorage.getItem(KEY);

  window.fetch = function (input, init) {
    init = init || {};
    let url = '';
    try { url = typeof input === 'string' ? input : (input && input.url) || ''; }
    catch (_) {}

    // Only attach to Orion API calls, never to third-party requests
    // (TMDB, Last.fm) or to /sf/ media paths.
    // Match on the PATH, not the whole URL: '/api/sf/...' contains
    // '/sf/' and was wrongly excluded, so StreamForge endpoints never
    // received the token.
    let pathname = '';
    try { pathname = new URL(url, window.location.origin).pathname; }
    catch (_) { pathname = url; }
    const isApi = pathname.startsWith('/api/') || pathname === '/api';
    const token = localStorage.getItem(KEY);

    if (isApi) {
      const h = new Headers(init.headers || (typeof input !== 'string' && input.headers) || {});
      if (token && !h.has('Authorization')) h.set('Authorization', 'Bearer ' + token);
      h.set('X-Orion-Device', localStorage.getItem(DEVICE) || '');
      init = Object.assign({}, init, { headers: h });
    }

    return nativeFetch(input, init).then(res => {
      // A saved profile without a usable token is a stale session.  Treat it
      // exactly like an expired token so protected controls (Scheduler,
      // Settings saves, etc.) lead back to sign-in instead of just showing an
      // opaque “Authentication required” error.
      if (res.status === 401 && isApi && !pathname.startsWith('/api/auth/')) {
        const wasSignedIn = localStorage.getItem(KEY) || localStorage.getItem('orion_current_user');
        localStorage.removeItem(KEY);
        localStorage.removeItem('orion_current_user');
        // Without a sign-in to end, a reload would only ask the same again, for ever.
        if (wasSignedIn && !window.__orionReloading) {
          window.__orionReloading = true;
          window.location.reload();
        }
      }
      return res;
    });
  };
})();

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
