import React, { useState, useRef, useCallback } from 'react';
import { Camera, X, Pencil, Check } from 'lucide-react';
import { BrowseGrid, BrowseHead, BrowseTile, counted } from './Browse';

const STORAGE_KEY = (mediaType, name) =>
  `orion_cat_art_${mediaType}_${name.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_]/g, '')}`;

function useArt(mediaType) {
  const [, forceUpdate] = useState(0);

  const getArt = useCallback((name) => {
    try { return localStorage.getItem(STORAGE_KEY(mediaType, name)) || null; }
    catch { return null; }
  }, [mediaType]);

  const setArt = useCallback((name, dataUrl) => {
    try {
      if (dataUrl) localStorage.setItem(STORAGE_KEY(mediaType, name), dataUrl);
      else         localStorage.removeItem(STORAGE_KEY(mediaType, name));
      forceUpdate(n => n + 1);
    } catch (e) {
      alert('Image too large for localStorage. Try a smaller/compressed image.');
    }
  }, [mediaType]);

  return { getArt, setArt };
}

/** One category; while editing, a click chooses its picture instead of opening it. */
function GenreTile({ genre, one, many, editMode, onClick, art, setArt }) {
  const fileRef = useRef(null);
  const choose = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { alert('Please select an image file.'); return; }
    const reader = new FileReader();
    reader.onload = loaded => setArt(genre.name, loaded.target.result);
    reader.readAsDataURL(file);
  };
  return (
    <div className="browse-tile-frame">
      <BrowseTile name={genre.name} picture={art || genre.backdrop} count={counted(genre.showCount || genre.mediaIds?.length, one, many)}
        onClick={() => (editMode ? fileRef.current?.click() : onClick(genre))} />
      {editMode && <span className="browse-tile-frame__edit"><Camera size={20} /> {art ? 'Replace picture' : 'Choose picture'}</span>}
      {editMode && art && <button type="button" className="browse-tile-frame__remove" aria-label={`Remove the picture of ${genre.name}`} onClick={() => setArt(genre.name, null)}><X size={12} /></button>}
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={choose} />
    </div>
  );
}

export default function GenreCategoryGrid({ genres, mediaType, one, many, onSelect, isAdmin }) {
  const [editMode, setEditMode] = useState(false);
  const { getArt, setArt } = useArt(mediaType);
  if (!genres.length) return (
    <div className="empty-state">
      <div className="empty-state-icon">🏷</div>
      <h3>No categories yet</h3>
      {isAdmin && <p>Go to <strong>Auto Collections</strong> and click <strong>Run Now</strong> to build them from your library.</p>}
    </div>
  );
  return (
    <>
      <BrowseHead name="Categories" count={editMode ? 'Click a category to choose its picture' : counted(genres.length, 'category', 'categories')}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditMode(on => !on)}>
          {editMode ? <><Check size={13} /> Done</> : <><Pencil size={13} /> Customize Art</>}
        </button>
      </BrowseHead>
      <BrowseGrid>
        {genres.map(genre => <GenreTile key={genre.id} genre={genre} one={one} many={many} editMode={editMode} onClick={onSelect} art={getArt(genre.name)} setArt={setArt} />)}
      </BrowseGrid>
    </>
  );
}
