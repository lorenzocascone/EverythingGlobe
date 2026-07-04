# 🌐 EverythingGlobe

A browser-based 3D globe showing **live public telemetry for everything that moves**: satellites, aircraft, ships, and trains — think flight radar, but for everything.

Every vehicle is rendered at its true position **and altitude** on an accurate WGS84 globe (CesiumJS). Zooming auto-scales the display from a clean constellation of dots down to oriented icons with labels — or flip on **Show everything** to render the full firehose at any zoom.

## Features

- **Satellites** — the full CelesTrak active catalog (~11,000 objects), propagated live in your browser with SGP4 in a Web Worker. LEO at ~400 km, GEO out at 35,786 km — all at true orbital altitude.
- **Aircraft** — regional live detail from [adsb.lol](https://adsb.lol) (open, no key) polled around your view, plus a global ambient picture from [OpenSky](https://opensky-network.org).
- **Ships** — global AIS via [aisstream.io](https://aisstream.io) WebSocket (free API key, pasted into Settings).
- **Trains** — live GPS from Finland's open [Digitraffic](https://www.digitraffic.fi/en/railway-traffic/) rail API (regional coverage demo — there is no global public land-freight telemetry).
- **Search** — find any tracked vehicle by name, callsign, registration, NORAD ID, MMSI, or train number; selecting flies the camera there, with a follow mode.
- **Layer toggles** with live counts, per vehicle type.
- **Auto-scaling / declutter** — distance-based icon scaling plus density thinning that keeps the view clean when zoomed out; fully disableable via *Show everything*.
- **Mobile-friendly & accessible** — responsive bottom-sheet layout, touch gestures, ARIA roles, focus styles, `prefers-reduced-motion` support.
- **Demo mode** — `?demo=1` (or Settings → Demo mode) runs the whole app on synthetic vehicles with no network access.

## Running

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build to dist/
```

It's a fully static client-side app — `dist/` deploys anywhere (a GitHub Pages workflow is included, deploying on push to `main`).

## Data sources & keys

| Layer | Source | Key needed |
|---|---|---|
| Satellites | CelesTrak GP catalog (cached 6 h in localStorage) | none |
| Aircraft (regional) | adsb.lol `/v2/point` around your view, 5 s refresh | none |
| Aircraft (global) | OpenSky `/states/all`, 5 min anonymous | optional OAuth2 client credentials → 90 s refresh |
| Ships | aisstream.io WebSocket, bounded to your view | free API key (Settings) |
| Trains | Digitraffic Finland, 10 s refresh | none |

Keys are stored in your browser's localStorage only and sent solely to their respective services.

Notes:
- Anonymous OpenSky is limited to ~400 request credits/day per IP; the app polls conservatively and pauses when the tab is hidden.
- Some networks/proxies block the aisstream.io WebSocket; the status chip at the bottom will tell you.
- If every live source is unreachable, the app offers to switch to demo data.

## Architecture

- **Vite + TypeScript + React** for UI chrome; **CesiumJS** managed imperatively for rendering (no Cesium ion token — imagery is the Carto dark basemap over OpenStreetMap data).
- All feeds implement one `TelemetryProvider` interface and write into a central `VehicleStore`; the globe layer extrapolates positions along heading/speed between telemetry updates so motion is smooth.
- Declutter runs a grid-based density pass every 500 ms; labels are a fixed pool handed to the vehicles nearest the camera.

```
src/
  globe/      Cesium viewer, vehicle rendering, declutter, picking, follow camera
  data/       vehicle store + providers (celestrak, adsb.lol, opensky, aisstream, digitraffic, demo)
  ui/         React components (search, layer toggles, info panel, settings, status)
```
