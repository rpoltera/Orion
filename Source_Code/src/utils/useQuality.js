import { useCallback, useEffect, useRef, useState } from 'react';
import { QualityPilot, connectionSpeed, kept, stepFor, stepsFor } from './pictureQuality';

const CHECK_EVERY = 45 * 1000;
const NOTHING = Object.freeze({ qualities: [], converted: [], original: null });

/**
 * The quality a title plays in: what the viewer picked, or what the connection can carry.
 * change(step): play the same moment again in this step.
 */
export default function useQuality({ API, videoRef, mediaId, change }) {
  const [wish, setWish] = useState(() => kept.read('quality'));
  const [way, setWay] = useState(() => kept.read('way'));
  const [steps, setSteps] = useState([]);
  const [now, setNow] = useState(null);
  const offered = useRef(NOTHING), pilot = useRef(null), again = useRef(change);
  again.current = change;

  const decide = useCallback((nextWish, nextWay, speed) => {
    const list = stepsFor(offered.current, nextWay);
    pilot.current = nextWish === 'auto' && nextWay !== 'direct' ? new QualityPilot(list) : null;
    const step = nextWay === 'direct' ? list[0] || null : pilot.current ? pilot.current.begin(speed) : stepFor(list, nextWish);
    setSteps(list);
    setNow(step);
    return step;
  }, []);

  /** Before a title starts. Answers the step to play it in, or null when Orion does not know the file. */
  const begin = useCallback(async id => {
    const [answer, speed] = await Promise.all([
      fetch(`${API}/playback/choices/${encodeURIComponent(id)}`).then(r => (r.ok ? r.json() : NOTHING)).catch(() => NOTHING),
      kept.read('quality') === 'auto' ? connectionSpeed(API) : 0,
    ]);
    offered.current = { ...NOTHING, ...answer };
    return { step: decide(kept.read('quality'), kept.read('way'), speed), way: kept.read('way') };
  }, [API, decide]);

  const pick = useCallback(async (nextWish, nextWay) => {
    kept.write('quality', nextWish);
    kept.write('way', nextWay);
    setWish(nextWish);
    setWay(nextWay);
    const step = decide(nextWish, nextWay, nextWish === 'auto' ? await connectionSpeed(API) : 0);
    again.current(step, nextWay);
  }, [API, decide]);

  /** The original did not play here. Answers the best converted step for this title only; the viewer's choice stays. */
  const convertInstead = useCallback(() => decide(kept.read('quality') === 'original' ? 'auto' : kept.read('quality'), 'convert', 0), [decide]);

  // Automatic: a step down when the picture keeps stopping, a step up when there is room for it.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !mediaId || !now) return undefined;
    let since = 0, started = false, hopeless = null;
    const follow = step => { if (step) { setNow(step); again.current(step, kept.read('way')); } };
    const stop = () => {
      if (!started || since || video.paused || video.seeking) return;
      since = Date.now();
      hopeless = setTimeout(() => { since = 0; follow(pilot.current?.stalled(Infinity)); }, 12000);
    };
    const go = () => {
      const stood = since ? (Date.now() - since) / 1000 : 0;
      clearTimeout(hopeless);
      since = 0;
      started = true;
      follow(pilot.current?.stalled(stood));
    };
    const drop = () => { clearTimeout(hopeless); since = 0; };       // the viewer paused or jumped: no fault of the connection
    const check = setInterval(async () => {
      if (!pilot.current?.at || video.paused || since) return;
      follow(pilot.current.measured(await connectionSpeed(API)));
    }, CHECK_EVERY);
    const fresh = () => { drop(); started = false; };                // another stream starts
    const watched = { waiting: stop, playing: go, seeking: drop, pause: drop, emptied: fresh };
    Object.entries(watched).forEach(([name, listener]) => video.addEventListener(name, listener));
    return () => {
      clearInterval(check);
      clearTimeout(hopeless);
      Object.entries(watched).forEach(([name, listener]) => video.removeEventListener(name, listener));
    };
  }, [API, mediaId, now, videoRef]);

  return { begin, convertInstead, steps, now, wish, way, pickQuality: id => pick(id, way), pickWay: id => pick(wish, id) };
}
