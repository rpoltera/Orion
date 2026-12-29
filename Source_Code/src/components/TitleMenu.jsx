import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, Play, Shuffle } from 'lucide-react';
import './TitleMenu.css';

const Menu = createContext(() => ({}));
const EDGE = 8;

function MenuBox({ x, y, title, choices, onClose }) {
  const box = useRef(null);
  const [place, setPlace] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const { width, height } = box.current.getBoundingClientRect();
    setPlace({ left: Math.max(EDGE, Math.min(x, window.innerWidth - width - EDGE)), top: Math.max(EDGE, Math.min(y, window.innerHeight - height - EDGE)) });
    box.current.querySelector('button').focus({ preventScroll: true });
  }, [x, y]);
  useEffect(() => {
    const outside = event => { if (!box.current?.contains(event.target)) onClose(); };
    const onKey = event => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); return; }
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...box.current.querySelectorAll('button')], at = buttons.indexOf(document.activeElement);
      buttons[(at + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length].focus();
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  return (
    <div ref={box} className="title-menu" role="menu" aria-label={title} style={place} onContextMenu={event => event.preventDefault()}>
      <div className="title-menu__name">{title}</div>
      {choices.map(({ label, icon: Icon, run }) => (
        <button key={label} type="button" role="menuitem" onClick={() => { onClose(); run(); }}><Icon size={15} /> {label}</button>
      ))}
    </div>
  );
}

/** One right-click menu for the whole page. */
export function TitleMenuProvider({ children }) {
  const [menu, setMenu] = useState(null);
  const close = useCallback(() => setMenu(null), []);
  const open = useMemo(() => ({ title, playLabel = 'Play', onPlay, onShuffle, onOpen }) => ({
    onContextMenu: event => {
      event.preventDefault();
      event.stopPropagation();
      setMenu({ x: event.clientX, y: event.clientY, title, choices: [
        onPlay && { label: playLabel, icon: Play, run: onPlay },
        onShuffle && { label: 'Shuffle', icon: Shuffle, run: onShuffle },
        onOpen && { label: 'See details', icon: Info, run: onOpen },
      ].filter(Boolean) });
    },
  }), []);
  return (
    <Menu.Provider value={open}>
      {children}
      {menu && createPortal(<MenuBox key={`${menu.x},${menu.y}`} {...menu} onClose={close} />, document.body)}
    </Menu.Provider>
  );
}

/** titleMenu({ title, playLabel, onPlay, onShuffle, onOpen }): what makes an element open the menu on a right click, or a long press. */
export const useTitleMenu = () => useContext(Menu);
