import { useEffect, useState } from 'react';

const NOTHING = { program: null, closed: false };

/** { program, closed }: what the channel shows now, as the server knows it. Asked again when that show ends. */
export function useOnNow(API, channel) {
  const [answer, setAnswer] = useState(NOTHING);
  const id = channel?.id;
  useEffect(() => {
    if (!id) return;
    let current = true, timer;
    const ask = async () => {
      const answered = await fetch(`${API}/iptv/on-now/${encodeURIComponent(id)}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (!current) return;
      const program = answered?.program || null;
      setAnswer({ id, program, closed: Boolean(answered?.closed) });
      if (program) timer = setTimeout(ask, Math.max(30000, program.end - Date.now() + 5000));
    };
    void ask();
    return () => { current = false; clearTimeout(timer); };
  }, [API, id]);
  return answer.id === id ? answer : NOTHING;
}
