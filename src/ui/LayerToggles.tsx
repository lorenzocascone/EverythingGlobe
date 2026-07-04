import type { GlobeApp } from '../globe/globeApp';
import { appState } from '../state/appState';
import { KIND_LABELS, VEHICLE_KINDS } from '../data/store';
import { KIND_COLORS } from '../globe/icons';
import { useAppVersion, useStoreVersion } from './hooks';

export function LayerToggles({ globe }: { globe: GlobeApp }) {
  useAppVersion();
  useStoreVersion(globe.store);
  const counts = globe.store.counts();
  const { enabledKinds, showEverything } = appState.settings;

  return (
    <div className="layer-bar" role="group" aria-label="Vehicle layers">
      {VEHICLE_KINDS.map((kind) => {
        const on = enabledKinds[kind];
        return (
          <button
            key={kind}
            type="button"
            className={`chip ${on ? 'on' : 'off'}`}
            aria-pressed={on}
            onClick={() => appState.toggleKind(kind)}
            title={`${on ? 'Hide' : 'Show'} ${KIND_LABELS[kind].toLowerCase()}`}
          >
            <span className="dot" style={{ background: on ? KIND_COLORS[kind] : 'transparent', borderColor: KIND_COLORS[kind] }} aria-hidden="true" />
            <span className="chip-label">{KIND_LABELS[kind]}</span>
            <span className="chip-count">{counts[kind].toLocaleString()}</span>
          </button>
        );
      })}
      <button
        type="button"
        className={`chip everything ${showEverything ? 'on' : 'off'}`}
        aria-pressed={showEverything}
        onClick={() => appState.updateSettings({ showEverything: !showEverything })}
        title="Disable decluttering and render every tracked vehicle at all zoom levels"
      >
        <span className="chip-label">Show everything</span>
      </button>
    </div>
  );
}
