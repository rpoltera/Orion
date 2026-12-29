import React, { useEffect, useRef, useState } from 'react';
import { freeNumbers, holderOf } from '../utils/channelNumbers';
import { Check, FIELD, HELP } from './LineupParts';

/** A channel's number: the next available one, one from the list of free ones, or typed. channels: null until they are known. own: the id of the channel being changed. */
export default function ChannelNumber({ value, channels, own, onChange }) {
  const [isFollowing, setIsFollowing] = useState(!own);       // a new channel keeps the next available number until another is wanted
  const typed = useRef(null);
  const free = channels ? freeNumbers(channels) : [], next = free[0], holder = channels && value && holderOf(channels, value, own);
  const follows = isFollowing && !own && next !== undefined && Number(value) !== next;
  useEffect(() => { if (follows) onChange(next); });
  const choose = number => { setIsFollowing(false); onChange(number); };
  const toggle = isOn => {
    setIsFollowing(isOn);
    if (isOn) onChange(next); else typed.current?.select();
  };
  return (
    <>
      {channels && <Check label={`Next available (${next})`} checked={isFollowing && Number(value) === next} onChange={toggle} />}
      {channels && (
        <select aria-label="Available channel numbers" value={free.includes(Number(value)) ? value : ''} onChange={event => event.target.value && choose(Number(event.target.value))} style={{ ...FIELD, width: 132 }}>
          <option value="">Available…</option>
          {free.map(number => <option key={number} value={number}>{number}</option>)}
        </select>
      )}
      <input ref={typed} aria-label="Channel number" placeholder="Number" title="Or type a number" inputMode="numeric" value={value}
        onChange={event => choose(event.target.value.replace(/\D/g, ''))} style={{ ...FIELD, width: 84, ...(holder && { borderColor: '#ef4444' }) }} />
      {holder && <span role="alert" style={{ ...HELP, color: '#f87171' }}>{value} is taken by {holder.name}.</span>}
    </>
  );
}
