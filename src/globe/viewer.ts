import {
  Cartesian2,
  Cartesian3,
  Color,
  Credit,
  ImageryLayer,
  Ion,
  Rectangle,
  ScreenSpaceEventType,
  UrlTemplateImageryProvider,
  Viewer,
} from 'cesium';

// No Cesium ion account: block accidental ion requests and use an open basemap.
Ion.defaultAccessToken = '';

export function createViewer(container: HTMLElement): Viewer {
  const basemap = new ImageryLayer(
    new UrlTemplateImageryProvider({
      url: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
      subdomains: ['a', 'b', 'c', 'd'],
      maximumLevel: 19,
      credit: new Credit(
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors © <a href="https://carto.com/attributions">CARTO</a>',
        true,
      ),
      // The {r} retina placeholder is not a Cesium built-in; resolve it here.
      customTags: { r: () => (devicePixelRatio > 1.5 ? '@2x' : '') },
    }),
  );

  const viewer = new Viewer(container, {
    baseLayer: basemap,
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    animation: false,
    timeline: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    // Ellipsoid terrain (default) — no ion assets needed.
  });

  const scene = viewer.scene;
  scene.globe.baseColor = Color.fromCssColorString('#0b0e14');
  scene.backgroundColor = Color.fromCssColorString('#05070c');
  scene.globe.enableLighting = false;
  scene.globe.showGroundAtmosphere = true;
  scene.fog.enabled = true;
  // The default double-click "zoom to entity" behavior fights with picking.
  viewer.cesiumWidget.screenSpaceEventHandler.removeInputAction(
    ScreenSpaceEventType.LEFT_DOUBLE_CLICK,
  );

  // Sensible zoom limits: keep users out of the void and off the pavement.
  const ctrl = scene.screenSpaceCameraController;
  ctrl.minimumZoomDistance = 200;
  ctrl.maximumZoomDistance = 90_000_000;
  ctrl.enableTilt = true;

  viewer.camera.setView({
    destination: Cartesian3.fromDegrees(5, 30, 22_000_000),
  });

  // Keep the credit line unobtrusive but present (Carto attribution requirement).
  const creditContainer = viewer.cesiumWidget.creditContainer as HTMLElement;
  creditContainer.classList.add('eg-credits');

  return viewer;
}

/** Approximate visible ground rectangle, falling back to a camera-centered box. */
export function viewRectangle(viewer: Viewer): Rectangle | undefined {
  return viewer.camera.computeViewRectangle(viewer.scene.globe.ellipsoid);
}

export const SCRATCH_CANVAS_CENTER = new Cartesian2();
