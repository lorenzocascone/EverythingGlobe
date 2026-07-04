import type { CameraRegion, TelemetryProvider, Vehicle, VehicleKind } from '../types';
import type { VehicleStore } from '../store';
import { KIND_LABELS } from '../store';
import { appState } from '../../state/appState';

const UPDATE_MS = 4000;
const DEG = Math.PI / 180;
const EARTH_ROT_DEG_S = 360 / 86164; // sidereal day

interface DemoSat {
  id: string;
  name: string;
  altKm: number;
  inclDeg: number;
  raanDeg: number;
  phase0Deg: number;
  periodS: number;
}

interface DemoRoute {
  id: string;
  name: string;
  from: [number, number]; // lat, lon
  to: [number, number];
  altM: number;
  speedMS: number;
  t0: number; // route phase offset 0..1
  meta: Record<string, string>;
}

interface DemoDrifter {
  id: string;
  name: string;
  lat: number;
  lon: number;
  heading: number;
  speedMS: number;
  meta: Record<string, string>;
}

const CITIES: [number, number, string][] = [
  [51.47, -0.45, 'LHR'], [40.64, -73.78, 'JFK'], [35.55, 139.78, 'HND'], [25.25, 55.36, 'DXB'],
  [1.36, 103.99, 'SIN'], [-33.95, 151.18, 'SYD'], [49.01, 2.55, 'CDG'], [33.94, -118.41, 'LAX'],
  [52.31, 4.76, 'AMS'], [50.03, 8.57, 'FRA'], [-23.43, -46.47, 'GRU'], [28.55, 77.1, 'DEL'],
  [41.98, -87.9, 'ORD'], [22.31, 113.91, 'HKG'], [55.97, 37.41, 'SVO'], [-26.13, 28.24, 'JNB'],
  [64.13, -21.94, 'KEF'], [19.44, -99.07, 'MEX'], [37.46, 126.44, 'ICN'], [45.63, -73.78, 'YUL'],
];

const OCEAN_SEEDS: [number, number][] = [
  [48, -30], [35, -45], [20, -60], [5, -25], [-15, -10], [-35, 20], [10, 65], [0, 85],
  [15, 115], [25, 125], [35, 145], [-10, 105], [45, -140], [20, -155], [-20, -120],
  [55, 3], [60, 20], [40, 10], [36, 18], [25, -80], [58, -3], [43, -68], [-33, 155],
];

const RAIL_SEGMENTS: [[number, number], [number, number], string][] = [
  [[60.17, 24.94], [65.01, 25.47], 'IC 27'], [[60.17, 24.94], [62.24, 25.75], 'IC 143'],
  [[60.17, 24.94], [61.5, 23.76], 'IC 165'], [[62.89, 27.63], [60.17, 24.94], 'S 68'],
  [[52.52, 13.4], [48.14, 11.58], 'ICE 505'], [[48.86, 2.35], [45.76, 4.83], 'TGV 6607'],
  [[59.33, 18.06], [57.71, 11.97], 'X2 425'], [[47.38, 8.54], [46.0, 8.95], 'EC 151'],
  [[51.51, -0.13], [55.95, -3.19], 'AZUMA 30'], [[40.41, -3.7], [41.39, 2.17], 'AVE 3092'],
];

function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Great-circle interpolation, returns [lat, lon] in degrees. */
function slerp(a: [number, number], b: [number, number], t: number): [number, number] {
  const [lat1, lon1] = [a[0] * DEG, a[1] * DEG];
  const [lat2, lon2] = [b[0] * DEG, b[1] * DEG];
  const v1 = [Math.cos(lat1) * Math.cos(lon1), Math.cos(lat1) * Math.sin(lon1), Math.sin(lat1)];
  const v2 = [Math.cos(lat2) * Math.cos(lon2), Math.cos(lat2) * Math.sin(lon2), Math.sin(lat2)];
  const dot = Math.min(Math.max(v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2], -1), 1);
  const omega = Math.acos(dot) || 1e-9;
  const s1 = Math.sin((1 - t) * omega) / Math.sin(omega);
  const s2 = Math.sin(t * omega) / Math.sin(omega);
  const v = [s1 * v1[0] + s2 * v2[0], s1 * v1[1] + s2 * v2[1], s1 * v1[2] + s2 * v2[2]];
  return [Math.asin(v[2]) / DEG, Math.atan2(v[1], v[0]) / DEG];
}

function headingBetween(a: [number, number], b: [number, number]): number {
  const [lat1, lon1] = [a[0] * DEG, a[1] * DEG];
  const [lat2, lon2] = [b[0] * DEG, b[1] * DEG];
  const y = Math.sin(lon2 - lon1) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1);
  return ((Math.atan2(y, x) / DEG) + 360) % 360;
}

/**
 * Synthetic but physically plausible vehicles so the whole app can be
 * exercised without network access. One instance per vehicle kind.
 */
export class DemoProvider implements TelemetryProvider {
  readonly id: string;
  readonly label: string;
  private timer: number | undefined;
  private sats: DemoSat[] = [];
  private routes: DemoRoute[] = [];
  private drifters: DemoDrifter[] = [];
  private readonly epoch = Date.now();

  constructor(
    private store: VehicleStore,
    readonly kind: VehicleKind,
  ) {
    this.id = `demo-${kind}`;
    this.label = `Demo · ${KIND_LABELS[kind]}`;
    this.generate();
  }

  private generate(): void {
    const rand = mulberry(42);
    if (this.kind === 'satellite') {
      for (let i = 0; i < 900; i++) {
        const altKm = i % 9 === 0 ? 35786 : 400 + rand() * 1400;
        const periodS = 2 * Math.PI * Math.sqrt(((6371 + altKm) * 1000) ** 3 / 3.986e14);
        this.sats.push({
          id: `sat:demo-${i}`,
          name: `DEMOSAT-${i + 1}`,
          altKm,
          inclDeg: altKm > 30000 ? 0.1 : [51.6, 97.5, 53, 86.4, 74][i % 5] + rand() * 2,
          raanDeg: rand() * 360,
          phase0Deg: rand() * 360,
          periodS,
        });
      }
    } else if (this.kind === 'aircraft') {
      const airlines = ['DLH', 'BAW', 'UAL', 'AFR', 'UAE', 'SIA', 'QFA', 'ANA', 'DAL', 'KLM'];
      for (let i = 0; i < 550; i++) {
        const from = CITIES[Math.floor(rand() * CITIES.length)];
        let to = CITIES[Math.floor(rand() * CITIES.length)];
        if (to === from) to = CITIES[(CITIES.indexOf(from) + 7) % CITIES.length];
        const callsign = `${airlines[i % airlines.length]}${100 + Math.floor(rand() * 900)}`;
        this.routes.push({
          id: `air:demo-${i}`,
          name: callsign,
          from: [from[0], from[1]],
          to: [to[0], to[1]],
          altM: 9000 + rand() * 3000,
          speedMS: 220 + rand() * 40,
          t0: rand(),
          meta: { callsign, type: 'B77W', registration: `D-EMO${i}`, route: `${from[2]}→${to[2]}` },
        });
      }
    } else if (this.kind === 'ship') {
      const kinds = ['Container ship', 'Tanker', 'Bulk carrier', 'Ferry', 'Cargo'];
      for (let i = 0; i < 320; i++) {
        const seed = OCEAN_SEEDS[i % OCEAN_SEEDS.length];
        this.drifters.push({
          id: `ship:demo-${i}`,
          name: `MV DEMO ${i + 1}`,
          lat: seed[0] + (rand() - 0.5) * 14,
          lon: seed[1] + (rand() - 0.5) * 18,
          heading: rand() * 360,
          speedMS: 4 + rand() * 6,
          meta: { mmsi: String(200000000 + i), shipType: kinds[i % kinds.length] },
        });
      }
    } else {
      for (let i = 0; i < 90; i++) {
        const seg = RAIL_SEGMENTS[i % RAIL_SEGMENTS.length];
        const t = rand();
        const [lat, lon] = slerp(seg[0], seg[1], t);
        this.drifters.push({
          id: `train:demo-${i}`,
          name: `${seg[2]}-${i}`,
          lat,
          lon,
          heading: headingBetween(seg[0], seg[1]),
          speedMS: 30 + rand() * 25,
          meta: { trainNumber: seg[2] },
        });
      }
    }
  }

  start(): void {
    if (this.timer !== undefined) return;
    this.emit();
    this.timer = window.setInterval(() => this.emit(), UPDATE_MS);
    appState.setStatus({ id: this.id, label: this.label, state: 'ok', detail: 'Synthetic demo data' });
  }

  stop(): void {
    if (this.timer !== undefined) window.clearInterval(this.timer);
    this.timer = undefined;
  }

  setRegion(_region: CameraRegion): void {
    // Demo data is global; nothing to do.
  }

  private emit(): void {
    const now = Date.now();
    const tS = (now - this.epoch) / 1000;
    const out: Vehicle[] = [];

    for (const s of this.sats) {
      const phase = (s.phase0Deg + (360 * tS) / s.periodS) * DEG;
      const incl = s.inclDeg * DEG;
      const lat = Math.asin(Math.min(Math.max(Math.sin(incl) * Math.sin(phase), -1), 1)) / DEG;
      let lon = s.raanDeg + Math.atan2(Math.cos(incl) * Math.sin(phase), Math.cos(phase)) / DEG - EARTH_ROT_DEG_S * tS;
      lon = ((lon + 540) % 360) - 180;
      // Heading/speed from a small forward step so extrapolation stays on-orbit.
      const phase2 = phase + 0.4 * DEG;
      const lat2 = Math.asin(Math.min(Math.max(Math.sin(incl) * Math.sin(phase2), -1), 1)) / DEG;
      let lon2 = s.raanDeg + Math.atan2(Math.cos(incl) * Math.sin(phase2), Math.cos(phase2)) / DEG - EARTH_ROT_DEG_S * (tS + (0.4 / 360) * s.periodS);
      lon2 = ((lon2 + 540) % 360) - 180;
      const speedMS = (2 * Math.PI * (6371 + s.altKm) * 1000) / s.periodS;
      out.push({
        id: s.id,
        kind: 'satellite',
        name: s.name,
        lat,
        lon,
        altM: s.altKm * 1000,
        heading: headingBetween([lat, lon], [lat2, lon2]),
        speedMS,
        updatedAt: now,
        source: this.id,
        meta: { noradId: `demo-${s.name}`, orbit: s.altKm > 30000 ? 'GEO' : 'LEO' },
      });
    }

    for (const r of this.routes) {
      // Loop each aircraft along its route indefinitely.
      const routeLenM = 8_000_000;
      const period = routeLenM / r.speedMS;
      const t = (r.t0 + tS / period) % 1;
      const [lat, lon] = slerp(r.from, r.to, t);
      const [lat2, lon2] = slerp(r.from, r.to, Math.min(t + 0.002, 1));
      out.push({
        id: r.id,
        kind: 'aircraft',
        name: r.name,
        lat,
        lon,
        altM: r.altM,
        heading: headingBetween([lat, lon], [lat2, lon2]),
        speedMS: r.speedMS,
        updatedAt: now,
        source: this.id,
        meta: r.meta,
      });
    }

    for (const d of this.drifters) {
      // Advance along heading with a gentle wander; wrap at the antimeridian.
      const dt = UPDATE_MS / 1000;
      const dist = d.speedMS * dt;
      d.heading = (d.heading + (Math.sin(tS / 60 + d.lat) * 2) + 360) % 360;
      d.lat += ((dist * Math.cos(d.heading * DEG)) / 6371000) / DEG;
      d.lon += ((dist * Math.sin(d.heading * DEG)) / (6371000 * Math.max(Math.cos(d.lat * DEG), 0.1))) / DEG;
      if (d.lat > 85) d.lat = 85;
      if (d.lat < -85) d.lat = -85;
      d.lon = ((d.lon + 540) % 360) - 180;
      out.push({
        id: d.id,
        kind: this.kind,
        name: d.name,
        lat: d.lat,
        lon: d.lon,
        altM: 0,
        heading: d.heading,
        speedMS: d.speedMS,
        updatedAt: now,
        source: this.id,
        meta: d.meta,
      });
    }

    this.store.upsertBatch(out);
    appState.setStatus({
      id: this.id,
      label: this.label,
      state: 'ok',
      detail: 'Synthetic demo data',
      count: out.length,
      lastUpdate: now,
    });
  }
}
