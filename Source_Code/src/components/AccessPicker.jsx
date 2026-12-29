import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';

const MANY = 120;       // cards at once; a library has thousands
const WHOLE = { movies: 'all movies', tvShows: 'all TV shows', music: 'all music', musicVideos: 'all music videos', liveChannels: 'all my channels', iptvChannels: 'all IPTV channels' };
export const LIVE_KINDS = ['liveChannels', 'iptvChannels'];
const KINDS = [['movies', '🎬', 'movie'], ['tvShows', '📺', 'show'], ['music', '🎵', 'song'], ['musicVideos', '🎞', 'music video'], ['collections', '🗂', 'collection'], ['customLibraries', '📁', 'library'], ['liveChannels', '📡', 'channel'], ['iptvChannels', '🛰', 'IPTV channel']];
/** Live channels are open until somebody chooses which ones. */
const liveIsOpen = (access, kind) => LIVE_KINDS.includes(kind) && access?.liveTv !== 'chosen' && !access?.[kind]?.length;
const isWhole = (access, kind) => (access?.whole || []).includes(kind) || liveIsOpen(access, kind);

/** What somebody may watch, in a few words. */
export function accessInWords(access) {
  if (access?.all) return '✅ Everything';
  const parts = KINDS.map(([kind, icon, word]) => {
    const count = access?.[kind]?.length || 0;
    return isWhole(access, kind) ? `${icon} ${WHOLE[kind]}` : count > 0 && `${icon} ${count} ${word}${count === 1 ? '' : word.endsWith('y') ? '' : 's'}`;
  }).filter(Boolean);
  return parts.length ? parts.join(' · ') : '🚫 Nothing yet';
}

const chip = on => ({ padding: '7px 14px', borderRadius: 'var(--radius)', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: on ? 'var(--tag-bg)' : 'transparent', color: on ? 'var(--accent)' : 'var(--text-secondary)' });
const pictureOf = item => (item.thumbnail ? (item.thumbnail.startsWith('http') ? item.thumbnail : window.location.origin + item.thumbnail) : null);

/** Chooses what one user or group may watch: everything, a whole kind, or titles one by one. */
export default function AccessPicker({ access, sections, onChange, onToggle }) {
  const [kind, setKind] = useState('movies');
  const [search, setSearch] = useState('');
  const section = sections.find(({ id }) => id === kind);
  const chosen = useMemo(() => new Set(access?.[kind] || []), [access, kind]);
  const found = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    const items = wanted ? section.items.filter(({ title }) => String(title || '').toLowerCase().includes(wanted)) : section.items;
    return [...items].sort((a, b) => chosen.has(b.id) - chosen.has(a.id)).slice(0, MANY);
  }, [section, search, chosen]);
  const whole = isWhole(access, kind);
  const setWhole = on => {
    const live = LIVE_KINDS.includes(kind) && { liveTv: 'chosen' };
    const others = [...new Set([...(access?.whole || []), ...LIVE_KINDS.filter(k => live && isWhole(access, k))])].filter(k => k !== kind);
    onChange({ ...live, whole: on ? [...others, kind] : others });
  };

  return (
    <div>
      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: '14px 18px', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Everything</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{access?.all ? 'The whole library, also what is added later' : `Now: ${accessInWords(access)}`}</div>
        </div>
        <button aria-pressed={Boolean(access?.all)} onClick={() => onChange({ all: !access?.all })}
          style={{ padding: '7px 16px', borderRadius: 'var(--radius)', border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, background: access?.all ? '#10b981' : 'var(--bg-tertiary)', color: access?.all ? 'white' : 'var(--text-secondary)' }}>
          {access?.all ? '✅ On' : 'Turn on'}
        </button>
      </div>
      {!access?.all && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 16 }}>
            {sections.map(({ id, label, items }) => (
              <button key={id} onClick={() => { setKind(id); setSearch(''); }} style={chip(kind === id)}>{label} ({isWhole(access, id) ? 'all' : `${(access?.[id] || []).length}/${items.length}`})</button>
            ))}
          </div>
          {WHOLE[kind] && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 14, cursor: 'pointer' }}>
              <input type="checkbox" checked={whole} onChange={e => setWhole(e.target.checked)} /> Give {WHOLE[kind]}, also what is added later
            </label>
          )}
          {!whole && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14, alignItems: 'center' }}>
                <input aria-label="Find a title" value={search} onChange={e => setSearch(e.target.value)} placeholder={`Find in ${section.label.toLowerCase()}…`}
                  style={{ padding: '7px 12px', minWidth: 220, background: 'var(--bg-tertiary)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', color: 'var(--text-primary)', fontSize: 13, outline: 'none' }} />
                {chosen.size > 0 && <button className="btn btn-secondary btn-sm" onClick={() => onChange({ [kind]: [] })}>Take all away</button>}
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{chosen.size} chosen{found.length === MANY ? ` · showing ${MANY}, search for more` : ''}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                {found.map(item => {
                  const on = chosen.has(item.id); const picture = pictureOf(item);
                  return (
                    <button key={item.id} aria-pressed={on} onClick={() => onToggle(kind, item.id)}
                      style={{ textAlign: 'left', padding: 0, color: 'inherit', background: 'var(--bg-card)', border: `2px solid ${on ? 'var(--accent)' : 'var(--border)'}`, borderRadius: 'var(--radius)', overflow: 'hidden', cursor: 'pointer', position: 'relative' }}>
                      <div style={{ height: 80, background: 'var(--bg-tertiary)', overflow: 'hidden' }}>
                        {picture && <img src={picture} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: on ? 1 : 0.4 }} />}
                      </div>
                      <div style={{ padding: '6px 8px', fontSize: 11, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: on ? 'var(--text-primary)' : 'var(--text-muted)' }}>{item.title}{item.year ? ` (${item.year})` : ''}</div>
                      {on && <span style={{ position: 'absolute', top: 5, right: 5, width: 20, height: 20, borderRadius: '50%', background: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Check size={12} color="white" /></span>}
                    </button>
                  );
                })}
              </div>
              {!found.length && <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Nothing found.</div>}
            </>
          )}
        </>
      )}
    </div>
  );
}
