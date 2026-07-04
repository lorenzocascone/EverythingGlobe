import type { GlobeApp } from '../globe/globeApp';
import type { Vehicle } from '../data/types';
import { appState } from '../state/appState';
import { KIND_LABELS } from '../data/store';
import { KIND_COLORS } from '../globe/icons';
import { useAppVersion, useStoreVersion } from './hooks';

function fmtAlt(altM: number): string {
  if (altM >= 100_000) return `${(altM / 1000).toFixed(0)} km`;
  if (altM >= 1000) return `${(altM / 1000).toFixed(1)} km · ${Math.round(altM * 3.28084).toLocaleString()} ft`;
  return `${Math.round(altM)} m`;
}

function fmtSpeed(v: Vehicle): string {
  const ms = v.speedMS ?? 0;
  if (v.kind === 'satellite') return `${(ms / 1000).toFixed(2)} km/s`;
  const kmh = ms * 3.6;
  const kt = ms / 0.514444;
  return `${Math.round(kmh)} km/h · ${Math.round(kt)} kt`;
}

function fmtAgo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  return `${Math.floor(s / 60)}m ${s % 60}s ago`;
}

const META_LABELS: Record<string, string> = {
  callsign: 'Callsign',
  registration: 'Registration',
  type: 'Aircraft type',
  squawk: 'Squawk',
  icao24: 'ICAO 24-bit',
  country: 'Origin country',
  onGround: 'On ground',
  noradId: 'NORAD ID',
  intlDesignator: 'Intl designator',
  orbit: 'Orbit',
  mmsi: 'MMSI',
  sogKt: 'SOG (kt)',
  cog: 'COG (°)',
  navStatus: 'Nav status',
  shipType: 'Ship type',
  trainNumber: 'Train number',
  departureDate: 'Departure date',
  region: 'Coverage',
  route: 'Route',
};

export function InfoPanel({ globe }: { globe: GlobeApp }) {
  useAppVersion();
  useStoreVersion(globe.store);
  const { id, follow } = appState.selection;
  const vehicle = id ? globe.store.get(id) : undefined;
  if (!id) return null;

  return (
    <aside className="info-panel" role="dialog" aria-label="Vehicle details">
      {!vehicle ? (
        <div className="info-header">
          <div>
            <h2>Signal lost</h2>
            <p className="sub">This vehicle stopped reporting and was removed.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close details" onClick={() => appState.select(null)}>
            ✕
          </button>
        </div>
      ) : (
        <>
          <div className="info-header">
            <div>
              <h2>
                <span className="dot" style={{ background: KIND_COLORS[vehicle.kind] }} aria-hidden="true" />
                {vehicle.name}
              </h2>
              <p className="sub">{KIND_LABELS[vehicle.kind].replace(/s$/, '')}</p>
            </div>
            <button type="button" className="icon-btn" aria-label="Close details" onClick={() => appState.select(null)}>
              ✕
            </button>
          </div>
          <dl className="info-grid">
            <div>
              <dt>Position</dt>
              <dd>
                {vehicle.lat.toFixed(3)}°, {vehicle.lon.toFixed(3)}°
              </dd>
            </div>
            <div>
              <dt>Altitude</dt>
              <dd>{fmtAlt(vehicle.altM)}</dd>
            </div>
            <div>
              <dt>Speed</dt>
              <dd>{fmtSpeed(vehicle)}</dd>
            </div>
            <div>
              <dt>Heading</dt>
              <dd>{vehicle.heading !== undefined ? `${Math.round(vehicle.heading)}°` : '—'}</dd>
            </div>
            {vehicle.meta &&
              Object.entries(vehicle.meta)
                .filter(([, val]) => val !== undefined && val !== '')
                .map(([key, val]) => (
                  <div key={key}>
                    <dt>{META_LABELS[key] ?? key}</dt>
                    <dd>{String(val)}</dd>
                  </div>
                ))}
            <div>
              <dt>Updated</dt>
              <dd>{fmtAgo(vehicle.updatedAt)}</dd>
            </div>
          </dl>
          <div className="info-actions">
            <button type="button" onClick={() => globe.flyToVehicle(vehicle.id)}>
              Fly to
            </button>
            <button
              type="button"
              className={follow ? 'primary' : ''}
              aria-pressed={follow}
              onClick={() => appState.setFollow(!follow)}
            >
              {follow ? 'Following ✓' : 'Follow'}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
