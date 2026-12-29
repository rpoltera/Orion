import React, { useState } from 'react';
import { Check, Choice, FIELD, HELP, Line, Pick } from './LineupParts';

/** Channel Builder: what makes a channel feel like a real one. Everything is off until it is picked. */

export const NO_EXTRAS = { offAir: 'card', signOff: false, next: false, holidays: false, seasons: false,
  logo: { name: '', show: 'off', corner: 'bottom right', seconds: 0, minutes: 10 }, retro: { on: false, static: false, tube: false, vhs: false, mono: false } };
const CORNERS = ['top left', 'top right', 'bottom left', 'bottom right'];
/** What Orion can do with a still logo, and how that shows in its name: 1a2b-shine.mov. */
const MOVES = [['', 'Holds still'], ['shine', 'A light runs over it'], ['spin', 'Spins like a coin'], ['pulse', 'Pulses'], ['drop', 'Drops in and bounces'], ['draw', 'Draws itself']];
const moveOf = name => (/-([a-z]+)\.mov$/.exec(name) || [])[1] || '';
const animatedAlready = name => /^[0-9a-f]+\.mov$/.test(name);
const FILES = 'image/png,image/jpeg,image/webp,image/gif,image/apng,video/webm,video/quicktime,video/mp4';

/** What stands over the picture: the channel's logo and the banner for the next program. */
export function LineupLook({ api, extras: some, onChange }) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const extras = { ...NO_EXTRAS, ...some }, { logo } = extras;
  const set = change => onChange({ ...extras, ...change });
  const setLogo = change => set({ logo: { ...logo, ...change } });

  const send = async (path, type, body) => {
    setProblem('');
    setBusy(true);
    try {
      const answer = await fetch(`${api}/logo${path}`, { method: 'POST', headers: { 'Content-Type': type }, body });
      const data = await answer.json().catch(() => ({}));
      if (!answer.ok) throw new Error(answer.status === 413 ? 'That file is too big. 25 MB is the most.' : data.error || 'That did not work.');
      setLogo({ name: data.name, show: logo.show === 'off' ? 'always' : logo.show });
    } catch (error) { setProblem(error.message); }
    setBusy(false);
  };
  const upload = event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) send('', file.type || 'application/octet-stream', file);
  };
  const move = kind => send(`/${logo.name}/move`, 'application/json', JSON.stringify({ move: kind }));

  return (
    <>
      <Line label="Channel logo" help="Stands in a corner of the picture. A picture, which Orion can make move, or one that is animated already: GIF, APNG or a video with a see-through background.">
        {logo.name && <img src={`${api}/logo/${logo.name}`} alt="This channel's logo" style={{ height: 36, maxWidth: 120, objectFit: 'contain' }} />}
        <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>{busy ? 'One moment…' : logo.name ? 'Another logo' : 'Upload a logo'}
          <input type="file" accept={FILES} disabled={busy} onChange={upload} style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }} />
        </label>
        {logo.name && (
          <>
            <Pick on={logo.show === 'always'} onClick={() => setLogo({ show: 'always' })}>On all the time</Pick>
            <Pick on={logo.show === 'sometimes'} onClick={() => setLogo({ show: 'sometimes' })}>Comes and goes</Pick>
            <Pick on={logo.show === 'off'} onClick={() => setLogo({ show: 'off' })}>Off</Pick>
            {logo.show !== 'off' && !animatedAlready(logo.name) && <Choice label="How the logo moves" value={moveOf(logo.name)} options={MOVES} onChange={move} />}
            {logo.show === 'sometimes' && (
              <>
                <Choice label="How long the logo stays" value={logo.seconds} options={[[0, '5 to 10 seconds'], ...[5, 6, 7, 8, 9, 10].map(count => [count, `${count} seconds`])]} onChange={seconds => setLogo({ seconds })} />
                <Choice label="How often the logo comes" value={logo.minutes} options={[5, 10, 15, 20, 30].map(count => [count, `about every ${count} minutes`])} onChange={minutes => setLogo({ minutes })} />
              </>
            )}
            {logo.show !== 'off' && <select aria-label="Corner for the logo" value={logo.corner} onChange={event => setLogo({ corner: event.target.value })} style={FIELD}>{CORNERS.map(corner => <option key={corner} value={corner}>{corner}</option>)}</select>}
          </>
        )}
        {problem && <span role="alert" style={{ fontSize: 14, fontWeight: 600, color: '#ef4444' }}>{problem}</span>}
      </Line>
      <Line label="Banner" help="Slides in shortly before a show ends and says what is coming up next.">
        <Check label="Show the “Coming up next” banner" checked={extras.next} onChange={next => set({ next })} />
      </Line>
      {(extras.next || logo.show !== 'off') && <p style={{ ...HELP, marginTop: 10 }}>With these on, Orion converts this channel all the time instead of sending ready copies.</p>}
    </>
  );
}

/** How the channel fills its time besides the shows themselves. */
export default function LineupExtras({ extras: some, between, hasCommercials, onChange, onBetween }) {
  const extras = { ...NO_EXTRAS, ...some }, set = change => onChange({ ...extras, ...change });
  return (
    <>
      <Line label="When a show ends early" help="Most shows are shorter than their slot, because the commercials are cut out.">
        <Pick on={between === 'early'} onClick={() => onBetween('early')}>Start the next one right away</Pick>
        <Pick on={between === 'blank'} onClick={() => onBetween('blank')}>Wait for its real time</Pick>
        <Pick on={between === 'ads'} onClick={() => onBetween('ads')}>Play commercials from those years</Pick>
        {between === 'ads' && !hasCommercials && <span style={HELP}>There are no commercials yet. Turn them on in Settings, Extras & Pre-Roll, TV Shows. Until then you see what is next.</span>}
      </Line>
      <Line label="Through the year">
        <Check label="Holiday episodes and specials on their own days" checked={extras.holidays} onChange={holidays => set({ holidays })} />
        <Check label="Reruns in summer, new seasons in September" checked={extras.seasons} onChange={seasons => set({ seasons })} />
      </Line>
      <Line label="While nothing is on">
        <Pick on={extras.offAir === 'card'} onClick={() => set({ offAir: 'card' })}>Off the air</Pick>
        <Pick on={extras.offAir === 'bars'} onClick={() => set({ offAir: 'bars' })}>Test pattern</Pick>
        <Pick on={extras.offAir === 'guide'} onClick={() => set({ offAir: 'guide' })}>TV guide of all channels</Pick>
        <Check label="Say good night first" checked={extras.signOff} onChange={signOff => set({ signOff })} />
      </Line>
    </>
  );
}
