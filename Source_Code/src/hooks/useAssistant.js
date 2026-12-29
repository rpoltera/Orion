import { useEffect, useState } from 'react';

const NONE = { ready: false, name: 'AI Assistant' };

/** The voice assistant set up in Settings > AI: { ready, name }. Not ready when this Orion has none. */
export function useAssistant(API) {
  const [assistant, setAssistant] = useState(NONE);
  useEffect(() => {
    let current = true;
    const look = () => fetch(`${API}/assistant/config`).then(answer => (answer.ok ? answer.json() : NONE)).catch(() => NONE)
      .then(({ ready, name }) => { if (current) setAssistant({ ready: Boolean(ready), name: name || NONE.name }); });
    look();
    window.addEventListener('orion-assistant', look);
    return () => { current = false; window.removeEventListener('orion-assistant', look); };
  }, [API]);
  return assistant;
}
