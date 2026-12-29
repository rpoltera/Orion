import React, { useEffect, useState } from 'react';
import { Home, Film, Tv, Radio, Menu } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

const PHONE = '(max-width: 760px), (pointer: coarse) and (max-height: 500px)';
const PLACES = [
  { id: 'home', name: 'Home', Icon: Home },
  { id: 'movies', name: 'Movies', Icon: Film, needs: 'movies' },
  { id: 'tvshows', name: 'TV Shows', Icon: Tv, needs: 'tvShows' },
  { id: 'guide', name: 'Live TV', Icon: Radio },
];

/** The bar at the bottom of a phone: the main pages, and the side menu under More. Hidden on wider screens, see phone.css. */
export default function PhoneBar({ menuOpen, onMenu }) {
  const { activeSection, setActiveSection, library, search } = useApp();
  const places = PLACES.filter(place => !place.needs || library[place.needs]?.length);
  const elsewhere = !places.some(place => place.id === activeSection);
  const go = id => { search(''); setActiveSection(id); onMenu(false); };
  return (
    <nav className="phone-bar" aria-label="Main pages">
      {places.map(({ id, name, Icon }) => (
        <button key={id} type="button" aria-current={!menuOpen && activeSection === id ? 'page' : undefined} onClick={() => go(id)}>
          <Icon size={22} /><span>{name}</span>
        </button>
      ))}
      <button type="button" aria-expanded={menuOpen} aria-current={menuOpen || elsewhere ? 'page' : undefined} onClick={() => onMenu(!menuOpen)}>
        <Menu size={22} /><span>More</span>
      </button>
    </nav>
  );
}

/** Whether the side menu is open. Going to another page closes it on a phone, where it covers the page. */
export function useSideMenu(page) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (window.matchMedia(PHONE).matches) setOpen(false); }, [page]);
  return [open, setOpen];
}
