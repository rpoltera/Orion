import React, { useEffect, useState } from 'react';
import { DAY, clock } from '../utils/lineupTimes';
import { Choice, FIELD, HELP, Line } from './LineupParts';

/** Channel Builder: the shows a channel plays one after another, and the ones that have a fixed time. */

const TIMES = Array.from({ length: 49 }, (_, index) => index * 30);
const DAYS = [['daily', 'Every day'], ['weekdays', 'Weekdays'], ['weekends', 'Weekend']];
const minutesOf = text => { const [hours, minutes] = String(text).split(':').map(Number); return hours * 60 + minutes; };
const textOf = time => (time >= DAY ? '23:59' : `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`);
const nameOf = time => (time === DAY - 1 ? 'Midnight' : clock(time));
/** The usual half hours, and the time a block already has. */
const withOwn = (options, value) => (options.some(([option]) => option === value) ? options : [...options, [value, value]]);
const times = value => withOwn(TIMES.map(time => [textOf(time), nameOf(time === DAY ? DAY - 1 : time)]), value);

/** library: every show there is. onPick(title) for the chosen one. */
function ShowSearch({ library, label, onPick }) {
  const [wish, setWish] = useState('');
  const words = wish.trim().toLowerCase(), found = words.length < 2 ? [] : library.filter(({ title }) => title.toLowerCase().includes(words));
  return (
    <div style={{ display: 'grid', gap: 6, width: '100%', maxWidth: 460 }}>
      <input aria-label={label} placeholder={label} value={wish} onChange={event => setWish(event.target.value)} style={FIELD} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {found.slice(0, 12).map(({ title, year }) => <button key={title} type="button" onClick={() => { onPick(title); setWish(''); }} style={{ ...FIELD, cursor: 'pointer' }}>+ {title}{year && !title.includes(year) ? ` (${year})` : ''}</button>)}
      </div>
    </div>
  );
}

export default function ShowTurns({ call, channel, onSaved, notify }) {
  const [kept, setKept] = useState(null);           // as the server has it
  const [shows, setShows] = useState([]), [blocks, setBlocks] = useState([]);
  const [library, setLibrary] = useState([]), [busy, setBusy] = useState(false);
  const address = `/api/sf/channels/${channel.id}/programming`;

  const load = () => call('GET', address).then(now => { setKept(now); setShows(now.showTitles); setBlocks(now.timeBlocks); });
  useEffect(() => { call('GET', '/api/lineups').then(({ shows: all }) => setLibrary(all)).catch(error => notify(error.message, true)); }, [call, notify]);
  useEffect(() => { load().catch(error => notify(error.message, true)); }, [address]);
  if (!kept) return <p style={HELP}>One moment…</p>;

  const change = (index, some) => setBlocks(blocks.map((block, at) => (at === index ? { ...block, ...some } : block)));
  const isRight = blocks.every(({ start, end }) => minutesOf(end) > minutesOf(start));
  const save = async () => {
    setBusy(true);
    try {
      // Last ones first, so the places of the others stay right. A show that goes takes its fixed times with it, so those are first.
      for (let index = kept.timeBlocks.length - 1; index >= 0; index -= 1) if (!blocks.includes(kept.timeBlocks[index])) await call('DELETE', `${address}/timeblock/${index}`);
      for (const title of kept.showTitles.filter(title => !shows.includes(title) && !blocks.some(({ showTitle }) => showTitle === title))) await call('DELETE', `${address}/show/${encodeURIComponent(title)}`);
      for (const showTitle of shows.filter(title => !kept.showTitles.includes(title))) await call('POST', `${address}/show`, { showTitle });
      for (const { start, end, showTitle, daysOfWeek } of blocks.filter(block => !kept.timeBlocks.includes(block))) await call('POST', `${address}/timeblock`, { start, end, showTitle, daysOfWeek });
      notify(`${channel.name} is saved.`);
      onSaved();
    } catch (error) { notify(error.message, true); }
    await load().catch(() => {});
    setBusy(false);
  };

  return (
    <>
      <Line label="Shows" help="They take turns, each with its next episode.">
        {shows.map(title => <button key={title} type="button" title={`Take ${title} out`} onClick={() => { setShows(shows.filter(other => other !== title)); setBlocks(blocks.filter(({ showTitle }) => showTitle !== title)); }} style={{ ...FIELD, cursor: 'pointer' }}>{title} ×</button>)}
        <ShowSearch library={library} label="Add a show" onPick={title => setShows(shows.includes(title) ? shows : [...shows, title])} />
      </Line>
      <Line label="Fixed times" help="A show that is always on at the same time.">
        {blocks.map((block, index) => (
          <div key={index} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', width: '100%' }}>
            <strong style={{ fontSize: 15, minWidth: 180 }}>{block.showTitle}{block.shows?.length > 1 && ` and ${block.shows.length - 1} more`}</strong>
            <Choice label="Days" value={block.daysOfWeek || 'daily'} options={withOwn(DAYS, block.daysOfWeek || 'daily')} onChange={daysOfWeek => change(index, { daysOfWeek })} />
            <Choice label="Starts" value={block.start} options={times(block.start)} onChange={start => change(index, { start })} />
            <span style={HELP}>to</span>
            <Choice label="Ends" value={block.end} options={times(block.end)} onChange={end => change(index, { end })} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBlocks(blocks.filter((_, at) => at !== index))}>Remove</button>
          </div>
        ))}
        <ShowSearch library={library} label="Give a show a fixed time" onPick={showTitle => setBlocks([...blocks, { showTitle, start: '20:00', end: '21:00', daysOfWeek: 'daily' }])} />
        {!isRight && <span role="alert" style={{ fontSize: 15, color: '#ef4444' }}>A fixed time ends before it starts.</span>}
      </Line>
      <button type="button" className="btn btn-primary" style={{ marginTop: 16 }} disabled={busy || !isRight || !(shows.length || blocks.length)} onClick={save}>{busy ? 'Saving…' : 'Save the shows'}</button>
    </>
  );
}
