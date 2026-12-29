import { useSyncExternalStore } from 'react';

const KEY = 'orion_trailer_sound';
const listeners = new Set();
let wanted = localStorage.getItem(KEY) !== 'off';
let held = false;                       // the browser refuses sound until somebody has clicked on the page

const change = apply => { apply(); listeners.forEach(tell => tell()); };

export function setTrailerSound(on) {
  localStorage.setItem(KEY, on ? 'on' : 'off');
  change(() => { wanted = on; held = false; });
}

/** Silence that the browser asks for. The choice of the person stays, for the next trailer. */
export const holdTrailerSound = hold => { if (hold !== held) change(() => { held = hold; }); };

const subscribe = tell => { listeners.add(tell); return () => listeners.delete(tell); };

/** Whether trailers are heard: one choice for every page, kept on this browser. */
export const useTrailerSound = () => useSyncExternalStore(subscribe, () => wanted && !held);
