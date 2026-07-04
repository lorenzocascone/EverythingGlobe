import type { Vehicle, VehicleKind } from './types';
import { VEHICLE_KINDS } from './types';

/** How long a vehicle may go without an update before it is evicted (ms). */
const STALE_TTL_MS: Record<VehicleKind, number> = {
  satellite: 12 * 60 * 60_000, // refreshed wholesale with each TLE propagation tick
  aircraft: 90_000,
  ship: 20 * 60_000,
  train: 5 * 60_000,
};

interface IndexedVehicle extends Vehicle {
  /** Lowercased haystack used by search. */
  searchKey: string;
}

export type StoreListener = () => void;

/**
 * Central live-vehicle store. Providers upsert batches; the globe layer and
 * the React UI read from it. Change notifications are coarse and throttled —
 * per-frame consumers poll instead.
 */
export class VehicleStore {
  private vehicles = new Map<string, IndexedVehicle>();
  private listeners = new Set<StoreListener>();
  private notifyScheduled = false;
  /** Monotonic version bumped on every notified change (for useSyncExternalStore). */
  version = 0;

  get(id: string): Vehicle | undefined {
    return this.vehicles.get(id);
  }

  all(): IterableIterator<Vehicle> {
    return this.vehicles.values();
  }

  get size(): number {
    return this.vehicles.size;
  }

  upsertBatch(updates: Vehicle[]): void {
    for (const v of updates) {
      const existing = this.vehicles.get(v.id);
      // Keep the freshest telemetry when two sources report the same vehicle.
      if (existing && existing.updatedAt > v.updatedAt) continue;
      const searchKey = buildSearchKey(v);
      this.vehicles.set(v.id, { ...existing, ...v, searchKey });
    }
    if (updates.length > 0) this.scheduleNotify();
  }

  removeWhere(predicate: (v: Vehicle) => boolean): number {
    let removed = 0;
    for (const [id, v] of this.vehicles) {
      if (predicate(v)) {
        this.vehicles.delete(id);
        removed++;
      }
    }
    if (removed > 0) this.scheduleNotify();
    return removed;
  }

  evictStale(now: number): void {
    this.removeWhere((v) => now - v.updatedAt > STALE_TTL_MS[v.kind]);
  }

  counts(): Record<VehicleKind, number> {
    const c: Record<VehicleKind, number> = { satellite: 0, aircraft: 0, ship: 0, train: 0 };
    for (const v of this.vehicles.values()) c[v.kind]++;
    return c;
  }

  countBySource(sourceId: string): number {
    let n = 0;
    for (const v of this.vehicles.values()) if (v.source === sourceId) n++;
    return n;
  }

  search(query: string, limit = 12, enabledKinds?: Record<VehicleKind, boolean>): Vehicle[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const prefix: Vehicle[] = [];
    const substring: Vehicle[] = [];
    for (const v of this.vehicles.values()) {
      if (enabledKinds && !enabledKinds[v.kind]) continue;
      const idx = v.searchKey.indexOf(q);
      if (idx === -1) continue;
      // Rank matches at a token start above mid-word hits.
      const tokenStart = idx === 0 || v.searchKey[idx - 1] === ' ' || v.searchKey[idx - 1] === ':';
      (tokenStart ? prefix : substring).push(v);
      if (prefix.length >= limit) break;
    }
    return prefix.concat(substring).slice(0, limit);
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private scheduleNotify(): void {
    if (this.notifyScheduled) return;
    this.notifyScheduled = true;
    // Batch bursts of provider updates into ~1 Hz UI notifications.
    setTimeout(() => {
      this.notifyScheduled = false;
      this.version++;
      for (const l of this.listeners) l();
    }, 800);
  }
}

function buildSearchKey(v: Vehicle): string {
  const parts = [v.name, v.id];
  if (v.meta) {
    for (const key of ['callsign', 'registration', 'noradId', 'intlDesignator', 'mmsi', 'trainNumber', 'type']) {
      const val = v.meta[key];
      if (val !== undefined && val !== '') parts.push(String(val));
    }
  }
  return parts.join(' ').toLowerCase();
}

export const KIND_LABELS: Record<VehicleKind, string> = {
  satellite: 'Satellites',
  aircraft: 'Aircraft',
  ship: 'Ships',
  train: 'Trains',
};

export { VEHICLE_KINDS };
