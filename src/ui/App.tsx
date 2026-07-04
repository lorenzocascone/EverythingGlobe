import { useState } from 'react';
import type { GlobeApp } from '../globe/globeApp';
import { SearchBar } from './SearchBar';
import { LayerToggles } from './LayerToggles';
import { InfoPanel } from './InfoPanel';
import { SettingsPanel } from './SettingsPanel';
import { StatusBar } from './StatusBar';
import { appState } from '../state/appState';
import { useAppVersion } from './hooks';

export function App({ globe }: { globe: GlobeApp }) {
  useAppVersion();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { demoMode } = appState.settings;

  const statuses = [...appState.statuses.values()];
  const liveSources = statuses.filter((s) => s.state !== 'disabled');
  const allFailed =
    !demoMode && liveSources.length > 0 && liveSources.every((s) => s.state === 'error');

  return (
    <>
      <header className="top-bar">
        <div className="brand" aria-hidden="true">
          <span className="brand-globe">🌐</span>
          <span className="brand-name">EverythingGlobe</span>
        </div>
        <SearchBar globe={globe} />
        <div className="top-actions">
          {demoMode && <span className="demo-badge">Demo data</span>}
          <button
            type="button"
            className="icon-btn"
            aria-label="Open settings"
            onClick={() => setSettingsOpen(true)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                fill="currentColor"
                d="M19.14 12.94a7.5 7.5 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.3 7.3 0 0 0-1.62-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.5.5 0 0 0-.61.22L2.65 8.84a.5.5 0 0 0 .12.64l2.03 1.58a7.5 7.5 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.13.22.39.31.61.22l2.39-.96c.49.38 1.03.7 1.62.94l.36 2.54c.04.24.25.42.5.42h3.84c.25 0 .46-.18.5-.42l.36-2.54a7.3 7.3 0 0 0 1.62-.94l2.39.96c.22.09.48 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"
              />
            </svg>
          </button>
        </div>
      </header>

      {allFailed && (
        <div className="banner" role="alert">
          <span>All live data sources are unreachable.</span>
          <button type="button" onClick={() => appState.updateSettings({ demoMode: true })}>
            Switch to demo data
          </button>
        </div>
      )}

      <InfoPanel globe={globe} />

      <footer className="bottom-bar">
        <LayerToggles globe={globe} />
        <StatusBar />
      </footer>

      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
    </>
  );
}
