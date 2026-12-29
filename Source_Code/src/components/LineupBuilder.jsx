import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DAY, WEEK, WEEKEND, WORKDAYS, clock, dayName, layOver } from '../utils/lineupTimes';
import { PLAYS, isReady, recipeOf } from '../utils/lineupBlocks';
import { holderOf } from '../utils/channelNumbers';
import ChannelNumber from './ChannelNumber';
import LineupBlocks from './LineupBlocks';
import LineupExtras, { LineupLook, NO_EXTRAS } from './LineupExtras';
import RetroLook from './RetroLook';
import ShowGroups from './ShowGroups';
import { Choice, FIELD, HELP, Line, Pick } from './LineupParts';

/** Channel Builder: a week of shows, made from what a network really showed, with the owner's own choice for the rest. */

const API = `${window.location.origin}/api/lineups`;
const CHANNELS = `${window.location.origin}/api/sf/channels?light=1`;
const DECADES = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
const THIS_YEAR = new Date().getFullYear();
const TIMES = Array.from({ length: 49 }, (_, index) => index * 30);
const YEARS = Array.from({ length: THIS_YEAR - 1946 + 1 }, (_, index) => THIS_YEAR - index);
const ROW = 26, LINE = 14.3;            // pixels for half an hour, and for a line of text in a slot
const NEW = { id: null, name: '', num: '', group: '', slots: [], between: 'early', extras: NO_EXTRAS,
  recipe: { network: 'ABC', years: { from: 1990, to: 1999 }, days: WEEK, from: 360, to: DAY, genres: [], empty: 'best', list: '', marathon: '', since: '', blocks: [] } };
/** A channel that has nothing on all week and shows the TV guide instead. */
const GUIDE = { ...NEW, name: 'TV Guide', recipe: { ...NEW.recipe, from: 0, empty: 'blank' }, extras: { ...NO_EXTRAS, offAir: 'guide' },
  slots: WEEK.map(day => ({ day, from: 0, to: DAY, title: null, kind: 'blank' })) };
const MOVIES = 'movies';                // a marathon of movies instead of a show
const KINDS = {
  aired: { label: 'Really on at that time', color: 'var(--accent)' },
  best: { label: 'Best match from your library', color: '#8b5cf6' },
  chosen: { label: 'Your own choice', color: '#10b981' },
  movie: { label: 'A movie', color: '#f59e0b' },
  blank: { label: 'Off the air', color: 'var(--text-muted)' },
};

const BOX = { background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: 20, marginBottom: 20 };

const send = (path, method, body) => fetch(API + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async answer => {
    const data = await answer.json().catch(() => ({}));
    if (!answer.ok) throw new Error(data.error || `Orion answered with error ${answer.status}.`);
    return data;
  });

/** The days and hours a recipe covers. */
const spanOf = ({ days, from, to }) => `${[...days].sort()} ${from}-${to}`;
const SETTLED = 700;                    // milliseconds without another choice, before the schedule is made

/** The page's parts, in their order, for the buttons that go there. */
const PARTS = [['shows', 'What plays'], ['look', 'Retro, logo and banner'], ['genres', 'Genres'], ['name', 'Name and create'], ['week', 'The week']];
function Part({ id, children }) {
  return <section id={`lineup-${id}`} aria-labelledby={`lineup-${id}-title`} style={{ ...BOX, scrollMarginTop: 80 }}><h3 id={`lineup-${id}-title`} style={{ margin: '0 0 6px', fontSize: 19 }}>{PARTS.find(([part]) => part === id)[1]}</h3>{children}</section>;
}
const goTo = id => document.getElementById(`lineup-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

const sameDays = (days, others) => days.length === others.length && others.every(day => days.includes(day));

/** One show, or movies, all through the chosen hours. */
function Marathon({ recipe, shows, onChange }) {
  const { marathon } = recipe, [wish, setWish] = useState(marathon === MOVIES ? '' : marathon);
  useEffect(() => setWish(marathon === MOVIES ? '' : marathon), [marathon]);
  const choose = title => {
    setWish(title);
    const show = shows.find(other => other.title.toLowerCase() === title.trim().toLowerCase());
    if (show) onChange({ marathon: show.title, since: '', ...(show.year && { years: { from: show.year, to: Math.max(show.year, Math.min(show.ended, THIS_YEAR, show.year + 29)) } }) });
  };
  return (
    <Line label="Marathon" help="Fills those days and hours with one show from its first episode, or with movies.">
      <Pick on={!marathon} onClick={() => onChange({ marathon: '' })}>No</Pick>
      <Pick on={marathon === MOVIES} onClick={() => onChange({ marathon: MOVIES })}>Movies</Pick>
      <input list="marathon-shows" aria-label="Marathon of one show" placeholder="Or one show from your library" value={wish} onChange={event => choose(event.target.value)} style={{ ...FIELD, minWidth: 230, borderColor: marathon && marathon !== MOVIES ? 'var(--accent)' : 'var(--border)' }} />
      <datalist id="marathon-shows">{shows.map(({ title }) => <option key={title} value={title} />)}</datalist>
    </Line>
  );
}

const flip = (list, item) => (list.includes(item) ? list.filter(other => other !== item) : [...list, item]);

/** children go below the days and hours. */
function Recipe({ recipe, options, onChange, onLists, children }) {
  const set = change => onChange({ ...recipe, ...change });
  const { years, days } = recipe;
  return (
    <>
      <Line label="Network" help="Orion knows what these really showed. For the others it goes by the shows in your library.">
        <select aria-label="Network" value={recipe.network} onChange={event => set({ network: event.target.value })} style={FIELD}>
          <option value="">All networks together</option>
          <optgroup label="With their real schedules">{options.aired.map(name => <option key={name}>{name}</option>)}</optgroup>
          <optgroup label="From your library">{options.networks.map(name => <option key={name}>{name}</option>)}</optgroup>
        </select>
      </Line>
      <Line label="From when">
        {DECADES.map(decade => {
          const to = Math.min(decade + 9, THIS_YEAR);
          return <Pick key={decade} on={years.from === decade && years.to === to} onClick={() => set({ years: { from: decade, to } })}>{`${decade}s`}</Pick>;
        })}
        <Choice label="First year" value={years.from} options={YEARS.map(year => [year, year])} onChange={from => set({ years: { from, to: Math.max(from, years.to) } })} />
        <span style={HELP}>to</span>
        <Choice label="Last year" value={years.to} options={YEARS.map(year => [year, year])} onChange={to => set({ years: { from: Math.min(to, years.from), to } })} />
      </Line>
      <Line label="Go back to a date" help="The channel is on as if it were that day: that season's schedule, and each show as far as it was.">
        <input type="date" aria-label="Go back to a date" min="1946-09-15" max={new Date().toISOString().slice(0, 10)} value={recipe.since || ''} onChange={event => set({ since: event.target.value })} style={FIELD} />
        {recipe.since && <Pick on={false} onClick={() => set({ since: '' })}>Don’t go back</Pick>}
      </Line>
      <Line label="Shows" help="Make a channel from a group of your own, like 90s cartoons.">
        <ShowGroups value={recipe.list || ''} options={options} send={send} onChoose={list => set({ list })} onLists={onLists} />
      </Line>
      <Line label="Days">
        {[['Every day', WEEK], ['Weekdays', WORKDAYS], ['Weekend', WEEKEND]].map(([text, some]) => <Pick key={text} on={sameDays(days, some)} onClick={() => set({ days: some })}>{text}</Pick>)}
        <span style={{ width: 8 }} />
        {WEEK.map(day => <Pick key={day} on={days.includes(day)} onClick={() => set({ days: flip(days, day) })}>{dayName(day).slice(0, 3)}</Pick>)}
      </Line>
      <Line label="Hours">
        <Choice label="From" value={recipe.from} options={TIMES.slice(0, -1).map(time => [time, clock(time)])} onChange={from => set({ from, to: recipe.to > from ? recipe.to : DAY })} />
        <span style={HELP}>to</span>
        <Choice label="To" value={recipe.to} options={TIMES.filter(time => time > recipe.from).map(time => [time, clock(time)])} onChange={to => set({ to })} />
      </Line>
      {children}
    </>
  );
}

/** What fills the times: the kind of shows, and what goes where there is nothing of the network's own. */
function Filling({ recipe, options, onChange }) {
  const set = change => onChange({ ...recipe, ...change }), { genres } = recipe;
  return (
    <>
      <div style={{ ...HELP, marginBottom: 6 }}>None picked means everything.</div>
      <div role="group" aria-label="Genres" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {options.genres.map(genre => <Pick key={genre} on={genres.includes(genre)} onClick={() => set({ genres: flip(genres, genre) })}>{genre}</Pick>)}
      </div>
      <Line label="When you have nothing for a slot" help="The news, for example, or a show that isn't in your library.">
        <Pick on={recipe.empty === 'best'} onClick={() => set({ empty: 'best' })}>Play the best match I have</Pick>
        <Pick on={recipe.empty === 'blank'} onClick={() => set({ empty: 'blank' })}>Leave it blank</Pick>
      </Line>
      <Marathon recipe={{ marathon: '', ...recipe }} shows={options.shows} onChange={set} />
    </>
  );
}

function Slot({ slot, top, on, onClick }) {
  const { color } = KINDS[slot.kind];
  const name = slot.title || (slot.kind === 'movie' ? 'Movie' : 'Off the air'), height = (slot.to - slot.from) / 30 * ROW - 2;
  return (
    <button type="button" onClick={onClick} aria-pressed={on} title={`${clock(slot.from)} ${name}`}
      style={{ position: 'absolute', left: 2, right: 2, top: (slot.from - top) / 30 * ROW + 1, height, padding: '3px 6px', overflow: 'hidden', textAlign: 'left',
        cursor: 'pointer', border: 'none', borderLeft: `3px solid ${color}`, borderRadius: 4, outline: on ? '2px solid var(--accent)' : 'none', fontSize: 13, lineHeight: 1.3,
        background: slot.kind === 'blank' ? 'transparent' : 'var(--bg-tertiary)', color: slot.kind === 'blank' ? 'var(--text-muted)' : 'var(--text-primary)' }}>
      <span style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: Math.max(1, Math.floor((height - 6) / LINE)), overflow: 'hidden' }}>{name}</span>
    </button>
  );
}

/** Every half hour of a day that has nothing on it yet. */
const freeTimes = (slots, day, top, bottom) => TIMES.filter(time => time >= top && time < bottom && !slots.some(slot => slot.day === day && slot.from < time + 30 && slot.to > time));

/** from and to: the hours to show when the schedule itself is shorter. onAdd(day, time) for an empty place. */
function Week({ slots, open, from, to, onOpen, onAdd }) {
  const top = Math.min(from, ...slots.map(slot => slot.from)), bottom = Math.max(to, ...slots.map(slot => slot.to));
  const height = (bottom - top) / 30 * ROW;
  const hours = TIMES.filter(time => time >= top && time < bottom && time % 60 === 0);
  return (
    <div style={{ overflowX: 'auto' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '66px repeat(7, minmax(112px, 1fr))', minWidth: 860 }}>
        <span />
        {WEEK.map(day => <div key={day} style={{ fontSize: 14, fontWeight: 700, padding: '6px 4px', textAlign: 'center' }}>{dayName(day)}</div>)}
        <div style={{ position: 'relative', height }}>
          {hours.map(time => <span key={time} style={{ ...HELP, fontSize: 13, position: 'absolute', top: (time - top) / 30 * ROW }}>{clock(time)}</span>)}
        </div>
        {WEEK.map(day => (
          <div key={day} style={{ position: 'relative', height, borderLeft: '1px solid var(--border)' }}>
            {freeTimes(slots, day, top, bottom).map(time => (
              <button key={time} type="button" className="lineup-free" aria-label={`Add a show on ${dayName(day)} at ${clock(time)}`} title={`${clock(time)}: click to add a show`} onClick={() => onAdd(day, time)}
                style={{ top: (time - top) / 30 * ROW, height: ROW - 2 }}>+</button>
            ))}
            {slots.filter(slot => slot.day === day).map(slot => <Slot key={slot.from} slot={slot} top={top} on={slot === open} onClick={() => onOpen(slot)} />)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** until: how late this slot may last, before the next one begins. */
function SlotEditor({ slot, shows, until, onChange, onRemove, onClose }) {
  const [wish, setWish] = useState('');
  useEffect(() => setWish(''), [slot]);
  const { was = [], choices = [] } = slot;
  const choose = title => {
    const show = shows.find(other => other.title.toLowerCase() === title.trim().toLowerCase());
    if (show) onChange({ ...slot, title: show.title, kind: 'chosen', isNew: false, ...(slot.isNew && { to: Math.min(until, slot.from + show.slot) }) });
  };
  return (
    <div style={{ ...BOX, borderColor: 'var(--accent)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{dayName(slot.day)}, {clock(slot.from)} to {clock(slot.to)}: {slot.title || (slot.kind === 'movie' ? 'a movie' : 'off the air')}</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={HELP}>Until</span>
          <Choice label="Until" value={slot.to} options={[...new Set([...TIMES.filter(time => time > slot.from && time <= until), slot.to])].sort((a, b) => a - b).map(time => [time, clock(time)])} onChange={to => onChange({ ...slot, to, isNew: false })} />
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRemove}>Take it out</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Close</button>
        </div>
      </div>
      <div style={{ ...HELP, margin: '6px 0 12px' }}>{KINDS[slot.kind].label}.{was.length > 0 && ` On TV at that time: ${was.slice(0, 6).join(', ')}.`}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {choices.filter(title => title !== slot.title).map(title => <Pick key={title} on={false} onClick={() => choose(title)}>{title}</Pick>)}
        <input list="lineup-shows" aria-label="Any show from your library" placeholder="Any show from your library" value={wish}
          onChange={event => { setWish(event.target.value); choose(event.target.value); }} style={{ ...FIELD, minWidth: 230 }} />
        {slot.to - slot.from >= 90 && <Pick on={slot.kind === 'movie'} onClick={() => onChange({ ...slot, title: null, kind: 'movie' })}>A movie</Pick>}
        <Pick on={slot.kind === 'blank'} onClick={() => onChange({ ...slot, title: null, kind: 'blank' })}>Leave it blank</Pick>
      </div>
    </div>
  );
}

/** The first number no channel has, live channels included. */

const suggestedName = ({ network, years, genres, marathon, since }) => {
  if (marathon) return marathon === MOVIES ? 'Movie Marathon' : `${marathon} Marathon`;
  if (since) return [network, since].filter(Boolean).join(' ');
  const when = years.from % 10 === 0 && years.to === Math.min(years.from + 9, THIS_YEAR) ? `${years.from}s` : `${years.from}-${years.to}`;
  return [network, ...genres.slice(0, 1), when].filter(Boolean).join(' ');
};

const draftOf = ({ id, name, num, group, lineup }) => ({ id, name, num, group, recipe: lineup.recipe, slots: lineup.slots, between: lineup.between, extras: lineup.extras || NO_EXTRAS });

/** channel: the one to change, or nothing for a new one. idea: what the AI made of the owner's words. onSaved(channel). */
export default function LineupBuilder({ channel = null, isGuide = false, idea = null, onSaved }) {
  const [options, setOptions] = useState(null);
  const [draft, setDraft] = useState(isGuide ? GUIDE : { ...NEW, ...(channel && { id: channel.id, name: channel.name, num: channel.num, group: channel.group || '' }) });
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState({ text: '', failed: false });
  const asking = useRef(0), waiting = useRef(0), takeIdea = useRef(null);

  const load = useCallback(() => Promise.all([API, CHANNELS].map(address => fetch(address).then(answer => answer.json()))).then(([found, channels]) => {
    setOptions({ lists: [], ...found, numbered: channels });          // no lists: a server from before the show groups
    const own = found.channels.find(({ id }) => id === channel?.id);
    setDraft(now => (own && !now.isRead ? { ...draftOf(own), isRead: true } : now));
  }).catch(() => setNotice({ text: 'Orion did not answer.', failed: true })), [channel?.id]);
  useEffect(() => { load(); return () => { asking.current += 1; clearTimeout(waiting.current); }; }, [load]);
  const isRead = Boolean(options);
  useEffect(() => { if (idea && isRead) takeIdea.current?.(idea); }, [idea, isRead]);
  if (!options) return <div style={HELP}>{notice.text || 'One moment…'}</div>;

  // A server from before this page can't turn another kind of channel into a week.
  const isOther = channel && !channel.lineup;
  if (isOther && !options.takesOver) return <div style={BOX}><p role="status" style={{ margin: 0, fontSize: 14 }}>Turning {channel.name} into a week of shows works after Orion’s next restart. A new channel works now.</p></div>;

  const { recipe, slots } = draft;
  const change = some => setDraft(now => ({ ...now, ...some }));
  const failed = error => { setBusy(''); setNotice({ text: error.message, failed: true }); };

  /** The slots for one part of the week: the recipe itself, or one of its blocks. Nothing when something newer was asked for. */
  const planOf = async (part, recipe, mine) => {
    const { slots: lay } = PLAYS[part.plays] || {};
    if (lay) return lay(part, options.shows);
    for (;;) {
      const plan = await send('/plan', 'POST', part.plays ? recipeOf(part, recipe) : part);
      if (mine !== asking.current) return undefined;
      if (plan.slots) return plan.slots;
      setBusy(`Looking up what was on TV: ${plan.seasons.read} of ${plan.seasons.of} years. Orion remembers them for next time.`);
      await new Promise(done => setTimeout(done, 3000));
      if (mine !== asking.current) return undefined;
    }
  };

  /** Lays the recipe and its blocks over the schedule, or only some blocks. Answers the new draft, or nothing when it did not work. */
  const build = async (recipe = draft.recipe, only = null, start = slots) => {
    clearTimeout(waiting.current);
    const mine = asking.current += 1, parts = only || [recipe, ...(recipe.blocks || []).filter(isReady)];
    setNotice({ text: '', failed: false });
    setOpen(null);
    setBusy('Making the schedule…');
    try {
      let week = start;
      for (const part of parts) {
        const found = await planOf(part, recipe, mine);
        if (mine !== asking.current) return undefined;
        week = layOver(week, found, part);
      }
      const suggested = suggestedName(recipe), isOwnName = draft.name && draft.name !== draft.suggested;
      const isWhole = !only && (!start.length || draft.span === spanOf(recipe));
      const made = { ...draft, recipe, name: isOwnName ? draft.name : suggested, suggested, slots: week, span: isWhole ? spanOf(recipe) : '' };
      setDraft(now => ({ ...now, name: now.name && now.name !== now.suggested ? now.name : made.name, suggested, slots: made.slots, span: made.span }));
      setBusy('');
      return made;
    } catch (error) { if (mine === asking.current) failed(error); }
    return undefined;
  };

  /** A choice in the recipe. The schedule follows by itself, until it is changed by hand or put together from several parts. Then only a changed block follows. */
  const choose = (next, block) => {
    change({ recipe: next });
    clearTimeout(waiting.current);
    const isUntouched = (!draft.id || isOther) && next.days.length && (!slots.length || draft.span === spanOf(next));
    if (isUntouched) waiting.current = setTimeout(() => build(next), SETTLED);
    else if (block && isReady(block)) waiting.current = setTimeout(() => build(next, [block]), SETTLED);
  };

  const save = async () => {
    const wanted = slots.length ? draft : await build();
    if (!wanted) return;
    if (isOther && !window.confirm(`Replace what ${channel.name} plays now with this week?`)) return;
    setBusy('Making the channel…');
    try {
      const made = await send('', 'PUT', { ...wanted, num: Number(wanted.num) || 0 });
      change({ id: made.id, num: made.num });
      setBusy('');
      setNotice({ text: `${made.name} is on the air as channel ${made.num}.`, failed: false });
      load();
      onSaved?.(made);
    } catch (error) { failed(error); }
  };

  /** The AI's choices replace the ones that were here, and so does its week. */
  takeIdea.current = ({ name, group, recipe: made, lists }) => {
    if (lists) setOptions(now => ({ ...now, lists }));
    const next = { ...NEW.recipe, ...made };
    change({ recipe: next, slots: [], span: '', name: channel ? draft.name : name || '', group: draft.group || group || '' });
    build(next, null, []);
  };

  const replace = next => { change({ slots: slots.map(slot => (slot === open ? next : slot)), span: '' }); setOpen(next); };
  const remove = () => { change({ slots: slots.filter(slot => slot !== open), span: '' }); setOpen(null); };
  const nextAfter = ({ day, from }) => Math.min(DAY, ...slots.filter(slot => slot.day === day && slot.from > from).map(slot => slot.from));
  const add = (day, from) => {
    clearTimeout(waiting.current);
    const slot = { day, from, to: Math.min(from + 30, nextAfter({ day, from })), title: null, kind: 'blank', isNew: true };
    change({ slots: [...slots, slot], span: '' });
    setOpen(slot);
  };
  const showWeek = () => goTo('week');
  return (
    <div>
      <datalist id="lineup-shows">{options.shows.map(({ title }) => <option key={title} value={title} />)}</datalist>
      <nav className="lineup-parts" aria-label="Parts of this page">
        {PARTS.map(([id, text]) => <button key={id} type="button" className="btn btn-secondary btn-sm" onClick={() => goTo(id)}>{text}</button>)}
      </nav>
      <div className="lineup-columns">
        <Part id="shows">
          <Recipe recipe={recipe} options={options} onChange={choose} onLists={lists => setOptions(now => ({ ...now, lists }))}>
            <LineupBlocks recipe={recipe} options={options} onChange={(blocks, changed) => choose({ ...recipe, blocks }, changed)} />
          </Recipe>
          <div className="lineup-bar">
            <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => { build(); showWeek(); }}>{slots.length ? 'Make it again' : 'Make the schedule'}</button>
            {slots.length > 0 && <button type="button" className="btn btn-secondary" onClick={() => { change({ slots: [] }); setOpen(null); }}>Clear the schedule</button>}
            <button type="button" className="btn btn-secondary" onClick={showWeek}>See the week</button>
            <button type="button" className="btn btn-secondary" onClick={() => goTo('name')}>Name and create</button>
            <span role="status" style={HELP}>{busy || (slots.length ? 'The week is filled in below. The blue button makes it again from the choices above.' : 'Pick a network and years, and the week fills in below. Or add shows to the week yourself.')}</span>
          </div>
        </Part>
        <div>
          <div>
            <Part id="look">
              <RetroLook retro={{ ...NO_EXTRAS.retro, ...draft.extras.retro }} onChange={retro => change({ extras: { ...draft.extras, retro } })} />
              <LineupLook api={API} extras={draft.extras} onChange={extras => change({ extras })} />
            </Part>
            <Part id="genres"><Filling recipe={recipe} options={options} onChange={choose} /></Part>
          </div>
          <Part id="name">
            <Line label="Channel">
              <input aria-label="Channel name" placeholder="Name" value={draft.name} onChange={event => change({ name: event.target.value })} style={{ ...FIELD, flex: 1, minWidth: 180 }} />
              <input aria-label="Group" placeholder="Group" list="lineup-groups" value={draft.group} onChange={event => change({ group: event.target.value })} style={{ ...FIELD, width: 170 }} />
              <datalist id="lineup-groups">{options.groups.map(name => <option key={name} value={name} />)}</datalist>
            </Line>
            <Line label="Number" help="The next available one, one from the list, or type your own.">
              <ChannelNumber value={draft.num} channels={options.numbered} own={draft.id} onChange={num => change({ num })} />
            </Line>
            <LineupExtras extras={draft.extras} between={draft.between} hasCommercials={options.hasCommercials}
              onChange={extras => change({ extras })} onBetween={between => change({ between })} />
            <button type="button" className="btn btn-primary" style={{ marginTop: 16 }} disabled={Boolean(busy || (draft.num && holderOf(options.numbered, draft.num, draft.id)))} onClick={save}>{draft.id ? 'Save the channel' : 'Create the channel'}</button>
          </Part>
        </div>
      </div>
      <Part id="week">
        {open && <SlotEditor slot={open} shows={options.shows} until={nextAfter(open)} onChange={replace} onRemove={remove} onClose={() => setOpen(null)} />}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, marginBottom: 12 }}>
            {Object.entries(KINDS).filter(([kind]) => slots.some(slot => slot.kind === kind)).map(([kind, { label, color }]) => (
              <span key={kind} style={{ ...HELP, display: 'flex', alignItems: 'center', gap: 6 }}><i style={{ width: 10, height: 10, borderRadius: 2, background: color }} />{label}</span>
            ))}
            <span style={HELP}>{busy || 'Click a show to change it, or an empty time to add one.'}</span>
          </div>
          <Week slots={slots} open={open} from={recipe.from} to={recipe.to} onOpen={setOpen} onAdd={add} />
      </Part>
      {notice.text && <p role={notice.failed ? 'alert' : 'status'} style={{ fontSize: 15, fontWeight: 600, marginBottom: 16, color: notice.failed ? '#ef4444' : '#10b981' }}>{notice.text}</p>}
    </div>
  );
}
