import { useEffect, useRef } from 'react';

/** What a phone's Back button undoes, the newest first. Orion's phone apps ask for it with window.orionBack(). */
const steps = [];
window.orionBack = () => {
  const step = steps[steps.length - 1];
  step?.current();
  return Boolean(step);
};

/** While `open`, Back calls `close`. */
export default function useBack(open, close) {
  const action = useRef(close);
  action.current = close;
  useEffect(() => {
    if (!open) return undefined;
    steps.push(action);
    return () => { steps.splice(steps.indexOf(action), 1); };
  }, [open]);
}
