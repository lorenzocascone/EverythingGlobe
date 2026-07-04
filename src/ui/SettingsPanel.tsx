import { useState } from 'react';
import { appState } from '../state/appState';

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const s = appState.settings;
  const [aisKey, setAisKey] = useState(s.aisKey);
  const [clientId, setClientId] = useState(s.openskyClientId);
  const [clientSecret, setClientSecret] = useState(s.openskyClientSecret);
  const [demoMode, setDemoMode] = useState(s.demoMode);

  const save = () => {
    appState.updateSettings({
      aisKey: aisKey.trim(),
      openskyClientId: clientId.trim(),
      openskyClientSecret: clientSecret.trim(),
      demoMode,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="info-header">
          <h2 id="settings-title">Settings</h2>
          <button type="button" className="icon-btn" aria-label="Close settings" onClick={onClose}>
            ✕
          </button>
        </div>

        <section>
          <h3>Ships — aisstream.io</h3>
          <p className="hint">
            Live ship positions need a free API key from{' '}
            <a href="https://aisstream.io" target="_blank" rel="noreferrer">
              aisstream.io
            </a>
            . Stored only in this browser.
          </p>
          <label>
            API key
            <input
              type="password"
              autoComplete="off"
              value={aisKey}
              onChange={(e) => setAisKey(e.target.value)}
              placeholder="Paste your aisstream.io key"
            />
          </label>
        </section>

        <section>
          <h3>Aircraft — OpenSky (optional)</h3>
          <p className="hint">
            Anonymous global refresh is every 5 minutes. Add free{' '}
            <a href="https://opensky-network.org" target="_blank" rel="noreferrer">
              OpenSky
            </a>{' '}
            API client credentials for 90-second refresh.
          </p>
          <label>
            Client ID
            <input type="text" autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </label>
          <label>
            Client secret
            <input
              type="password"
              autoComplete="off"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
            />
          </label>
        </section>

        <section>
          <h3>Data</h3>
          <label className="row">
            <input type="checkbox" checked={demoMode} onChange={(e) => setDemoMode(e.target.checked)} />
            Demo mode (synthetic vehicles, no network needed)
          </label>
        </section>

        <div className="info-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
