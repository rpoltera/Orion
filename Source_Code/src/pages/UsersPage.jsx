import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import Notice from '../components/Notice';
import sendJson from '../utils/sendJson';
import AccessPicker, { accessInWords, LIVE_KINDS } from '../components/AccessPicker';
import PlayerAddress from '../components/PlayerAddress';
import PasswordReset from '../components/PasswordReset';
import PasswordSettings from '../components/PasswordSettings';
import LetterSettings from '../components/LetterSettings';
import DownloadRules from '../components/DownloadRules';
import WatchTimes from '../components/WatchTimes';
import NowWatching from '../components/NowWatching';
import InvitePeople from '../components/InvitePeople';
import { Plus, Mail, Trash2, Edit2, Shield, User, Users, X, ChevronDown, ChevronRight } from 'lucide-react';

const AVATARS = ['👑','👤','🧑','👩','👦','👧','🧒','🎮','🎬','🎵','🌟','🚀','🦁','🐯','🦊','🐧'];
const GROUP_COLORS = ['#0063e5','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899','#06b6d4','#84cc16'];

const EMPTY_USER = { name:'', password:'', role:'user', avatar:'👤', watches:'all' };
const KID_RATING = 'TV-PG';                   // where a kid starts; PG and below, too
const EMPTY_GROUP = { name:'', color:'#0063e5' };
const NO_NOTICE = { text:'', failed:false };
const SIDES = 'clamp(12px, 4vw, 48px)';      // room beside the page, less on a phone

/** initialTab: one of the tabs below, or invite for the invitation form. */
export default function UsersPage({ initialTab = 'users' }) {
  const { library, customLibraries, iptvChannels, currentUser } = useApp();
  const [channels, setChannels] = useState([]);
  const [users, setUsers]       = useState([]);
  const [groups, setGroups]     = useState([]);
  const [collections, setCollections] = useState([]);
  const [tab, setTab]           = useState(initialTab === 'invite' ? 'users' : initialTab);
  const [editUser, setEditUser] = useState(null);    // user being edited
  const [editGroup, setEditGroup] = useState(null);
  const [showNewUser, setShowNewUser] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [inviting, setInviting] = useState(initialTab === 'invite');
  const [assignTarget, setAssignTarget] = useState(null); // { type: 'user'|'group', id }
  const [newUser, setNewUser]   = useState(EMPTY_USER);
  const [newGroup, setNewGroup] = useState(EMPTY_GROUP);
  const [notice, setNotice]     = useState(NO_NOTICE);
  const [busy, setBusy]         = useState(false);

  const latest = useRef({ users: [], groups: [] });       // what Orion holds now, for clicks that wait their turn
  const queue  = useRef(Promise.resolve());

  const fetchAll = useCallback(async () => {
    const [u, g] = await Promise.all([sendJson('/users', 'GET'), sendJson('/groups', 'GET')]);
    latest.current = { users: u.users || [], groups: g.groups || [] };
    setUsers(latest.current.users);
    setGroups(latest.current.groups);
  }, []);

  useEffect(() => {
    fetchAll().catch(error => setNotice({ text:error.message, failed:true }));
    sendJson('/sf/channels?light=1', 'GET').then(list => setChannels(Array.isArray(list) ? list : [])).catch(() => {});
    sendJson('/collections?slim=1', 'GET').then(c => setCollections(c.collections || [])).catch(() => {});
  }, [fetchAll]);

  const closeNotice = useCallback(() => setNotice(NO_NOTICE), []);

  /**
   * Every change goes through here, one after the other, so each one ends in either a result or a reason and no click is lost.
   * `body` may be a function: it is asked when its turn comes, with the change before it already in. Answers whether it worked.
   */
  const change = (path, method, body, done = '') => {
    const run = async () => {
      setBusy(true);
      setNotice(NO_NOTICE);
      try {
        await sendJson(path, method, typeof body === 'function' ? body() : body);
        await fetchAll();
        setNotice({ text:done, failed:false });
        return true;
      } catch (error) {
        setNotice({ text:error.message, failed:true });
        return false;
      } finally { setBusy(false); }
    };
    queue.current = queue.current.then(run);
    return queue.current;
  };

  const createUser = async event => {
    event.preventDefault();
    const name = newUser.name.trim();
    if (!name || !newUser.password) { setNotice({ text:'Enter a name and a password.', failed:true }); return; }
    const { watches, role, ...details } = newUser;
    const kid = role === 'kid';
    Object.assign(details, { role: kid ? 'user' : role, kid });
    const all = watches === 'all';
    if (!await change('/users', 'POST', { ...details, name, mediaAccess: all ? { all } : { all, liveTv: 'chosen' } }, `User ${name} created. ${all || details.role === 'admin' ? 'They can watch everything.' : 'They see nothing until you choose it under Manage Access.'}`)) return;
    setNewUser(EMPTY_USER);
    setShowNewUser(false);
  };

  const createGroup = async event => {
    event.preventDefault();
    const name = newGroup.name.trim();
    if (!name) { setNotice({ text:'Enter a name for the group.', failed:true }); return; }
    if (!await change('/groups', 'POST', { ...newGroup, name }, `Group ${name} created.`)) return;
    setNewGroup(EMPTY_GROUP);
    setShowNewGroup(false);
  };

  const remove = (kind, { id, name }) => {
    if (window.confirm(`Delete ${name}?`)) change(`/${kind}/${id}`, 'DELETE', {}, `${name} deleted.`);
  };

  const switched = (list = [], id) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
  const listOf = type => (type === 'user' ? 'users' : 'groups');

  const changeAccess = ({ type, id }, access) => change(`/${listOf(type)}/${id}/access`, 'PUT', access);

  const toggleAccess = (target, section, itemId) => changeAccess(target, () => {
    const now = latest.current[listOf(target.type)].find(({ id }) => id === target.id);
    return { ...(LIVE_KINDS.includes(section) && { liveTv: 'chosen' }), [section]: switched(now?.mediaAccess?.[section], itemId) };
  });

  const addUserToGroup = ({ id }, groupId) => change(`/users/${id}`, 'PUT', () => (
    { groupIds: switched(latest.current.users.find(user => user.id === id)?.groupIds, groupId) }));

  // Media sections for assignment
  const SECTIONS = [
    { id:'movies',   label:'Movies',   items: library.movies || [] },
    { id:'tvShows',  label:'TV Shows', items: library.tvShows || [] },
    { id:'music',    label:'Music',    items: library.music || [] },
    { id:'musicVideos', label:'Music Videos', items: library.musicVideos || [] },
    { id:'collections', label:'Collections', items: collections },
    { id:'customLibraries', label:'Custom Libraries', items: (customLibraries || []).map(lib => ({ ...lib, title: lib.name })) },
    { id:'liveChannels', label:'My Channels', items: channels.map(ch => ({ id: ch.id, title: `${ch.num || ''} ${ch.name}`.trim(), thumbnail: ch.logoUrl })) },
    { id:'iptvChannels', label:'IPTV', items: (iptvChannels || []).map(ch => ({ id: ch.id, title: ch.name, thumbnail: ch.logo })) },
  ];

  const assignTargetObj = assignTarget && (assignTarget.type === 'user' ? users : groups).find(({ id }) => id === assignTarget.id);

  return (
    <div className="page">
      <Notice notice={notice} onClose={closeNotice} />
      <div className="page-header">
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div>
            <div className="page-title">👥 User Management</div>
            <div className="page-subtitle">{users.length} users · {groups.length} groups</div>
          </div>
        </div>
      </div>

      {/* Tab bar */}
      <div style={{ display:'flex', flexWrap:'wrap', gap:4, padding:`0 ${SIDES} 24px` }}>
        {[{id:'users',label:'👤 Users'},{id:'groups',label:'👥 Groups'},{id:'assign',label:'🔐 Assign Media'},{id:'now',label:'▶ Now watching'},{id:'times',label:'🌙 Bedtimes & limits'},{id:'passwords',label:'🔑 Passwords'},{id:'letter',label:'📰 Weekly email'},{id:'downloads',label:'⬇ Downloads'}].map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            padding:'9px 18px', borderRadius:'var(--radius)', border:'none', cursor:'pointer', fontSize:13, fontWeight:600,
            background: tab===t.id ? 'var(--tag-bg)' : 'transparent',
            color: tab===t.id ? 'var(--accent)' : 'var(--text-secondary)',
          }}>{t.label}</button>
        ))}
      </div>

      <div style={{ padding:`0 ${SIDES} 48px` }}>

        {/* ── USERS TAB ── */}
        {tab === 'users' && (
          <div>
            <PlayerAddress />
            {inviting ? <InvitePeople onClose={() => { setInviting(false); fetchAll().catch(() => {}); }} /> : (
              <button className="btn btn-primary btn-sm" onClick={() => setInviting(true)} style={{ marginBottom:20, marginRight:10 }}>
                <Mail size={14} /> Invite somebody
              </button>
            )}
            {/* New user form */}
            {showNewUser ? (
              <form onSubmit={createUser} style={{ background:'var(--bg-card)', border:'1px solid var(--border-accent)', borderRadius:'var(--radius-lg)', padding:20, marginBottom:20 }}>
                <div style={{ fontSize:14, fontWeight:700, marginBottom:14 }}>New User</div>
                {/* Avatar picker */}
                <div style={{ display:'flex', flexWrap:'wrap', gap:8, marginBottom:14 }}>
                  {AVATARS.map(a => (
                    <button key={a} type="button" onClick={() => setNewUser(u=>({...u,avatar:a}))}
                      style={{ width:40, height:40, fontSize:20, background: newUser.avatar===a ? 'var(--tag-bg)' : 'var(--bg-tertiary)', border:`2px solid ${newUser.avatar===a?'var(--accent)':'transparent'}`, borderRadius:8, cursor:'pointer' }}>
                      {a}
                    </button>
                  ))}
                </div>
                <div style={{ display:'flex', gap:10, flexWrap:'wrap', marginBottom:10 }}>
                  <input placeholder="Name" value={newUser.name} onChange={e=>setNewUser(u=>({...u,name:e.target.value}))}
                    style={{ flex:1, minWidth:140, padding:'8px 12px', background:'var(--bg-tertiary)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-primary)', fontSize:13, outline:'none' }} />
                  <input placeholder="Password" type="password" value={newUser.password} onChange={e=>setNewUser(u=>({...u,password:e.target.value}))}
                    style={{ flex:1, minWidth:140, padding:'8px 12px', background:'var(--bg-tertiary)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-primary)', fontSize:13, outline:'none' }} />
                  <input placeholder="Email" type="email" value={newUser.email||''} onChange={e=>setNewUser(u=>({...u,email:e.target.value.trim()}))}
                    style={{ flex:1, minWidth:180, padding:'8px 12px', background:'var(--bg-tertiary)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-primary)', fontSize:13, outline:'none' }} />
                  <input placeholder="Mobile number" type="tel" value={newUser.phone||''} onChange={e=>setNewUser(u=>({...u,phone:e.target.value}))}
                    style={{ flex:1, minWidth:140, padding:'8px 12px', background:'var(--bg-tertiary)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-primary)', fontSize:13, outline:'none' }} />
                  <select value={newUser.role} onChange={e=>{ const role = e.target.value; setNewUser(u=>({ ...u, role, ...(role === 'kid' && { maxRating: u.maxRating || KID_RATING, avatar: '🧒' }) })); }} className="select-input">
                    <option value="user">User</option>
                    <option value="kid">Kid</option>
                    <option value="admin">Admin</option>
                  </select>
                  {newUser.role !== 'admin' && (
                    <select aria-label="What they can watch" value={newUser.watches} onChange={e=>setNewUser(u=>({...u,watches:e.target.value}))} className="select-input">
                      <option value="all">Can watch everything</option>
                      <option value="chosen">Only what I choose</option>
                    </select>
                  )}
                  <select value={newUser.maxRating||''} onChange={e=>setNewUser(u=>({...u,maxRating:e.target.value||null}))}
                    style={{ padding:'8px 12px', background:'var(--bg-tertiary)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-primary)', fontSize:13 }}>
                    <option value="">No rating restriction</option>
                    {['G','TV-G','TV-Y','TV-Y7','PG','TV-PG','PG-13','TV-14','R','TV-MA','NC-17'].map(r => (
                      <option key={r} value={r}>Max: {r}</option>
                    ))}
                  </select>
                </div>
                <div style={{ display:'flex', gap:8 }}>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Creating…' : 'Create User'}</button>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={() => { setShowNewUser(false); closeNotice(); }}>Cancel</button>
                </div>
              </form>
            ) : (
              <button className="btn btn-secondary btn-sm" onClick={() => { setShowNewUser(true); closeNotice(); }} style={{ marginBottom:20 }}>
                <Plus size={14} /> New User
              </button>
            )}

            {/* User list */}
            <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
              {users.map(user => (
                <div key={user.id} style={{ background:'var(--bg-card)', border:'1px solid var(--border)', borderRadius:'var(--radius-lg)', padding:'16px 20px', display:'flex', flexWrap:'wrap', alignItems:'center', gap:16 }}>
                  {/* Avatar */}
                  <div style={{ width:52, height:52, borderRadius:'50%', background:'linear-gradient(135deg,#1a1a3e,#2d1b69)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:24, flexShrink:0 }}>
                    {user.avatar||'👤'}
                  </div>
                  {/* Info */}
                  <div style={{ flex:1 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:4 }}>
                      <span style={{ fontWeight:700, fontSize:15 }}>{user.name}</span>
                      {user.role === 'admin' && <span style={{ fontSize:10, fontWeight:700, color:'#f59e0b', background:'rgba(245,158,11,0.15)', padding:'2px 7px', borderRadius:10, border:'1px solid rgba(245,158,11,0.3)' }}>ADMIN</span>}
                      {user.role !== 'admin' && (
                        <label style={{ display:'flex', alignItems:'center', gap:5, fontSize:12, color:'var(--text-secondary)', cursor:'pointer' }}>
                          <input type="checkbox" checked={Boolean(user.kid)} onChange={e => change(`/users/${user.id}`, 'PUT', { kid: e.target.checked })} /> Kid
                        </label>
                      )}
                    </div>
                    <div style={{ fontSize:12, color:'var(--text-muted)', display:'flex', gap:12 }}>
                      {user.role !== 'admin' && (
                        <span>Can watch: {accessInWords(user.mediaAccess)}{(user.groupIds||[]).length > 0 && !user.mediaAccess?.all && ', and what their groups can'}</span>
                      )}
                      {user.maxRating && (
                        <span style={{ color: '#f59e0b' }}>🔞 Max rating: {user.maxRating}</span>
                      )}
                      {(user.groupIds||[]).length > 0 && (
                        <span>Groups: {(user.groupIds||[]).map(gid => groups.find(g=>g.id===gid)?.name).filter(Boolean).join(', ')}</span>
                      )}
                    </div>
                  </div>
                  {/* Max Rating */}
                  <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                    <span style={{ fontSize:12, color:'var(--text-muted)', whiteSpace:'nowrap' }}>Max Rating:</span>
                    <select value={user.maxRating||''} onChange={e => change(`/users/${user.id}`, 'PUT', { maxRating: e.target.value || null })} style={{ padding:'4px 8px', background:'var(--bg-tertiary)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-primary)', fontSize:12 }}>
                      <option value="">No restriction</option>
                      {['G','TV-G','TV-Y','TV-Y7','PG','TV-PG','PG-13','TV-14','R','TV-MA','NC-17'].map(r => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                  {/* Groups */}
                  <div style={{ display:'flex', gap:6, flexWrap:'wrap', maxWidth:200 }}>
                    {groups.map(g => (
                      <button key={g.id} onClick={() => addUserToGroup(user, g.id)}
                        style={{ padding:'3px 10px', borderRadius:12, fontSize:11, fontWeight:600, cursor:'pointer', border:'1px solid', borderColor: (user.groupIds||[]).includes(g.id) ? g.color : 'var(--border)', background: (user.groupIds||[]).includes(g.id) ? g.color+'22' : 'transparent', color: (user.groupIds||[]).includes(g.id) ? g.color : 'var(--text-muted)' }}>
                        {g.name}
                      </button>
                    ))}
                  </div>
                  {/* Actions */}
                  <div style={{ display:'flex', flexWrap:'wrap', gap:8 }}>
                    <button className="btn btn-secondary btn-sm" onClick={() => { setEditUser(editUser === user.id ? null : user.id); closeNotice(); }}>
                      <Edit2 size={13} /> Contact and password
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => { setAssignTarget({type:'user',id:user.id}); setTab('assign'); }}>
                      <Shield size={13} /> Manage Access
                    </button>
                    {user.id !== 'admin' && (
                      <button aria-label={`Delete ${user.name}`} onClick={() => remove('users', user)} style={{ background:'none', border:'none', color:'var(--text-muted)', cursor:'pointer', padding:4 }}>
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                  {editUser === user.id && (
                    <PasswordReset user={user} own={user.id === currentUser?.id} onClose={() => setEditUser(null)}
                      onDone={text => { setEditUser(null); fetchAll().catch(() => {}); setNotice({ text, failed:false }); }} />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'passwords' && <PasswordSettings />}
        {tab === 'letter' && <LetterSettings />}
        {tab === 'downloads' && <DownloadRules />}
        {tab === 'now' && <NowWatching />}
        {tab === 'times' && <WatchTimes users={users} />}

        {/* ── GROUPS TAB ── */}
        {tab === 'groups' && (
          <div>
            {showNewGroup ? (
              <form onSubmit={createGroup} style={{ background:'var(--bg-card)', border:'1px solid var(--border-accent)', borderRadius:'var(--radius-lg)', padding:20, marginBottom:20 }}>
                <div style={{ fontSize:14, fontWeight:700, marginBottom:14 }}>New Group</div>
                <div style={{ display:'flex', gap:10, marginBottom:12 }}>
                  <input placeholder="Group name (e.g. Kids, Adults, Family)" value={newGroup.name} onChange={e=>setNewGroup(g=>({...g,name:e.target.value}))}
                    style={{ flex:1, padding:'8px 12px', background:'var(--bg-tertiary)', border:'1px solid var(--border)', borderRadius:'var(--radius)', color:'var(--text-primary)', fontSize:13, outline:'none' }} />
                </div>
                <div style={{ display:'flex', gap:8, marginBottom:14 }}>
                  {GROUP_COLORS.map(c => (
                    <button key={c} type="button" aria-label={`Color ${c}`} onClick={() => setNewGroup(g=>({...g,color:c}))}
                      style={{ width:28, height:28, borderRadius:'50%', background:c, border:`3px solid ${newGroup.color===c?'white':'transparent'}`, cursor:'pointer' }} />
                  ))}
                </div>
                <div style={{ display:'flex', gap:8 }}>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Creating…' : 'Create Group'}</button>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={() => { setShowNewGroup(false); closeNotice(); }}>Cancel</button>
                </div>
              </form>
            ) : (
              <button className="btn btn-secondary btn-sm" onClick={() => setShowNewGroup(true)} style={{ marginBottom:20 }}>
                <Plus size={14} /> New Group
              </button>
            )}

            <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
              {groups.map(g => (
                <div key={g.id} style={{ background:'var(--bg-card)', border:`1px solid ${g.color}44`, borderLeft:`4px solid ${g.color}`, borderRadius:'var(--radius-lg)', padding:'16px 20px', display:'flex', flexWrap:'wrap', alignItems:'center', gap:16 }}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontWeight:700, fontSize:15, marginBottom:4 }}>{g.name}</div>
                    <div style={{ fontSize:12, color:'var(--text-muted)' }}>
                      Can watch: {accessInWords(g.mediaAccess)}
                      {' · '}{users.filter(u=>(u.groupIds||[]).includes(g.id)).length} members
                    </div>
                  </div>
                  <div style={{ display:'flex', gap:8 }}>
                    <button className="btn btn-secondary btn-sm" onClick={() => { setAssignTarget({type:'group',id:g.id}); setTab('assign'); }}>
                      <Shield size={13} /> Manage Access
                    </button>
                    <button aria-label={`Delete ${g.name}`} onClick={() => remove('groups', g)} style={{ background:'none', border:'none', color:'var(--text-muted)', cursor:'pointer', padding:4 }}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
              {groups.length === 0 && <div style={{ color:'var(--text-muted)', fontSize:13 }}>No groups yet. Create groups like "Kids", "Adults", "Family" to assign media in bulk.</div>}
            </div>
          </div>
        )}

        {/* ── ASSIGN MEDIA TAB ── */}
        {tab === 'assign' && (
          <div>
            {/* Target selector */}
            <div style={{ marginBottom:20 }}>
              <div style={{ fontSize:13, fontWeight:700, color:'var(--text-muted)', marginBottom:10, letterSpacing:1, textTransform:'uppercase' }}>Assign media to</div>
              <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                {users.filter(u=>u.role!=='admin').map(u => (
                  <button key={u.id} onClick={() => setAssignTarget({type:'user',id:u.id})}
                    style={{ padding:'8px 14px', borderRadius:'var(--radius)', border:`1px solid ${assignTarget?.id===u.id?'var(--accent)':'var(--border)'}`, background: assignTarget?.id===u.id?'var(--tag-bg)':'transparent', color: assignTarget?.id===u.id?'var(--accent)':'var(--text-secondary)', cursor:'pointer', fontSize:13, display:'flex', alignItems:'center', gap:6 }}>
                    {u.avatar} {u.name}
                  </button>
                ))}
                {groups.map(g => (
                  <button key={g.id} onClick={() => setAssignTarget({type:'group',id:g.id})}
                    style={{ padding:'8px 14px', borderRadius:'var(--radius)', border:`1px solid ${assignTarget?.id===g.id?g.color:'var(--border)'}`, background: assignTarget?.id===g.id?g.color+'22':'transparent', color: assignTarget?.id===g.id?g.color:'var(--text-secondary)', cursor:'pointer', fontSize:13, display:'flex', alignItems:'center', gap:6 }}>
                    👥 {g.name}
                  </button>
                ))}
              </div>
            </div>

            {assignTargetObj && (
              <AccessPicker key={assignTarget.id} access={assignTargetObj.mediaAccess} sections={SECTIONS}
                onChange={access => changeAccess(assignTarget, access)} onToggle={(section, id) => toggleAccess(assignTarget, section, id)} />
            )}
            {!assignTargetObj && (
              <div style={{ color:'var(--text-muted)', fontSize:13 }}>Select a user or group above to manage their media access.</div>
            )}
          </div>
        )}

      </div>
    </div>
  );
}
