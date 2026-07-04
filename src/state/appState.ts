import type { ProviderStatus, VehicleKind } from '../data/types';

export interface Settings {
  aisKey: string;
  openskyClientId: string;
  openskyClientSecret: string;
  demoMode: boolean;
  /** Disables density thinning: render every vehicle at every zoom. */
  showEverything: boolean;
  enabledKinds: Record<VehicleKind, boolean>;
}

const SETTINGS_KEY = 'eg-settings-v1';

const DEFAULT_SETTINGS: Settings = {
  aisKey: '',
  openskyClientId: '',
  openskyClientSecret: '',
  demoMode: false,
  showEverything: false,
  enabledKinds: { satellite: true, aircraft: true, ship: true, train: true },
};

function loadSettings(): Settings {
  let stored: Partial<Settings> = {};
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    // Ignore unavailable/corrupt storage; fall back to defaults.
  }
  const s: Settings = {
    ...DEFAULT_SETTINGS,
    ...stored,
    enabledKinds: { ...DEFAULT_SETTINGS.enabledKinds, ...(stored.enabledKinds ?? {}) },
  };
  if (new URLSearchParams(location.search).get('demo') === '1') s.demoMode = true;
  return s;
}

export interface Selection {
  id: string | null;
  follow: boolean;
}

/**
 * Small observable app state bridging the imperative Cesium world and React.
 * A single version counter + notify keeps useSyncExternalStore simple.
 */
class AppState {
  settings: Settings = loadSettings();
  selection: Selection = { id: null, follow: false };
  statuses = new Map<string, ProviderStatus>();
  version = 0;

  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private notify(): void {
    this.version++;
    for (const l of this.listeners) l();
  }

  updateSettings(patch: Partial<Settings>): void {
    this.settings = {
      ...this.settings,
      ...patch,
      enabledKinds: { ...this.settings.enabledKinds, ...(patch.enabledKinds ?? {}) },
    };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // Storage may be unavailable (private mode); settings just won't persist.
    }
    this.notify();
  }

  toggleKind(kind: VehicleKind): void {
    this.updateSettings({
      enabledKinds: { ...this.settings.enabledKinds, [kind]: !this.settings.enabledKinds[kind] },
    });
  }

  select(id: string | null, follow = false): void {
    this.selection = { id, follow: id ? follow : false };
    this.notify();
  }

  setFollow(follow: boolean): void {
    if (!this.selection.id) return;
    this.selection = { ...this.selection, follow };
    this.notify();
  }

  setStatus(status: ProviderStatus): void {
    this.statuses.set(status.id, status);
    this.notify();
  }

  clearStatuses(): void {
    this.statuses.clear();
    this.notify();
  }
}

export const appState = new AppState();
