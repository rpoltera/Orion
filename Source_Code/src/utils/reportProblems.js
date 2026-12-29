const API = `${window.location.origin}/api`;
const AGAIN_AFTER = 15000;      // ms before the same problem is sent again
const lastSent = new Map();

function send(msg, data) {
  const now = Date.now();
  if (now - (lastSent.get(msg) || 0) < AGAIN_AFTER) return;
  lastSent.set(msg, now);
  fetch(`${API}/debug/client`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ msg, data }),
  }).catch(() => {});
}

/** Sends errors in the page itself to the debug log, so a button that does nothing leaves a trace. */
export default function reportProblems() {
  window.addEventListener('error', event => {
    if (event.message) send(`ERROR ${event.message}`, { page: window.location.pathname, line: event.lineno });
  });
  window.addEventListener('unhandledrejection', event => {
    send(`ERROR ${event.reason?.message || event.reason}`, { page: window.location.pathname });
  });
}
