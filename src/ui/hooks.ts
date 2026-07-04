import { useSyncExternalStore } from 'react';
import { appState } from '../state/appState';
import type { VehicleStore } from '../data/store';

/** Re-render on any app-state change (settings, selection, provider status). */
export function useAppVersion(): number {
  return useSyncExternalStore(appState.subscribe, appState.getVersion);
}

/** Re-render on (throttled) vehicle-store changes. */
export function useStoreVersion(store: VehicleStore): number {
  return useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.version,
  );
}
