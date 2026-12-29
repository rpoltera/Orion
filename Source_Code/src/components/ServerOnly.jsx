import React from 'react';
import LeaveKid from './LeaveKid';
import { playerOrigin } from '../utils/site';

/** What a user who is not an admin sees at the server's address: the way to the player. */
export default function ServerOnly({ onLeave }) {
  const { search, hash } = window.location;           // an invitation to watch together goes along
  return (
    <div className="empty-state" role="alert" style={{ minHeight: '100vh' }}>
      <div className="empty-state-icon">🔒</div>
      <h3>Access denied</h3>
      <p>The server is for admins only. Your movies and shows are in the player.</p>
      <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
        <a className="btn btn-primary" href={`${playerOrigin()}/${search}${hash}`}>Open the player</a>
        <LeaveKid className="btn btn-secondary" onLeave={onLeave} />
      </div>
    </div>
  );
}
