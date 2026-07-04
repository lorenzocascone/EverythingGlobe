export type VehicleKind = 'satellite' | 'aircraft' | 'ship' | 'train';

export const VEHICLE_KINDS: VehicleKind[] = ['satellite', 'aircraft', 'ship', 'train'];

export interface Vehicle {
  /** Globally unique id, namespaced by kind, e.g. "sat:25544", "air:4b1805". */
  id: string;
  kind: VehicleKind;
  name: string;
  /** Degrees, WGS84. */
  lat: number;
  lon: number;
  /** Meters above the ellipsoid. */
  altM: number;
  /** Degrees clockwise from true north. */
  heading?: number;
  /** Ground speed, m/s. */
  speedMS?: number;
  /** Vertical rate, m/s (positive = climbing). */
  vRateMS?: number;
  /** Epoch ms when this telemetry was received/valid. */
  updatedAt: number;
  /** Provider id that produced this update. */
  source: string;
  /** Type-specific extra fields for the info panel. */
  meta?: Record<string, string | number | undefined>;
}

export interface CameraRegion {
  /** Camera-centered ground point. */
  lat: number;
  lon: number;
  /** Camera height above ellipsoid, meters. */
  heightM: number;
  /** Approximate visible radius on the ground, km. */
  radiusKm: number;
  /** Visible bounding box, degrees. */
  bbox: { south: number; west: number; north: number; east: number };
}

export type ProviderState = 'connecting' | 'ok' | 'error' | 'disabled';

export interface ProviderStatus {
  id: string;
  label: string;
  state: ProviderState;
  detail?: string;
  /** Vehicles currently contributed by this provider. */
  count?: number;
  lastUpdate?: number;
}

export interface TelemetryProvider {
  readonly id: string;
  readonly label: string;
  readonly kind: VehicleKind;
  start(): void;
  stop(): void;
  /** Called when the camera settles on a new region (for regional feeds). */
  setRegion?(region: CameraRegion): void;
}
