import React, { useCallback, useEffect, useRef, useState } from 'react';

/** Channel Builder: what is on all channels on one day. */

const dayOf = time => [time.getFullYear(), time.getMonth() + 1, time.getDate()].map(part => String(part).padStart(2, '0')).join('-');

export default function ScheduleGrid({ call }) {
  const [date, setDate] = useState(() => dayOf(new Date()));
  const [schedule, setSchedule] = useState([]);
  const [loading, setLoading] = useState(false);
  const nowRef = useRef(null);

  const load = useCallback(async (d) => {
    setLoading(true);
    try {
      const data = await call('GET', `/api/sf/schedule?date=${d}&from=${new Date(d+'T00:00:00').getTime()}&to=${new Date(d+'T00:00:00').getTime()+86400000}`);
      setSchedule(Array.isArray(data) ? data : []);
    } catch { setSchedule([]); }
    setLoading(false);
  }, [call]);

  useEffect(() => { load(date); }, [date, load]);

  // Scroll to current time on load
  useEffect(() => {
    if (nowRef.current) nowRef.current.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [schedule]);

  const fmtTime = (ms) => {
    const d = new Date(ms);
    const h = d.getHours(), m = d.getMinutes();
    const ampm = h < 12 ? 'AM' : 'PM';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return `${h12}:${String(m).padStart(2,'0')} ${ampm}`;
  };

  const hours = Array.from({length:24}, (_,h) => h);
  const dayStart = new Date(date+'T00:00:00').getTime();
  const nowMs = Date.now();
  const isToday = date === dayOf(new Date());
  const nowHour = isToday ? new Date().getHours() : -1;

  const CELL_W = 120; // px per hour cell

  return (
    <div>
      <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:20 }}>
        <div style={{ fontWeight:700, fontSize:16 }}>What is on</div>
        <input type="date" value={date} onChange={e=>setDate(e.target.value)}
          style={{ padding:'7px 12px', background:'var(--bg-card)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-primary)', fontSize:13 }}/>
        <button onClick={()=>setDate(dayOf(new Date()))}
          style={{ padding:'7px 14px', background:'var(--bg-card)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-secondary)', cursor:'pointer', fontSize:12, fontWeight:600 }}>
          Today
        </button>
        <button onClick={()=>load(date)}
          style={{ padding:'7px 14px', background:'var(--bg-card)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-secondary)', cursor:'pointer', fontSize:12 }}>
          ↻ Refresh
        </button>
        <div style={{ fontSize:13, color:'var(--text-muted)' }}>
          {new Date(date+'T12:00:00').toDateString()}
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign:'center', padding:40, color:'var(--text-muted)' }}>Loading schedule…</div>
      ) : schedule.length === 0 ? (
        <div style={{ textAlign:'center', padding:40, color:'var(--text-muted)' }}>
          Nothing is on that day.
        </div>
      ) : (
        <div style={{ overflowX:'auto', borderRadius:'var(--radius-lg)', border:'1px solid var(--border)' }}>
          {/* Timeline header */}
          <div style={{ display:'flex', position:'sticky', top:0, zIndex:10, background:'var(--bg-secondary)' }}>
            <div style={{ width:160, minWidth:160, borderRight:'1px solid var(--border)', borderBottom:'1px solid var(--border)', padding:'8px 12px', fontSize:11, fontWeight:700, color:'var(--text-muted)', letterSpacing:1 }}>CHANNEL</div>
            <div style={{ display:'flex', borderBottom:'1px solid var(--border)' }}>
              {hours.map(h => {
                const label = h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h-12} PM`;
                return (
                  <div key={h} ref={h === nowHour ? nowRef : null}
                    style={{ width:CELL_W, minWidth:CELL_W, padding:'8px 8px', fontSize:11, fontWeight:700, color: h === nowHour ? 'var(--accent)' : 'var(--text-muted)', borderRight:'1px solid var(--border)', background: h === nowHour ? 'rgba(99,102,241,0.08)' : 'transparent', letterSpacing:0.5 }}>
                    {label}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Channel rows */}
          {schedule.filter(row => row.programs && row.programs.length > 0).map(row => (
            <div key={row.channel.id} style={{ display:'flex', borderBottom:'1px solid rgba(255,255,255,0.05)' }}
              onMouseEnter={e=>e.currentTarget.style.background='rgba(255,255,255,0.02)'}
              onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
              {/* Channel label */}
              <div style={{ width:160, minWidth:160, borderRight:'1px solid var(--border)', padding:'10px 12px', display:'flex', alignItems:'center', gap:8 }}>
                <span style={{ fontSize:11, fontWeight:700, color:'var(--accent)', minWidth:20 }}>{row.channel.num}</span>
                <span style={{ fontSize:12, fontWeight:600, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{row.channel.name}</span>
              </div>

              {/* Hour cells */}
              <div style={{ display:'flex', flex:1 }}>
                {hours.map(h => {
                  const slotStart = dayStart + h * 3600000;
                  const slotEnd = slotStart + 3600000;
                  const isNowSlot = isToday && nowMs >= slotStart && nowMs < slotEnd;
                  const prog = row.programs.find(p => p.start < slotEnd && p.end > slotStart);
                  return (
                    <div key={h} style={{ width:CELL_W, minWidth:CELL_W, borderRight:'1px solid rgba(255,255,255,0.04)', padding:'6px 8px', background: isNowSlot ? 'rgba(99,102,241,0.1)' : 'transparent', borderLeft: isNowSlot ? '2px solid var(--accent)' : 'none' }}>
                      {prog ? (
                        <div title={prog.title}>
                          <div style={{ fontSize:11, fontWeight:600, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', color: prog.isLive ? '#ef4444' : 'var(--text-primary)' }}>
                            {prog.isLive ? '🔴 ' : ''}{prog.title}
                          </div>
                          <div style={{ fontSize:10, color:'var(--text-muted)', marginTop:2 }}>{fmtTime(prog.start)}</div>
                        </div>
                      ) : (
                        <div style={{ fontSize:11, color:'rgba(255,255,255,0.15)' }}>—</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
