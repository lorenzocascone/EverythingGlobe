import type { CameraRegion, TelemetryProvider } from './types';
import { VEHICLE_KINDS } from './types';
import type { VehicleStore } from './store';
import { appState } from '../state/appState';
import { DemoProvider } from './providers/demo';
import { SatelliteProvider } from './providers/satellites';
import { AdsbLolProvider, OpenSkyProvider } from './providers/aircraft';
import { AisStreamProvider } from './providers/ships';
import { DigitrafficTrainProvider } from './providers/trains';

/**
 * Builds and runs the active provider set from settings, rebuilding when a
 * connection-relevant setting (demo mode, API keys) changes.
 */
export class ProviderManager {
  private providers: TelemetryProvider[] = [];
  private lastRegion: CameraRegion | null = null;
  private configSig = '';

  constructor(private store: VehicleStore) {
    appState.subscribe(() => {
      const sig = this.signature();
      if (sig !== this.configSig) this.applySettings(this.lastRegion ?? undefined);
    });
  }

  private signature(): string {
    const s = appState.settings;
    return JSON.stringify([s.demoMode, s.aisKey, s.openskyClientId, s.openskyClientSecret]);
  }

  applySettings(region?: CameraRegion): void {
    // Set the signature first: clearStatuses/setStatus below re-enter our
    // appState subscription, which must see the config as already applied.
    this.configSig = this.signature();
    for (const p of this.providers) p.stop();
    this.providers = [];
    this.store.removeWhere(() => true);
    appState.clearStatuses();

    const s = appState.settings;
    if (s.demoMode) {
      for (const kind of VEHICLE_KINDS) this.providers.push(new DemoProvider(this.store, kind));
    } else {
      this.providers.push(
        new SatelliteProvider(this.store),
        new AdsbLolProvider(this.store),
        new OpenSkyProvider(this.store, s.openskyClientId, s.openskyClientSecret),
        new AisStreamProvider(this.store, s.aisKey),
        new DigitrafficTrainProvider(this.store),
      );
    }

    for (const p of this.providers) p.start();
    if (region) this.setRegion(region);
  }

  setRegion(region: CameraRegion): void {
    this.lastRegion = region;
    for (const p of this.providers) p.setRegion?.(region);
  }
}
