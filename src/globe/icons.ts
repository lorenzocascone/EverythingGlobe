import type { VehicleKind } from '../data/types';

/**
 * White SVG glyphs (tinted per-kind via Billboard.color). All icons point
 * "up" (north) so Billboard.rotation can encode heading.
 */
const SVGS: Record<VehicleKind, string> = {
  aircraft: `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
  <path fill="white" d="M24 3c1.6 0 2.7 2.6 2.7 5.5v8.2L45 27v4.4l-18.3-5.6v9.5l4.8 3.8V43L24 40.8 16.5 43v-3.9l4.8-3.8v-9.5L3 31.4V27l18.3-10.3V8.5C21.3 5.6 22.4 3 24 3z"/>
</svg>`,
  ship: `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
  <path fill="white" d="M24 4l9 14v22l-9 4-9-4V18z"/>
</svg>`,
  train: `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
  <path fill="white" d="M16 6h16a4 4 0 0 1 4 4v26a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4zm0 6v10h16V12zm3 18a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm10 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/>
</svg>`,
  satellite: `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
  <circle cx="24" cy="24" r="6" fill="white"/>
  <rect x="2" y="20" width="14" height="8" rx="1.5" fill="white" opacity="0.9"/>
  <rect x="32" y="20" width="14" height="8" rx="1.5" fill="white" opacity="0.9"/>
</svg>`,
};

export const ICON_DATA_URIS: Record<VehicleKind, string> = Object.fromEntries(
  Object.entries(SVGS).map(([k, svg]) => [k, `data:image/svg+xml;base64,${btoa(svg)}`]),
) as Record<VehicleKind, string>;

/** Per-kind accent colors (colorblind-distinct hues on the dark basemap). */
export const KIND_COLORS: Record<VehicleKind, string> = {
  satellite: '#6fb7ff',
  aircraft: '#ffb547',
  ship: '#3fd6b0',
  train: '#c79bff',
};
