import { useEffect, useState } from 'react';

/** The value once it has stayed the same for a moment, so that passing over a list starts nothing. */
export function useSettled(value, delay = 500) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
