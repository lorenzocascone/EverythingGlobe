import type { TelemetryProvider, Vehicle } from '../types';
import type { VehicleStore } from '../store';
import { appState } from '../../state/appState';

const TLE_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=tle';
const CACHE_KEY = 'eg-tle-cache-v1';
const CACHE_TTL_MS = 6 * 60 * 60_000;
const PROPAGATE_INTERVAL_MS = 2000;
const STRIDE = 5;

interface SatMeta {
  id: string;
  name: string;
  noradId: string;
  intlDesignator: string;
}

/**
 * Live satellite layer: fetches the CelesTrak active catalog (cached in
 * localStorage — TLEs barely change hour to hour) and propagates every
 * object with SGP4 in a Web Worker.
 */
export class SatelliteProvider implements TelemetryProvider {
  readonly id = 'celestrak';
  readonly label = 'Satellites · CelesTrak';
  readonly kind = 'satellite' as const;

  private worker: Worker | null = null;
  private meta: SatMeta[] = [];
  private stopped = false;

  constructor(private store: VehicleStore) {}

  start(): void {
    this.stopped = false;
    this.status('connecting', 'Fetching orbital elements…');
    void this.init();
  }

  stop(): void {
    this.stopped = true;
    this.worker?.terminate();
    this.worker = null;
  }

  private async init(): Promise<void> {
    let text: string;
    try {
      text = await this.loadTles();
    } catch (err) {
      this.status('error', `TLE fetch failed: ${errMsg(err)}`);
      return;
    }
    if (this.stopped) return;

    const tles: { l1: string; l2: string }[] = [];
    this.meta = [];
    const lines = text.split('\n').map((l) => l.trimEnd());
    for (let i = 0; i + 2 < lines.length + 1; i++) {
      const name = lines[i];
      const l1 = lines[i + 1];
      const l2 = lines[i + 2];
      if (!l1?.startsWith('1 ') || !l2?.startsWith('2 ')) continue;
      const noradId = l2.slice(2, 7).trim();
      this.meta.push({
        id: `sat:${noradId}`,
        name: name?.trim() || `NORAD ${noradId}`,
        noradId,
        intlDesignator: l1.slice(9, 17).trim(),
      });
      tles.push({ l1, l2 });
      i += 2;
    }

    if (tles.length === 0) {
      this.status('error', 'No TLEs parsed from CelesTrak response');
      return;
    }

    this.worker = new Worker(new URL('./satWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent) => this.onWorkerMessage(e.data);
    this.worker.onerror = (e) => this.status('error', `Propagation worker error: ${e.message}`);
    this.worker.postMessage({ type: 'init', tles, intervalMs: PROPAGATE_INTERVAL_MS });
  }

  private onWorkerMessage(msg: { type: string; time?: number; buf?: ArrayBuffer; valid?: number }): void {
    if (this.stopped) return;
    if (msg.type === 'ready') {
      this.status('connecting', `Propagating ${msg.valid} satellites…`);
      return;
    }
    if (msg.type !== 'tick' || !msg.buf || !msg.time) return;
    const buf = new Float64Array(msg.buf);
    const out: Vehicle[] = [];
    for (let i = 0; i < this.meta.length; i++) {
      const o = i * STRIDE;
      const lat = buf[o];
      if (isNaN(lat)) continue;
      const m = this.meta[i];
      out.push({
        id: m.id,
        kind: 'satellite',
        name: m.name,
        lat,
        lon: buf[o + 1],
        altM: buf[o + 2],
        heading: isNaN(buf[o + 3]) ? undefined : buf[o + 3],
        speedMS: isNaN(buf[o + 4]) ? undefined : buf[o + 4],
        updatedAt: msg.time,
        source: this.id,
        meta: { noradId: m.noradId, intlDesignator: m.intlDesignator },
      });
    }
    this.store.upsertBatch(out);
    this.status('ok', undefined, out.length, msg.time);
  }

  private async loadTles(): Promise<string> {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as { ts: number; text: string };
        if (Date.now() - cached.ts < CACHE_TTL_MS && cached.text.length > 1000) return cached.text;
      }
    } catch {
      // fall through to network
    }
    const res = await fetch(TLE_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), text }));
    } catch {
      // Cache is best-effort; the catalog can exceed storage quotas.
    }
    return text;
  }

  private status(state: 'connecting' | 'ok' | 'error', detail?: string, count?: number, lastUpdate?: number): void {
    appState.setStatus({ id: this.id, label: this.label, state, detail, count, lastUpdate });
  }
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
