import party from './party';

const LOOK_EVERY = 1000, SAY_EVERY = 5000;      // ms
const JUMP_FROM = 2.5, NUDGE_FROM = 0.3;        // seconds apart
const LONGEST_LEAD = 20;
let lead = 3;                                   // seconds a jump takes on this device until the picture moves again; learned

/**
 * Keeps one player in step with the party, or tells the party what it does when it has the remote. Answers what ends this.
 * player() answers { item, position(), seekTo(seconds) }, both in seconds of the title itself.
 */
export default function keepInStep(element, player) {
  let acting = 0;             // until then, what the player does is our own doing and not the viewer's
  let obeyed = party.now?.moves || 0, obeying = 0, said = 0;
  let jumped = false;
  const here = () => player().position();
  const plays = () => !element.paused && element.readyState >= 3;
  const inParty = () => party.now && !party.now.cameraOnly;

  const say = always => {
    const room = party.now;
    if (!inParty() || !room.mayControl) return;
    const other = player().item.id !== room.mediaId;
    if (other && !room.isHost) return;
    if (!always && !other && plays() === room.playing && Math.abs(here() - party.target()) < 0.7) return;
    said = Date.now();
    party.tell({ ...(other ? { mediaId: player().item.id } : {}), position: here(), playing: plays() });
  };

  const follow = () => {
    const room = party.now;
    if (room.mediaId !== player().item.id) return;
    if (!room.playing && !element.paused) { acting = Date.now() + 800; element.pause(); }
    const buffered = seconds => { const at = seconds - here() + element.currentTime; return Array.from(element.buffered, (_, i) => i).some(i => element.buffered.start(i) <= at && at < element.buffered.end(i) - 1); };
    if (room.playing && element.paused && party.target() >= here() - NUDGE_FROM) { acting = Date.now() + 1500; element.play().catch(() => {}); }
    if (element.seeking || element.readyState < 3) return;
    const apart = party.target() - here();
    if (jumped) { jumped = false; if (room.playing) lead = Math.max(0, Math.min(lead + apart, LONGEST_LEAD)); }
    if (element.paused && room.playing) return;                           // ahead: waits for the others
    if (room.playing && apart < -JUMP_FROM && apart > -LONGEST_LEAD) { acting = Date.now() + 1500; element.pause(); return; }
    if (Math.abs(apart) > (room.playing ? JUMP_FROM : 1)) {
      const near = buffered(party.target());
      acting = Date.now() + 6000; jumped = !near;
      element.playbackRate = 1;
      player().seekTo(party.target() + (room.playing && !near ? lead : 0));
    } else element.playbackRate = !room.playing || Math.abs(apart) < NUDGE_FROM ? 1 : apart > 0 ? 1.08 : 0.92;
  };

  const look = () => {
    const room = party.now;
    if (!inParty()) { if (element.playbackRate !== 1) element.playbackRate = 1; return; }
    if (room.moves !== obeyed) { obeyed = room.moves; if (!room.movedByMe) obeying = Date.now() + 6000; }
    if (!room.isHost || Date.now() < obeying) follow();
    else { element.playbackRate = 1; if (Date.now() - said > SAY_EVERY) say(false); }
  };
  const byViewer = () => { if (Date.now() < acting) return; obeying = 0; say(false); };

  const heard = ['play', 'playing', 'pause', 'seeked', 'waiting'];
  heard.forEach(name => element.addEventListener(name, byViewer));
  const stop = party.subscribe(look);
  const timer = setInterval(look, LOOK_EVERY);
  look();
  return () => { heard.forEach(name => element.removeEventListener(name, byViewer)); stop(); clearInterval(timer); element.playbackRate = 1; };
}
