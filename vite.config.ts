import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const cesiumSource = 'node_modules/cesium/Build/Cesium';
// Cesium loads its static assets (workers, widget css assets, ThirdParty) at
// runtime relative to CESIUM_BASE_URL, so they must be copied verbatim.
const cesiumBaseUrl = 'cesium';

export default defineConfig({
  // Relative base so the build works on GitHub Pages project sites and locally.
  base: './',
  define: {
    CESIUM_BASE_URL: JSON.stringify(cesiumBaseUrl),
  },
  plugins: [
    viteStaticCopy({
      targets: [
        { src: `${cesiumSource}/Workers`, dest: cesiumBaseUrl },
        { src: `${cesiumSource}/ThirdParty`, dest: cesiumBaseUrl },
        { src: `${cesiumSource}/Assets`, dest: cesiumBaseUrl },
        { src: `${cesiumSource}/Widgets`, dest: cesiumBaseUrl },
      ],
    }),
  ],
  build: {
    chunkSizeWarningLimit: 5000,
  },
});
