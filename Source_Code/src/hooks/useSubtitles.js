import { useEffect, useMemo, useState } from 'react';
import sendJson, { ask } from '../utils/sendJson';

const KEEP = 'orion_subtitles';          // the language picked last: '' for off, nothing for what the owner chose
const LOOK_AGAIN = 15000;                // while Orion is getting some
const STAMP = /(\d+):(\d\d):(\d\d)[,.](\d{3})\s*-->\s*(\d+):(\d\d):(\d\d)[,.](\d{3})/;
const seconds = (hour, minute, second, ms) => hour * 3600 + minute * 60 + Number(second) + ms / 1000;

/** SRT text as [{ from, to, lines }] in order. */
export function cuesOf(srt) {
  return srt.replace(/\r/g, '').split(/\n{2,}/).map(block => {
    const lines = block.split('\n'), at = lines.findIndex(line => STAMP.test(line));
    if (at < 0) return null;
    const time = STAMP.exec(lines[at]).slice(1);
    return { from: seconds(...time.slice(0, 4)), to: seconds(...time.slice(4)), lines: lines.slice(at + 1).map(line => line.replace(/<[^>]*>/g, '')).filter(Boolean) };
  }).filter(Boolean).sort((a, b) => a.from - b.from);
}

const remembered = () => { try { return localStorage.getItem(KEEP); } catch { return null; } };
const firstOf = ({ tracks, chosen }) => {
  const language = remembered();
  if (language === null) return chosen;
  return (language && tracks.find(track => !track.forced && track.language === language)?.index) || -1;
};

/** The subtitles of a title: { tracks, track, pick(index), lines, coming }. track is -1 for none; lines are those to show at this time. */
export default function useSubtitles(mediaId, time) {
  const [offer, setOffer] = useState({ tracks: [], coming: false });
  const [track, setTrack] = useState(-1);
  const [cues, setCues] = useState([]);
  useEffect(() => {
    setOffer({ tracks: [], coming: false }); setTrack(-1);
    if (!mediaId) return undefined;
    let current = true, timer, picked = false;
    const look = () => sendJson(`/subtitles/${encodeURIComponent(mediaId)}/tracks`, 'GET').then(answer => {
      if (!current) return;
      setOffer(answer);
      const first = firstOf(answer);
      if (!picked && first >= 0) { picked = true; setTrack(first); }
      if (answer.coming) timer = setTimeout(look, LOOK_AGAIN);
    }).catch(() => {});
    timer = setTimeout(look, 1500);                    // after the picture, which matters more
    return () => { current = false; clearTimeout(timer); };
  }, [mediaId]);
  useEffect(() => {
    setCues([]);
    if (track < 0 || !mediaId) return undefined;
    let current = true;
    ask(`/subtitles/${encodeURIComponent(mediaId)}/${track}.srt`).then(answer => (answer.ok ? answer.text() : '')).then(text => { if (current) setCues(cuesOf(text)); }).catch(() => {});
    return () => { current = false; };
  }, [mediaId, track]);
  const lines = useMemo(() => cues.filter(({ from, to }) => from <= time && to > time).flatMap(cue => cue.lines), [cues, time]);
  const pick = index => {
    setTrack(index);
    try { localStorage.setItem(KEEP, offer.tracks.find(other => other.index === index)?.language || ''); } catch { /* only for this title then */ }
  };
  return { ...offer, track, pick, lines };
}
