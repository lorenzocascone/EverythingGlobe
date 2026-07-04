import {
  Cartesian3,
  HeadingPitchRange,
  Math as CesiumMath,
  Matrix4,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Viewer,
} from 'cesium';
import { createViewer, viewRectangle } from './viewer';
import { VehicleLayer } from './vehicleLayer';
import { VehicleStore } from '../data/store';
import { appState } from '../state/appState';
import type { CameraRegion } from '../data/types';
import { ProviderManager } from '../data/providerManager';

const TICK_INTERVAL_MS = 66; // ~15 Hz motion updates
const DECLUTTER_INTERVAL_MS = 500;
const REGION_DEBOUNCE_MS = 700;

/** Ties together the Cesium viewer, the vehicle layer, and the providers. */
export class GlobeApp {
  readonly viewer: Viewer;
  readonly store = new VehicleStore();
  readonly layer: VehicleLayer;
  readonly providers: ProviderManager;

  private lastTick = 0;
  private lastDeclutter = 0;
  private regionTimer: number | undefined;
  private followRange: number | null = null;
  private scratchFollow = new Cartesian3();

  constructor(container: HTMLElement) {
    this.viewer = createViewer(container);
    this.layer = new VehicleLayer(this.viewer.scene, this.store);
    this.providers = new ProviderManager(this.store);

    this.store.subscribe(() => {
      this.layer.sync();
      this.runDeclutter();
    });

    appState.subscribe(() => this.runDeclutter());

    this.viewer.scene.preRender.addEventListener(() => this.onFrame());
    this.viewer.camera.changed.addEventListener(() => this.scheduleRegionUpdate());
    this.viewer.camera.moveEnd.addEventListener(() => this.scheduleRegionUpdate());
    this.viewer.camera.percentageChanged = 0.1;

    this.setupPicking();

    // Periodic housekeeping: drop vehicles that stopped reporting.
    window.setInterval(() => this.store.evictStale(Date.now()), 15_000);

    this.providers.applySettings(this.currentRegion());
    this.scheduleRegionUpdate();
  }

  private onFrame(): void {
    const now = Date.now();
    if (now - this.lastTick >= TICK_INTERVAL_MS) {
      this.lastTick = now;
      this.layer.tick(now);
      this.updateFollowCamera(now);
    }
    if (now - this.lastDeclutter >= DECLUTTER_INTERVAL_MS) {
      this.lastDeclutter = now;
      this.runDeclutter();
    }
  }

  private runDeclutter(): void {
    const carto = this.viewer.camera.positionCartographic;
    this.layer.declutter({
      enabledKinds: appState.settings.enabledKinds,
      showEverything: appState.settings.showEverything,
      selectedId: appState.selection.id,
      cameraLat: CesiumMath.toDegrees(carto.latitude),
      cameraLon: CesiumMath.toDegrees(carto.longitude),
      cameraHeightM: carto.height,
    });
  }

  // ---- camera region (drives regional providers) ----

  private scheduleRegionUpdate(): void {
    if (this.regionTimer !== undefined) window.clearTimeout(this.regionTimer);
    this.regionTimer = window.setTimeout(() => {
      this.regionTimer = undefined;
      this.providers.setRegion(this.currentRegion());
    }, REGION_DEBOUNCE_MS);
  }

  private currentRegion(): CameraRegion {
    const carto = this.viewer.camera.positionCartographic;
    const lat = CesiumMath.toDegrees(carto.latitude);
    const lon = CesiumMath.toDegrees(carto.longitude);
    const heightM = carto.height;
    const rect = viewRectangle(this.viewer);
    const bbox = rect
      ? {
          south: CesiumMath.toDegrees(rect.south),
          west: CesiumMath.toDegrees(rect.west),
          north: CesiumMath.toDegrees(rect.north),
          east: CesiumMath.toDegrees(rect.east),
        }
      : { south: -90, west: -180, north: 90, east: 180 };
    // Rough ground radius of the visible area (used for point-radius APIs).
    const radiusKm = Math.min(Math.max((heightM / 1000) * 0.9, 40), 460);
    return { lat, lon, heightM, radiusKm, bbox };
  }

  // ---- picking & selection ----

  private setupPicking(): void {
    const handler = new ScreenSpaceEventHandler(this.viewer.scene.canvas);
    handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent) => {
      const picked = this.viewer.scene.pick(event.position);
      const id = picked?.id;
      if (typeof id === 'string' && this.store.get(id)) {
        appState.select(id);
      } else {
        appState.select(null);
      }
    }, ScreenSpaceEventType.LEFT_CLICK);
  }

  flyToVehicle(id: string): void {
    const geo = this.layer.geodeticOf(id, Date.now());
    if (!geo) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Frame the vehicle with generous context; satellites need a wider shot.
    const range = Math.max(geo.altM * 1.6, 150_000);
    this.viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(geo.lon, geo.lat, geo.altM + range),
      duration: reduceMotion ? 0 : 1.8,
    });
  }

  private updateFollowCamera(nowMs: number): void {
    const { id, follow } = appState.selection;
    if (!follow || !id) {
      if (this.followRange !== null) {
        this.followRange = null;
        this.viewer.camera.lookAtTransform(Matrix4.IDENTITY);
      }
      return;
    }
    const pos = this.layer.positionOf(id, nowMs, this.scratchFollow);
    if (!pos) return;
    if (this.followRange === null) {
      // Preserve the user's current distance when follow engages.
      const camDist = Cartesian3.distance(this.viewer.camera.positionWC, pos);
      this.followRange = Math.max(Math.min(camDist, 5_000_000), 10_000);
    }
    this.viewer.camera.lookAt(pos, new HeadingPitchRange(0, CesiumMath.toRadians(-45), this.followRange));
  }
}
