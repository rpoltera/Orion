import React from 'react';
import WatchScreen from './WatchScreen';

const LOOKS = [['night', 'Night'], ['sunset', 'Sunset'], ['ocean', 'Ocean'], ['space', 'Space']];
/** Words to start from; every one can be changed. */
const IDEAS = [
  { name: 'Bedtime', title: 'It’s bedtime', text: 'Sleep well! For more time, ask Mom or Dad.', look: 'night' },
  { name: 'Homework', title: 'Homework first', text: 'Orion is back when your homework is done.', look: 'ocean' },
  { name: 'Go outside', title: 'Time for something else', text: 'Go outside, play or read a book.', look: 'sunset' },
];
const READY = { hours: { title: 'Watch time is over', text: 'Orion is taking a break now.', look: 'night' }, limit: { title: 'That’s all for today', text: 'Today’s watch time is used up.', look: 'sunset' } };

/** What the kids see when the time of a rule is over: the ready-made screen, or the admin's own words on one of the pictures. */
export default function WatchScreenChoice({ screen, limit, again, onChange }) {
  const ready = READY[limit ? 'limit' : 'hours'];
  const shown = screen || ready;
  const set = change => onChange({ again: true, ...shown, ...change });
  const isIdea = idea => screen?.title === idea.title && screen?.text === idea.text;

  return (
    <fieldset>
      <legend>What they see when the time is over</legend>
      <div className="watch-chips">
        <button type="button" aria-pressed={!screen} onClick={() => onChange(null)}>Ready-made</button>
        {IDEAS.map(({ name, ...idea }) => <button type="button" key={name} aria-pressed={isIdea(idea)} onClick={() => set(idea)}>{name}</button>)}
        <button type="button" aria-pressed={Boolean(screen) && !IDEAS.some(isIdea)} onClick={() => set({ title: '', text: '' })}>My own words</button>
      </div>
      <div className="watch-look">
        <WatchScreen small screen={{ ...shown, picture: `/watch-screens/${shown.look}.jpg`, again: shown.again === false ? '' : again }} />
        {screen && (
          <div className="watch-look-words">
            <input className="search-input" aria-label="Big line" placeholder="Big line, such as Your bedtime is 8:30" maxLength={60} value={screen.title} onChange={e => set({ title: e.target.value })} />
            <textarea className="search-input" aria-label="Text below it" placeholder="Text below it, such as For more time, ask Mom or Dad" rows={4} maxLength={240} value={screen.text} onChange={e => set({ text: e.target.value })} />
            <div className="watch-chips">
              {LOOKS.map(([look, name]) => <button type="button" key={look} aria-pressed={screen.look === look} onClick={() => set({ look })}>{name}</button>)}
            </div>
            <label className="watch-again"><input type="checkbox" checked={screen.again !== false} onChange={e => set({ again: e.target.checked })} /> Also say when Orion plays again</label>
          </div>
        )}
      </div>
    </fieldset>
  );
}
