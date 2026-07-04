import type { CameraRegion, TelemetryProvider, Vehicle } from '../types';
import type { VehicleStore } from '../store';
import { appState } from '../../state/appState';
import { Poller } from './poller';

const KT_TO_MS = 0.514444;
const FT_TO_M = 0.3048;
const FTMIN_TO_MS = 0.00508;

/**
 * Regional live aircraft via the open adsb.lol API. Polls a point+radius
 * query around the camera whenever the user is zoomed in close enough for
 * individual aircraft to matter.
 */
export class AdsbLolProvider implements TelemetryProvider {
  readonly id = 'adsblol';
  readonly label = 'Aircraft · adsb.lol';
  readonly kind = 'aircraft' as const;

  private region: CameraRegion | null = null;
  private poller = new Poller(5000, () => this.poll(), (err) => {
    this.status('error', `Request failed: ${errMsg(err)}`);
  });

  constructor(private store: VehicleStore) {}

  start(): void {
    this.status('connecting', 'Waiting for camera region…');
    this.poller.start();
  }

  stop(): void {
    this.poller.stop();
  }

  setRegion(region: CameraRegion): void {
    const prev = this.region;
    this.region = region;
    // Re-poll promptly when the view moved meaningfully.
    if (!prev || Math.abs(prev.lat - region.lat) > 0.5 || Math.abs(prev.lon - region.lon) > 0.5) {
      this.poller.kick();
    }
  }

  private async poll(): Promise<void> {
    const region = this.region;
    if (!region) return;
    if (region.heightM > 6_000_000) {
      this.status('ok', 'Zoom in for regional live detail', this.store.countBySource(this.id));
      return;
    }
    const radiusNm = Math.min(Math.round(region.radiusKm / 1.852), 250);
    const url = `https://api.adsb.lol/v2/point/${region.lat.toFixed(3)}/${region.lon.toFixed(3)}/${radiusNm}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { ac?: AdsbAircraft[] };
    const now = Date.now();
    const out: Vehicle[] = [];
    for (const ac of data.ac ?? []) {
      if (typeof ac.lat !== 'number' || typeof ac.lon !== 'number' || !ac.hex) continue;
      const onGround = ac.alt_baro === 'ground';
      const altM = onGround || typeof ac.alt_baro !== 'number' ? 0 : ac.alt_baro * FT_TO_M;
      out.push({
        id: `air:${ac.hex.toLowerCase()}`,
        kind: 'aircraft',
        name: ac.flight?.trim() || ac.r?.trim() || ac.hex.toUpperCase(),
        lat: ac.lat,
        lon: ac.lon,
        altM,
        heading: ac.track ?? ac.true_heading ?? undefined,
        speedMS: onGround ? 0 : typeof ac.gs === 'number' ? ac.gs * KT_TO_MS : undefined,
        vRateMS: typeof ac.baro_rate === 'number' ? ac.baro_rate * FTMIN_TO_MS : undefined,
        updatedAt: now - (ac.seen_pos ?? 0) * 1000,
        source: this.id,
        meta: {
          callsign: ac.flight?.trim(),
          registration: ac.r?.trim(),
          type: ac.t,
          squawk: ac.squawk,
          icao24: ac.hex.toLowerCase(),
          onGround: onGround ? 'yes' : undefined,
        },
      });
    }
    this.store.upsertBatch(out);
    this.status('ok', `${radiusNm} nm around view`, out.length, now);
  }

  private status(state: 'connecting' | 'ok' | 'error', detail?: string, count?: number, lastUpdate?: number): void {
    appState.setStatus({ id: this.id, label: this.label, state, detail, count, lastUpdate });
  }
}

interface AdsbAircraft {
  hex?: string;
  flight?: string;
  r?: string;
  t?: string;
  squawk?: string;
  lat?: number;
  lon?: number;
  alt_baro?: number | 'ground';
  gs?: number;
  track?: number;
  true_heading?: number;
  baro_rate?: number;
  seen_pos?: number;
}

/**
 * Global ambient aircraft picture via OpenSky. Anonymous access is limited
 * to ~400 request credits/day (a global snapshot costs 4), so we poll every
 * 5 minutes; with user-supplied OAuth2 client credentials we poll faster.
 */
export class OpenSkyProvider implements TelemetryProvider {
  readonly id = 'opensky';
  readonly label = 'Aircraft · OpenSky';
  readonly kind = 'aircraft' as const;

  private token: { value: string; expiresAt: number } | null = null;
  private poller: Poller;

  constructor(
    private store: VehicleStore,
    private clientId: string,
    private clientSecret: string,
  ) {
    const interval = this.hasCreds ? 90_000 : 300_000;
    this.poller = new Poller(interval, () => this.poll(), (err) => {
      this.status('error', `Request failed: ${errMsg(err)}`);
    });
  }

  private get hasCreds(): boolean {
    return this.clientId.length > 0 && this.clientSecret.length > 0;
  }

  start(): void {
    this.status('connecting', 'Fetching global snapshot…');
    this.poller.start();
  }

  stop(): void {
    this.poller.stop();
  }

  private async getToken(): Promise<string | null> {
    if (!this.hasCreds) return null;
    if (this.token && Date.now() < this.token.expiresAt - 60_000) return this.token.value;
    const res = await fetch(
      'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.clientId,
          client_secret: this.clientSecret,
        }),
      },
    );
    if (!res.ok) throw new Error(`OAuth token HTTP ${res.status}`);
    const data = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    return this.token.value;
  }

  private async poll(): Promise<void> {
    const headers: Record<string, string> = {};
    try {
      const token = await this.getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch (err) {
      // Bad credentials shouldn't kill the anonymous fallback entirely.
      this.status('error', `Auth failed (falling back to anonymous): ${errMsg(err)}`);
    }
    const res = await fetch('https://opensky-network.org/api/states/all', { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { time: number; states: OpenSkyState[] | null };
    const out: Vehicle[] = [];
    for (const s of data.states ?? []) {
      const [icao24, callsign, originCountry, timePosition, , lon, lat, baroAlt, onGround, velocity, trueTrack, verticalRate, , geoAlt, squawk] = s;
      if (typeof lat !== 'number' || typeof lon !== 'number' || !icao24) continue;
      const altM = onGround ? 0 : (typeof geoAlt === 'number' ? geoAlt : typeof baroAlt === 'number' ? baroAlt : 0);
      out.push({
        id: `air:${icao24}`,
        kind: 'aircraft',
        name: (typeof callsign === 'string' && callsign.trim()) || icao24.toUpperCase(),
        lat,
        lon,
        altM,
        heading: typeof trueTrack === 'number' ? trueTrack : undefined,
        speedMS: onGround ? 0 : typeof velocity === 'number' ? velocity : undefined,
        vRateMS: typeof verticalRate === 'number' ? verticalRate : undefined,
        updatedAt: (typeof timePosition === 'number' ? timePosition : data.time) * 1000,
        source: this.id,
        meta: {
          callsign: typeof callsign === 'string' ? callsign.trim() : undefined,
          country: typeof originCountry === 'string' ? originCountry : undefined,
          squawk: typeof squawk === 'string' ? squawk : undefined,
          icao24,
          onGround: onGround ? 'yes' : undefined,
        },
      });
    }
    this.store.upsertBatch(out);
    this.status(
      'ok',
      this.hasCreds ? 'Authenticated · 90 s refresh' : 'Anonymous · 5 min refresh',
      out.length,
      Date.now(),
    );
  }

  private status(state: 'connecting' | 'ok' | 'error', detail?: string, count?: number, lastUpdate?: number): void {
    appState.setStatus({ id: this.id, label: this.label, state, detail, count, lastUpdate });
  }
}

type OpenSkyState = [
  string, // icao24
  string | null, // callsign
  string, // origin_country
  number | null, // time_position
  number, // last_contact
  number | null, // longitude
  number | null, // latitude
  number | null, // baro_altitude
  boolean, // on_ground
  number | null, // velocity
  number | null, // true_track
  number | null, // vertical_rate
  number[] | null, // sensors
  number | null, // geo_altitude
  string | null, // squawk
  boolean, // spi
  number, // position_source
];

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
