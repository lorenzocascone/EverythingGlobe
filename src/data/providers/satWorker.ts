import { twoline2satrec, propagate, gstime, eciToGeodetic, degreesLat, degreesLong } from 'satellite.js';
import type { SatRec } from 'satellite.js';

/**
 * SGP4 propagation off the main thread. Receives TLEs once, then posts a
 * packed Float64Array [lat, lon, altM, headingDeg, speedMS] per satellite on
 * an interval. Satellites that fail to propagate get NaN entries.
 */

interface InitMessage {
  type: 'init';
  tles: { l1: string; l2: string }[];
  intervalMs: number;
}

const STRIDE = 5;
// Typed view of the dedicated-worker global (tsconfig uses the DOM lib).
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<InitMessage>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};
let satrecs: (SatRec | null)[] = [];
let prev: Float64Array | null = null;
let prevTime = 0;
let timer: ReturnType<typeof setInterval> | undefined;

ctx.onmessage = (e: MessageEvent<InitMessage>) => {
  const msg = e.data;
  if (msg.type !== 'init') return;
  satrecs = msg.tles.map(({ l1, l2 }) => {
    try {
      const rec = twoline2satrec(l1, l2);
      return rec.error === 0 ? rec : null;
    } catch {
      return null;
    }
  });
  const valid = satrecs.filter(Boolean).length;
  ctx.postMessage({ type: 'ready', total: satrecs.length, valid });
  if (timer !== undefined) clearInterval(timer);
  tick();
  timer = setInterval(tick, msg.intervalMs);
};

function tick(): void {
  const now = new Date();
  const nowMs = now.getTime();
  const gmst = gstime(now);
  const buf = new Float64Array(satrecs.length * STRIDE);
  buf.fill(NaN);

  for (let i = 0; i < satrecs.length; i++) {
    const rec = satrecs[i];
    if (!rec) continue;
    let lat: number, lon: number, altM: number;
    try {
      const pv = propagate(rec, now);
      if (!pv?.position || typeof pv.position === 'boolean') continue;
      const geo = eciToGeodetic(pv.position, gmst);
      lat = degreesLat(geo.latitude);
      lon = degreesLong(geo.longitude);
      altM = geo.height * 1000;
      if (!isFinite(lat) || !isFinite(lon) || !isFinite(altM) || altM < 80_000) continue;
    } catch {
      satrecs[i] = null; // decayed / numerically unstable — drop for good
      continue;
    }
    const o = i * STRIDE;
    buf[o] = lat;
    buf[o + 1] = lon;
    buf[o + 2] = altM;
    // Heading/speed from the previous tick's geodetic delta.
    if (prev && !isNaN(prev[o])) {
      const dtS = (nowMs - prevTime) / 1000;
      if (dtS > 0) {
        const dLat = lat - prev[o];
        let dLon = lon - prev[o + 1];
        if (dLon > 180) dLon -= 360;
        if (dLon < -180) dLon += 360;
        const rad = Math.PI / 180;
        const r = 6_371_000 + altM;
        const northM = dLat * rad * r;
        const eastM = dLon * rad * r * Math.cos(lat * rad);
        buf[o + 3] = ((Math.atan2(eastM, northM) / rad) + 360) % 360;
        buf[o + 4] = Math.sqrt(northM * northM + eastM * eastM) / dtS;
      }
    }
  }

  prev = buf.slice();
  prevTime = nowMs;
  ctx.postMessage({ type: 'tick', time: nowMs, buf: buf.buffer }, [buf.buffer]);
}
