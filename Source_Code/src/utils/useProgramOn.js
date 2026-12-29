import { useEffect, useState } from 'react';

const HOUR = 3600000, ASK_AGAIN = 60000;

/** What a built channel shows now. Asked again when that ends, and each minute while nothing is known. */
export function useProgramOn(API, channelId) {
  const [program, setProgram] = useState(null);
  useEffect(() => {
    let current = true, timer;
    const ask = async () => {
      const now = Date.now();
      const rows = await fetch(`${API}/sf/schedule?channels=${encodeURIComponent(channelId)}&from=${now}&to=${now + HOUR}`).then(r => (r.ok ? r.json() : [])).catch(() => []);
      if (!current) return;
      const found = rows[0]?.programs?.find(({ start, end, isLive }) => !isLive && start <= now && end > now) || null;
      setProgram(found);
      timer = setTimeout(ask, found ? Math.max(5000, found.end - now + 1000) : ASK_AGAIN);
    };
    void ask();
    return () => { current = false; clearTimeout(timer); };
  }, [API, channelId]);
  return program;
}
