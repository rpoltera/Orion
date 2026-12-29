import React, { useState } from 'react';
import { FIELD, HELP, Pick } from './LineupParts';

/** Channel Builder: groups of shows to make channels from, picked by hand, by the AI, or by a rule that keeps itself up to date. */

const WAYS = [['hand', 'Pick them myself'], ['rule', 'By genre and year'], ['ai', 'Let the AI pick']];
const NEW = { id: null, name: '', way: 'hand', shows: [], genres: [], networks: [], from: '', to: '' };
const draftOf = ({ id, name, rule, shows }) => (rule
  ? { ...NEW, id, name, way: 'rule', genres: rule.genres, networks: rule.networks, from: rule.years?.from || '', to: rule.years?.to || '' }
  : { ...NEW, id, name, shows });
const flip = (list, item) => (list.includes(item) ? list.filter(other => other !== item) : [...list, item]);
const PANEL = { display: 'grid', gap: 12, width: '100%', padding: 14, background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' };
const ROW = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' };

function Shows({ titles, onChange, all }) {
  const [wish, setWish] = useState('');
  const add = text => {
    setWish(text);
    const show = all.find(({ title }) => title.toLowerCase() === text.trim().toLowerCase());
    if (show) { setWish(''); if (!titles.includes(show.title)) onChange([...titles, show.title]); }
  };
  return (
    <>
      <div style={{ ...ROW, maxHeight: 190, overflowY: 'auto' }}>
        {titles.map(title => <button key={title} type="button" title={`Take ${title} out`} onClick={() => onChange(titles.filter(other => other !== title))} style={{ ...FIELD, padding: '5px 10px', cursor: 'pointer' }}>{title} ✕</button>)}
        {!titles.length && <span style={HELP}>No shows yet.</span>}
      </div>
      <input list="group-shows" aria-label="Add a show" placeholder="Add a show from your library" value={wish} onChange={event => add(event.target.value)} style={{ ...FIELD, maxWidth: 300 }} />
      <datalist id="group-shows">{all.map(({ title }) => <option key={title} value={title} />)}</datalist>
    </>
  );
}

/** value is the group a channel is made from, '' for every show. onLists gets the groups after a change. send is the builder's own. */
export default function ShowGroups({ value, options, send, onChoose, onLists }) {
  const [draft, setDraft] = useState(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const { lists, hasAI, genres, aired, networks, shows } = options;
  const set = change => setDraft(now => ({ ...now, ...change }));
  const work = async task => { setBusy(true); setProblem(''); try { await task(); } catch (error) { setProblem(error.message); } finally { setBusy(false); } };
  const suggest = () => work(async () => {
    const found = (await send('/lists/suggest', 'POST', { words })).shows;
    if (!found.length) throw new Error('The AI found no show in your library for that.');
    set({ shows: [...new Set([...draft.shows, ...found])], name: draft.name || words.slice(0, 60) });
  });
  const save = () => work(async () => {
    const { id, name, way, from, to } = draft;
    const answer = await send('/lists', 'PUT', { id, name, ...(way === 'rule' ? { rule: { genres: draft.genres, networks: draft.networks, years: from && { from, to: to || from } } } : { shows: draft.shows }) });
    onLists(answer.lists); onChoose(answer.id); setDraft(null);
  });
  const remove = () => work(async () => {
    if (!window.confirm(`Remove the group ${draft.name}?`)) return;
    onLists((await send(`/lists/${draft.id}`, 'DELETE', {})).lists);
    if (value === draft.id) onChoose('');
    setDraft(null);
  });
  const chosen = lists.find(({ id }) => id === value);
  return (
    <>
      <Pick on={!value} onClick={() => onChoose('')}>Every show</Pick>
      {lists.map(({ id, name, shows: { length } }) => <Pick key={id} on={value === id} onClick={() => onChoose(id)}>{name} ({length})</Pick>)}
      {chosen && !draft && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDraft(draftOf(chosen))}>Change this group</button>}
      {!draft && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setWords(''); setDraft(NEW); }}>New group</button>}
      {draft && (
        <div role="group" aria-label="Group of shows" style={PANEL}>
          <input aria-label="Name of the group" placeholder="Name, like 90s cartoons" value={draft.name} onChange={event => set({ name: event.target.value })} style={{ ...FIELD, maxWidth: 300 }} />
          <div style={ROW}>{WAYS.filter(([way]) => way !== 'ai' || hasAI).map(([way, label]) => <Pick key={way} on={draft.way === way} onClick={() => set({ way })}>{label}</Pick>)}</div>
          {draft.way === 'rule' && <>
            <div style={ROW}>{genres.map(genre => <Pick key={genre} on={draft.genres.includes(genre)} onClick={() => set({ genres: flip(draft.genres, genre) })}>{genre}</Pick>)}</div>
            <div style={ROW}>{[...aired, ...networks.slice(0, 20)].map(name => <Pick key={name} on={draft.networks.includes(name)} onClick={() => set({ networks: flip(draft.networks, name) })}>{name}</Pick>)}</div>
            <div style={ROW}>
              <span style={HELP}>On TV from</span>
              {['from', 'to'].map(end => <input key={end} aria-label={end === 'from' ? 'First year' : 'Last year'} placeholder={end === 'from' ? '1990' : '1999'} inputMode="numeric" value={draft[end]}
                onChange={event => set({ [end]: Number(event.target.value.replace(/\D/g, '').slice(0, 4)) || '' })} style={{ ...FIELD, width: 80 }} />)}
              <span style={HELP}>New shows that fit are added by themselves.</span>
            </div>
          </>}
          {draft.way === 'ai' && <div style={ROW}>
            <input aria-label="What should be in it" placeholder="Saturday morning cartoons on CBS and Fox in the 90s" value={words} onChange={event => setWords(event.target.value)} style={{ ...FIELD, flex: 1, minWidth: 220 }} />
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !words.trim()} onClick={suggest}>{busy ? 'Looking…' : 'Find shows'}</button>
          </div>}
          {draft.way !== 'rule' && <Shows titles={draft.shows} all={shows} onChange={titles => set({ shows: titles })} />}
          {problem && <p role="alert" style={{ margin: 0, fontSize: 15, color: '#ef4444' }}>{problem}</p>}
          <div style={ROW}>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}>Save the group</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setProblem(''); setDraft(null); }}>Cancel</button>
            {draft.id && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={remove}>Remove it</button>}
          </div>
        </div>
      )}
    </>
  );
}
