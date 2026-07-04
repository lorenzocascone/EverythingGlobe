import { useEffect, useRef, useState } from 'react';
import type { GlobeApp } from '../globe/globeApp';
import type { Vehicle } from '../data/types';
import { appState } from '../state/appState';
import { KIND_LABELS } from '../data/store';
import { KIND_COLORS } from '../globe/icons';

export function SearchBar({ globe }: { globe: GlobeApp }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Vehicle[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    const t = window.setTimeout(() => {
      setResults(globe.store.search(query, 10, appState.settings.enabledKinds));
      setActive(0);
    }, 120);
    return () => window.clearTimeout(t);
  }, [query, globe]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDocClick);
    return () => document.removeEventListener('pointerdown', onDocClick);
  }, []);

  const choose = (v: Vehicle) => {
    appState.select(v.id);
    globe.flyToVehicle(v.id);
    setOpen(false);
    setQuery('');
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && results[active]) {
      choose(results[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  return (
    <div className="search" ref={rootRef} role="search">
      <svg className="search-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path
          fill="currentColor"
          d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14"
        />
      </svg>
      <input
        type="search"
        placeholder="Search callsign, ship, satellite…"
        aria-label="Search vehicles"
        aria-expanded={open && results.length > 0}
        role="combobox"
        aria-controls="search-results"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {open && results.length > 0 && (
        <ul className="search-results" id="search-results" role="listbox" aria-label="Search results">
          {results.map((v, i) => (
            <li key={v.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                className={i === active ? 'active' : ''}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(v)}
              >
                <span className="dot" style={{ background: KIND_COLORS[v.kind] }} aria-hidden="true" />
                <span className="name">{v.name}</span>
                <span className="kind">{KIND_LABELS[v.kind]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && query.trim() && results.length === 0 && (
        <div className="search-results search-empty" role="status">
          No matches among tracked vehicles
        </div>
      )}
    </div>
  );
}
