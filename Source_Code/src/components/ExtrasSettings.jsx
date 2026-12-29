import React, { useEffect, useState } from 'react';
import { ToggleLeft, ToggleRight } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { CLIP_TABS } from '../edition';

/** Settings > Extras & Pre-Roll: a tab each for movies, TV shows, music videos, and the player. */

const numbers = (from, to, unit = '') => Array.from({ length: to - from + 1 }, (_, index) => [from + index, `${from + index}${unit}`]);
const COUNTS = [[0, 'None'], ...numbers(1, 5)];
const BOX_HELP = 'Path to a video file or a folder. Leave empty for none. From a folder, different ones are picked at random each time; trailers inside its own folders count too. Separate several paths with commas to play them in a row, or with semicolons to pick one of them.';

const archiveRows = (kind, prefix) => [
  { type: 'toggle', key: `${prefix}Archive`, label: 'Pull from the Internet Archive',
    desc: kind === 'movies' ? 'Old movie trailers, drive-in intermission reels and commercials from archive.org. Works by itself or together with your own.'
      : 'Real TV commercials from archive.org, from the 1950s on. Works by itself or together with your own.' },
  { type: 'years', key: `${prefix}ArchiveYears`, label: 'From which years', when: `${prefix}Archive`,
    desc: kind === 'movies' ? 'A movie from the 80s gets trailers from the 80s.' : 'A show from the 60s gets commercials from the 60s.' },
  { type: 'kinds', key: `${prefix}ArchiveKinds`, kind, label: 'Which ones', when: `${prefix}Archive`, desc: 'None picked means all of them.' },
];

const TABS = [
  { title: 'Movies', archive: 'movieArchive', rows: [
    { type: 'select', key: 'cinemaTrailersFrom', label: 'Which movies get trailers', fallback: 'unwatched',
      options: [['all', 'All movies'], ['unwatched', 'Only unwatched movies'], ['never', 'Never']] },
    { type: 'select', key: 'trailerCount', label: 'How many', desc: 'Different ones each time, one after the other.', fallback: 1, options: numbers(1, 5) },
    { type: 'select', key: 'trailerWhen', label: 'When to play them', fallback: 'before',
      options: [['before', 'Before the movie'], ['middle', 'In the middle of the movie'], ['after', 'After the movie']] },
    { type: 'path', key: 'preRollVideo', label: 'Your own videos', desc: BOX_HELP },
    ...archiveRows('movies', 'movie'),
    { type: 'toggle', key: 'includeLibraryTrailers', label: 'Include trailers from movies in my library', desc: 'Play trailers from your own library.' },
    { type: 'toggle', key: 'alwaysIncludeEnglishTrailers', fallback: true, label: 'Only English language trailers',
      when: extras => extras.includeTheatersTrailers || extras.includeBlurayTrailers,
      desc: 'For the movies in theaters and on Blu-ray above. Off: also movies made in other languages.' },
  ] },
  { title: 'TV Shows', archive: 'tvArchive', rows: [
    { type: 'select', key: 'tvClipsFor', label: 'Which episodes get commercials', fallback: 'all',
      options: [['all', 'All episodes'], ['unwatched', 'Only unwatched episodes'], ['never', 'Never']] },
    { type: 'select', key: 'tvBefore', label: 'Before the episode', desc: 'How many play first.', fallback: 1, options: COUNTS },
    { type: 'toggle', key: 'tvAdBreaks', label: "At the show's own ad breaks", desc: 'Found from the places where the show fades to black. Orion looks for them the first time you open an episode.' },
    { type: 'select', key: 'tvTimed', label: 'Force ads at intervals', fallback: 'never', desc: 'Some shows, like those made for streaming, have no ad breaks.',
      options: [['never', 'None'], ['without', 'Only in shows without ad breaks'], ['with', 'Only in shows with ad breaks'], ['always', 'In every show']] },
    { type: 'select', key: 'tvEvery', label: 'Minutes between them', fallback: 10, when: extras => (extras.tvTimed || 'never') !== 'never',
      options: [5, 8, 10, 12, 15, 20, 30].map(minutes => [minutes, `${minutes} minutes`]) },
    { type: 'select', key: 'tvBreakCount', label: 'How many in each break', fallback: 2, when: extras => extras.tvAdBreaks || (extras.tvTimed || 'never') !== 'never', options: numbers(1, 5) },
    { type: 'select', key: 'tvAfter', label: 'After the episode', desc: 'How many play at the end.', fallback: 0, options: COUNTS },
    { type: 'path', key: 'tvPreRollVideo', label: 'Your own videos', desc: BOX_HELP },
    ...archiveRows('tvShows', 'tv'),
  ] },
  { title: 'Music Videos', rows: [
    { type: 'folders', key: 'musicVideos', label: 'Where your music videos are', desc: 'The folders Orion reads them from. Add or remove folders on the Library page.' },
  ] },
  { title: 'Player', rows: [
    { type: 'toggle', key: 'autoplayNext', fallback: true, label: 'Play the next episode by itself', desc: 'When an episode is over, the next one starts after ten seconds.' },
    { type: 'select', key: 'skipIntro', label: 'Skip Intro', fallback: 'button', desc: 'Orion finds the opening titles by the music that the episodes of a season share.',
      options: [['button', 'Show a button'], ['auto', 'Skip it by itself'], ['never', 'Off']] },
    { type: 'select', key: 'seekPictures', label: 'Pictures while fast-forwarding', fallback: 'watch',
      desc: 'Made in the background. The whole library takes about 100 GB and several days; the oldest are removed when the disk fills up.',
      options: [['watch', 'For what you watch'], ['all', 'For the whole library'], ['never', 'Off']] },
  ] },
  ...CLIP_TABS,
];

const FIELD = { background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13 };
const HELP = { fontSize: 12, color: 'var(--text-muted)', marginTop: 3 };

function Row({ label, desc, below = false, htmlFor, children }) {
  return (
    <div style={{ display: below ? 'block' : 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, padding: '14px 0', borderBottom: '1px solid var(--border)' }}>
      <div style={{ marginBottom: below ? 10 : 0 }}>
        <label htmlFor={htmlFor} style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{label}</label>
        {desc && <div style={HELP}>{desc}</div>}
      </div>
      {children}
    </div>
  );
}

function Choice({ row, value, options, onChange }) {
  return (
    <Row {...row} htmlFor={row.key}>
      <select id={row.key} value={value ?? row.fallback} onChange={event => onChange(event.target.value)} style={{ ...FIELD, padding: '7px 12px', flexShrink: 0 }}>
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </Row>
  );
}

function Switch({ row, value, onChange }) {
  const Icon = value ? ToggleRight : ToggleLeft;
  return (
    <Row {...row}>
      <button type="button" role="switch" aria-checked={Boolean(value)} aria-label={row.label} onClick={() => onChange(!value)}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: value ? 'var(--accent)' : 'var(--text-muted)', flexShrink: 0 }}><Icon size={28} /></button>
    </Row>
  );
}

function PathBox({ row, value, onChange, API }) {
  const [text, setText] = useState(value || '');
  const [result, setResult] = useState('');
  useEffect(() => { setText(value || ''); setResult(''); }, [value]);
  const test = () => fetch(API + row.test).then(answer => answer.json()).then(({ path, error }) => setResult(path ? `Found: ${path}` : `Not found: ${error || 'unknown'}`)).catch(() => setResult('Orion did not answer.'));
  return (
    <Row {...row} below htmlFor={row.key}>
      <div style={{ display: 'flex', gap: 8 }}>
        <input id={row.key} value={text} onChange={event => setText(event.target.value)} onBlur={() => text !== (value || '') && onChange(text)}
          placeholder={row.placeholder || 'e.g. /mnt/media/trailers'} style={{ ...FIELD, flex: 1, minWidth: 0, padding: '8px 12px', boxSizing: 'border-box' }} />
        {row.test && <button type="button" onClick={test} style={{ ...FIELD, padding: '8px 16px', cursor: 'pointer' }}>Test</button>}
      </div>
      {result && <div role="status" style={HELP}>{result}</div>}
    </Row>
  );
}

/** The folders of one of the libraries, and how many titles are in it. */
function Folders({ row, API }) {
  const { library } = useApp();
  const [folders, setFolders] = useState(null);
  useEffect(() => {
    fetch(`${API}/library/paths/${row.key}`).then(answer => answer.json()).then(({ paths }) => setFolders(paths || [])).catch(() => setFolders([]));
  }, [API, row.key]);
  const found = library[row.key]?.length || 0;
  return (
    <Row {...row} below>
      {folders?.map(folder => <div key={folder} style={{ ...FIELD, padding: '8px 12px', marginBottom: 8 }}>{folder}</div>)}
      {folders?.length === 0 && <div style={HELP}>No folder yet.</div>}
      {found > 0 && <div style={HELP}>{found.toLocaleString()} in your library.</div>}
    </Row>
  );
}

function Kinds({ row, value, kinds, onChange }) {
  const picked = Array.isArray(value) ? value : [];
  const flip = key => onChange(picked.includes(key) ? picked.filter(other => other !== key) : [...picked, key]);
  return (
    <Row {...row} below>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {kinds.map(({ key, label }) => {
          const on = picked.includes(key);
          return (
            <button key={key} type="button" aria-pressed={on} onClick={() => flip(key)}
              style={{ ...FIELD, padding: '7px 12px', cursor: 'pointer', borderColor: on ? 'var(--accent)' : 'var(--border)', color: on ? 'var(--accent)' : 'var(--text-secondary)', fontWeight: on ? 700 : 400 }}>{label}</button>
          );
        })}
      </div>
    </Row>
  );
}

const LAST_TAB = 'orion_extras_tab';

/** The row of tabs. Left and right arrows move between them. */
function TabBar({ open, onOpen }) {
  const onKeyDown = event => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const next = (open + step + TABS.length) % TABS.length;
    onOpen(next);
    event.currentTarget.children[next].focus();
  };
  return (
    <div role="tablist" aria-label="Extras and pre-roll" onKeyDown={onKeyDown} style={{ display: 'flex', gap: 4, overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none', borderBottom: '1px solid var(--border)', marginBottom: 14 }}>
      {TABS.map(({ title }, index) => {
        const on = index === open;
        return (
          <button key={title} id={`extras-tab-${index}`} type="button" role="tab" aria-selected={on} aria-controls="extras-panel" tabIndex={on ? 0 : -1} onClick={() => onOpen(index)}
            style={{ padding: '12px 16px', whiteSpace: 'nowrap', background: 'none', border: 'none', borderBottom: `3px solid ${on ? 'var(--accent)' : 'transparent'}`, color: on ? 'var(--text-primary)' : 'var(--text-secondary)', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>{title}</button>
        );
      })}
    </div>
  );
}

export default function ExtrasSettings({ settings, onSave, API }) {
  const [open, setOpen] = useState(() => Math.max(0, TABS.findIndex(({ title }) => title === localStorage.getItem(LAST_TAB))));
  const openTab = index => { setOpen(index); localStorage.setItem(LAST_TAB, TABS[index].title); };
  const [archive, setArchive] = useState({ decades: [], kinds: {}, ready: 0 });
  useEffect(() => {
    let current = true;
    const read = () => fetch(`${API}/cinema/options`).then(answer => (answer.ok ? answer.json() : {}))
      .then(options => { if (current && options.kinds) setArchive(options); }).catch(() => {});
    read();
    const timer = setInterval(read, 15000);
    return () => { current = false; clearInterval(timer); };
  }, [API]);

  const save = async (key, value) => {
    await onSave({ [key]: value });
    if (/Archive|PreRoll|preRoll|include(Theaters|Bluray)/.test(key)) fetch(`${API}/cinema/stock`, { method: 'POST' }).catch(() => {});
  };
  const shown = ({ when }) => !when || (typeof when === 'function' ? when(settings) : settings[when]);
  const draw = row => {
    const common = { row, value: settings[row.key] ?? row.fallback, onChange: value => save(row.key, value) };
    if (row.type === 'toggle') return <Switch key={row.key} {...common} />;
    if (row.type === 'path') return <PathBox key={row.key} {...common} API={API} />;
    if (row.type === 'folders') return <Folders key={row.key} row={row} API={API} />;
    if (row.type === 'kinds') return <Kinds key={row.key} {...common} kinds={archive.kinds[row.kind] || []} />;
    const years = [['match', 'Match the title'], ['any', 'Any year'], ...archive.decades.map(decade => [decade, `The ${decade}s`])];
    return <Choice key={row.key} {...common} options={row.type === 'years' ? years : row.options} />;
  };
  const { rows, archive: archiveKey } = TABS[open];
  return (
    <>
      <TabBar open={open} onOpen={openTab} />
      <section key={open} id="extras-panel" role="tabpanel" aria-labelledby={`extras-tab-${open}`} style={{ marginBottom: 36 }}>
        {rows.filter(shown).map(draw)}
        {settings[archiveKey] && (
          <p role="status" style={{ ...HELP, marginTop: 14 }}>{archive.ready} from the Internet Archive ready to play. More are fetched in the background, only those marked as free to use.</p>
        )}
      </section>
    </>
  );
}
