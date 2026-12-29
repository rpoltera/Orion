import React, { useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';

function HolidayToggle({ checked, label, detail, disabled, onChange }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16,
      padding: '14px 0', borderBottom: '1px solid var(--border)', cursor: disabled ? 'wait' : 'pointer' }}>
      <span>
        <strong>{label}</strong>
        {detail && <span style={{ display: 'block', marginTop: 4, color: 'var(--text-muted)', fontSize: 12 }}>{detail}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled}
        style={{ width: 20, height: 20, accentColor: 'var(--accent)' }} onChange={event => onChange(event.target.checked)} />
    </label>
  );
}

export default function HolidayCollectionsSettings({ onChange }) {
  const { API } = useApp();
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const endpoint = `${API}/autocollections/holidays`;

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error('Could not load holiday settings.');
      return response.json();
    }).then(setSettings).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [endpoint]);

  const save = async (id, enabled) => {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, enabled }),
      });
      if (!response.ok) throw new Error('Could not save the holiday setting.');
      setSettings(await response.json());
      onChange?.();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: 760, marginBottom: 28 }}>
      {error && <p role="alert" style={{ color: '#f87171' }}>{error}</p>}
      {!settings && !error && <p role="status">Loading holiday settings…</p>}
      {settings && <>
        <HolidayToggle label="Automatic holiday collections" checked={settings.enabled} disabled={saving}
          detail="Keep enabled holidays in Collections and feature them on Home during their scheduled dates."
          onChange={enabled => save('all', enabled)} />
        {settings.holidays.map(holiday => (
          <HolidayToggle key={holiday.id} label={holiday.name} checked={holiday.enabled} disabled={saving}
            detail={`${holiday.window}${holiday.active ? ' · Featured on Home' : ''}`}
            onChange={enabled => save(holiday.id, enabled)} />
        ))}
      </>}
    </div>
  );
}
