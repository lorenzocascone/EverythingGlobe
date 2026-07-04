import type { TelemetryProvider, Vehicle } from '../types';
import type { VehicleStore } from '../store';
import { appState } from '../../state/appState';
import { Poller } from './poller';

const URL = 'https://rata.digitraffic.fi/api/v1/train-locations/latest';
const DEG = Math.PI / 180;

interface TrainLocation {
  trainNumber: number;
  departureDate: string;
  timestamp: string;
  location: { type: string; coordinates: [number, number] };
  speed: number; // km/h
}

/**
 * Live trains from Finland's open Digitraffic rail API (regional coverage,
 * no key). The feed has no heading, so it's derived from successive fixes.
 */
export class DigitrafficTrainProvider implements TelemetryProvider {
  readonly id = 'digitraffic';
  readonly label = 'Trains · Digitraffic (FI)';
  readonly kind = 'train' as const;

  private prevFix = new Map<string, { lat: number; lon: number; ts: number }>();
  private poller = new Poller(10_000, () => this.poll(), (err) => {
    appState.setStatus({
      id: this.id,
      label: this.label,
      state: 'error',
      detail: `Request failed: ${err instanceof Error ? err.message : String(err)}`,
    });
  });

  constructor(private store: VehicleStore) {}

  start(): void {
    appState.setStatus({ id: this.id, label: this.label, state: 'connecting', detail: 'Fetching train positions…' });
    this.poller.start();
  }

  stop(): void {
    this.poller.stop();
  }

  private async poll(): Promise<void> {
    const res = await fetch(URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as TrainLocation[];
    const now = Date.now();
    const out: Vehicle[] = [];
    for (const row of rows) {
      const coords = row.location?.coordinates;
      if (!coords || coords.length < 2) continue;
      const [lon, lat] = coords;
      const id = `train:${row.departureDate}:${row.trainNumber}`;
      const ts = Date.parse(row.timestamp) || now;
      const prev = this.prevFix.get(id);
      let heading: number | undefined;
      if (prev && ts > prev.ts) {
        const dLat = lat - prev.lat;
        const dLon = (lon - prev.lon) * Math.cos(lat * DEG);
        if (Math.abs(dLat) > 1e-5 || Math.abs(dLon) > 1e-5) {
          heading = ((Math.atan2(dLon, dLat) / DEG) + 360) % 360;
        }
      }
      this.prevFix.set(id, { lat, lon, ts });
      out.push({
        id,
        kind: 'train',
        name: `Train ${row.trainNumber}`,
        lat,
        lon,
        altM: 0,
        heading,
        speedMS: (row.speed ?? 0) / 3.6,
        updatedAt: ts,
        source: this.id,
        meta: { trainNumber: String(row.trainNumber), departureDate: row.departureDate, region: 'Finland' },
      });
    }
    this.store.upsertBatch(out);
    appState.setStatus({
      id: this.id,
      label: this.label,
      state: 'ok',
      detail: 'Regional coverage: Finland',
      count: out.length,
      lastUpdate: now,
    });
  }
}
