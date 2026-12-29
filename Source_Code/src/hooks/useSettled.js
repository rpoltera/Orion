import { useEffect, useState } from 'react';

/** A value once it has stopped changing, such as search results while somebody types. */
export default function useSettled(value, delay = 700) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
