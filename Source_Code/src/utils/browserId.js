const KEY = 'orion_browser';

/** A made-up number this browser keeps, so Orion knows a sign-in here from one on a new device. */
export default function browserId() {
  try {
    const known = localStorage.getItem(KEY);
    if (known) return known;
    const made = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY, made);
    return made;
  } catch { return ''; }          // a private window may keep nothing
}
