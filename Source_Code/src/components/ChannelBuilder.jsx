import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AI, KINDS, kindOf, switching } from '../utils/channelKinds';
import AIScheduler from './AIScheduler';
import ChannelDetails from './ChannelDetails';
import ChannelList from './ChannelList';
import LineupBuilder from './LineupBuilder';
import LineupIdea from './LineupIdea';
import { FIELD, HELP, Line, Pick } from './LineupParts';
import PlayoutEditor from './PlayoutEditor';
import ScheduleGrid from './ScheduleGrid';
import ShowTurns from './ShowTurns';
import { Toast, useToast } from './StreamForgeParts';

/** The one place where channels are made and changed: every channel, whatever it plays, and the AI Scheduler. */

const BOX = { background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: 20, marginBottom: 20 };
const PAGE = { padding: '0 clamp(14px, 3vw, 48px) 48px' };
const TITLE = { margin: '0 0 6px', fontSize: 17 };
const NEW = 'new';
const GUIDE = { id: 'guide', label: 'A TV guide', help: 'Shows what is on all your channels, all day.' };
const CHOICES = ['week', 'turns', 'series', 'queue', 'library', 'collection', 'live'].map(id => KINDS.find(kind => kind.id === id));

/** What fills a channel that is not a week. */
const EDITORS = { ai: AIScheduler, turns: ShowTurns, series: PlayoutEditor, queue: PlayoutEditor, library: PlayoutEditor, collection: PlayoutEditor };

/** first: what a channel that plays nothing yet was made for. */
function Editor({ call, id, hasAI, first = 'queue', channels, onOpen, onChanged }) {
  const [channel, setChannel] = useState(null), [kind, setKind] = useState('week'), [problem, setProblem] = useState(''), [idea, setIdea] = useState(null);
  const [toast, notify] = useToast();
  const isNew = id === NEW;
  /** keep: stay with the choice that is open, after something in it was saved. */
  const load = useCallback(async keep => {
    if (id === NEW) return;
    try {
      const found = await call('GET', `/api/sf/channels/${id}`);
      setChannel(found);
      if (!keep) setKind(kindOf(found) || first);
    } catch (error) { setProblem(error.message); }
  }, [call, id, first]);
  useEffect(() => { load(); }, [load]);
  const reload = useCallback(() => { onChanged(); return load(true); }, [load, onChanged]);
  const asked = useMemo(() => (channel ? switching(call, channel, kind === AI.id ? AI.makes : kind, question => window.confirm(question)) : call), [call, channel, kind]);

  if (!isNew && !channel) return <p role={problem ? 'alert' : 'status'} style={HELP}>{problem || 'One moment…'}</p>;
  const isWeek = kind === 'week' || kind === GUIDE.id, Body = EDITORS[kind], now = channel && kindOf(channel);
  const choices = isNew ? [...CHOICES, GUIDE] : CHOICES;
  return (
    <div>
      <Toast {...toast} />
      <section style={BOX} aria-label="What this channel plays">
        <LineupIdea call={call} hasAI={hasAI} isGuide={kind === AI.id} onGuide={() => setKind(AI.id)} onIdea={made => { setKind('week'); setIdea(made); }} />
        <Line label="Or choose yourself" help={choices.find(choice => choice.id === kind)?.help}>
          {choices.map(choice => <Pick key={choice.id} on={kind === choice.id} onClick={() => setKind(choice.id)}>{choice.label}{choice.id === now ? ' ✓' : ''}</Pick>)}
        </Line>
      </section>
      {isWeek && <LineupBuilder key={kind} channel={channel} isGuide={kind === GUIDE.id} idea={idea} onSaved={made => (isNew ? onOpen(made.id) : reload())} />}
      {(!isWeek || (channel && now === 'week')) && (
        <section style={BOX}>
          <h3 style={TITLE}>{isWeek ? 'In the TV guide' : 'Name, number and guide'}</h3>
          <ChannelDetails key={kind === 'live'} call={asked} channel={channel} kind={kind} channels={channels} notify={notify} onSaved={({ id: made }) => (isNew ? onOpen(made, kind) : reload())} />
        </section>
      )}
      {Body && (
        <section style={BOX}>
          <h3 style={TITLE}>{[AI, ...choices].find(choice => choice.id === kind).label}</h3>
          {channel ? <Body key={kind} call={asked} channel={channel} mode={kind} notify={notify} onSaved={reload} /> : <p style={HELP}>Give the channel a name above and create it. Then pick here what it plays.</p>}
        </section>
      )}
    </div>
  );
}

const VIEWS = [['channels', 'All channels'], ['on', 'What is on'], [AI.id, 'AI for all channels']];

/** Opens with the settings of a new channel. start: AI.id opens the AI for all channels instead. */
export default function ChannelBuilder({ call, start, onWatch }) {
  const [view, setView] = useState(start === AI.id ? AI.id : '');           // '' is the builder itself
  const [open, setOpen] = useState({ id: NEW });
  const [channels, setChannels] = useState(null), [hasAI, setHasAI] = useState();
  useEffect(() => { call('GET', '/api/lineups').then(options => setHasAI(options.hasAI)).catch(() => {}); }, [call]);
  const list = useCallback(() => { call('GET', '/api/sf/channels?light=1').then(setChannels).catch(() => {}); }, [call]);
  useEffect(list, [list, open, view]);
  const build = (id, first) => { setView(''); setOpen({ id, first }); };
  const chosen = view || open.id === NEW ? '' : open.id;
  return (
    <div className="channel-builder" style={PAGE}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        <Pick on={!view && open.id === NEW} onClick={() => build(NEW)}>New channel</Pick>
        <select aria-label="Change a channel" value={chosen} onChange={event => event.target.value && build(event.target.value)} style={{ ...FIELD, maxWidth: 280, borderColor: chosen ? 'var(--accent)' : 'var(--border)' }}>
          <option value="">Change a channel…</option>
          {[...(channels || [])].sort((a, b) => a.num - b.num).map(({ id, num, name }) => <option key={id} value={id}>{num} {name}</option>)}
        </select>
        {VIEWS.map(([id, text]) => <Pick key={id} on={view === id} onClick={() => setView(id)}>{text}</Pick>)}
      </div>
      {!view && <Editor key={open.id} call={call} id={open.id} hasAI={hasAI} first={open.first} channels={channels} onOpen={build} onChanged={list} />}
      {view === 'channels' && <ChannelList call={call} onWatch={onWatch} onOpen={id => build(id)} />}
      {view === 'on' && <ScheduleGrid call={call} />}
      {view === AI.id && <AIScheduler call={call} />}
    </div>
  );
}
