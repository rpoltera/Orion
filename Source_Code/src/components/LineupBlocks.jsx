import React, { useState } from 'react';
import { DAY, WEEK, WEEKEND, WORKDAYS, clock, dayName } from '../utils/lineupTimes';
import { BLOCK, PLAYS, isReady, suggestions } from '../utils/lineupBlocks';
import { Choice, FIELD, HELP, Line, Pick } from './LineupParts';

/** Channel Builder: time blocks, each with its own days, hours and shows, such as cartoons on Saturday morning. */

const TIMES = Array.from({ length: 49 }, (_, index) => index * 30);
const DECADES = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
const PANEL = { display: 'grid', gap: 10, width: '100%', padding: 14, background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' };
const ROW = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' };
const flip = (list, item) => (list.includes(item) ? list.filter(other => other !== item) : [...list, item]);
const sameDays = (days, others) => days.length === others.length && others.every(day => days.includes(day));

function Titles({ titles, shows, onChange }) {
  const [wish, setWish] = useState('');
  const add = text => {
    const show = shows.find(({ title }) => title.toLowerCase() === text.trim().toLowerCase());
    setWish(show ? '' : text);
    if (show && !titles.includes(show.title)) onChange([...titles, show.title]);
  };
  return (
    <div style={ROW}>
      {titles.map((title, index) => <button key={title} type="button" title={`Take ${title} out`} onClick={() => onChange(titles.filter(other => other !== title))} style={{ ...FIELD, cursor: 'pointer', background: 'var(--bg-card)' }}>{index + 1}. {title} ×</button>)}
      <input list="lineup-shows" aria-label="Add a show to this block" placeholder="Add a show from your library" value={wish} onChange={event => add(event.target.value)} style={{ ...FIELD, minWidth: 230 }} />
      <span style={HELP}>They play in this order, over and over.</span>
    </div>
  );
}

/** What the chosen way to fill a block needs to know. */
const DETAILS = {
  genres: ({ block, options, set }) => <div style={ROW}>{options.genres.map(genre => <Pick key={genre} on={block.genres.includes(genre)} onClick={() => set({ genres: flip(block.genres, genre) })}>{genre}</Pick>)}</div>,
  shows: ({ block, options, set }) => <Titles titles={block.shows} shows={options.shows} onChange={shows => set({ shows })} />,
  group: ({ block, options, set }) => <Choice label="Group" value={block.list} options={[['', 'Choose a group'], ...options.lists.map(({ id, name }) => [id, name])]} onChange={list => set({ list })} />,
};

function Block({ block, options, channel, onChange, onRemove }) {
  const set = some => onChange({ ...block, ...some });
  const Details = DETAILS[block.plays], ways = Object.entries(PLAYS).filter(([plays]) => plays !== 'group' || options.lists.length || block.plays === 'group');
  const asksOrion = Boolean(PLAYS[block.plays].ask) && block.plays !== 'group';
  const decade = block.years ? String(block.years.from) : '';
  return (
    <div role="group" aria-label={`${clock(block.from)} to ${clock(block.to)}`} style={PANEL}>
      <div style={ROW}>
        {[['Every day', WEEK], ['Weekdays', WORKDAYS], ['Weekend', WEEKEND]].map(([text, days]) => <Pick key={text} on={sameDays(block.days, days)} onClick={() => set({ days })}>{text}</Pick>)}
        <span style={{ width: 6 }} />
        {WEEK.map(day => <Pick key={day} on={block.days.includes(day)} onClick={() => set({ days: flip(block.days, day) })}>{dayName(day).slice(0, 3)}</Pick>)}
      </div>
      <div style={ROW}>
        <Choice label="Block from" value={block.from} options={TIMES.slice(0, -1).map(time => [time, clock(time)])} onChange={from => set({ from, to: block.to > from ? block.to : DAY })} />
        <span style={HELP}>to</span>
        <Choice label="Block to" value={block.to} options={TIMES.filter(time => time > block.from).map(time => [time, clock(time)])} onChange={to => set({ to })} />
        <Choice label="What plays" value={block.plays} options={ways.map(([plays, { label }]) => [plays, label])} onChange={plays => set({ plays })} />
        {asksOrion && <Choice label="Network of this block" value={block.network ?? '-'} options={[['-', channel.network ? `From ${channel.network}` : 'From all networks'], ['', 'All networks'], ...[...options.aired, ...options.networks].map(name => [name, name])]} onChange={network => set({ network: network === '-' ? null : network })} />}
        {asksOrion && <Choice label="Years of this block" value={decade} options={[['', `${channel.years.from}-${channel.years.to}`], ...DECADES.map(from => [String(from), `${from}s`])]}
          onChange={from => set({ years: from ? { from: Number(from), to: Math.min(Number(from) + 9, new Date().getFullYear()) } : null })} />}
        <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: 'auto' }} onClick={onRemove}>Remove</button>
      </div>
      {Details && <Details block={block} options={options} set={set} />}
      {!isReady(block) && <span style={HELP}>{block.days.length ? 'Pick what should play, and it goes into the week.' : 'Pick at least one day.'}</span>}
    </div>
  );
}

/** onChange(blocks, changed): changed is the block that is new or different, or nothing after one was removed. */
export default function LineupBlocks({ recipe, options, onChange }) {
  const blocks = recipe.blocks || [];
  const add = block => onChange([...blocks, block], block);
  return (
    <Line label="Time blocks" help="Give any days and hours their own shows. They go over the rest of the week. Where two overlap, the lower one wins.">
      {blocks.map((block, index) => (
        <Block key={index} block={block} options={options} channel={recipe} onChange={next => onChange(blocks.map((other, at) => (at === index ? next : other)), next)} onRemove={() => onChange(blocks.filter((_, at) => at !== index))} />
      ))}
      <div style={ROW}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => add(BLOCK)}>+ Add a time block</button>
        <span style={HELP}>or start with</span>
        {suggestions(options.genres).map(([name, block]) => <Pick key={name} on={false} onClick={() => add(block)}>{name}</Pick>)}
      </div>
    </Line>
  );
}
