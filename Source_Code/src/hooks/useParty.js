import { useEffect, useRef, useSyncExternalStore } from 'react';
import party from '../utils/party';
import keepInStep from '../utils/partyStep';

/** The party this page is in, or null. */
export default function useParty() { return useSyncExternalStore(party.subscribe, party.snapshot); }

/** Keeps the browser's player in step with the party. */
export function usePartyPlayer({ item, video, position, seekTo }) {
  const now = useRef({}); now.current = { item, position, seekTo };
  useEffect(() => (video.current ? keepInStep(video.current, () => now.current) : undefined), [item, video]);
}
