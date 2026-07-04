import {
  BillboardCollection,
  Billboard,
  Cartesian3,
  Color,
  DistanceDisplayCondition,
  HorizontalOrigin,
  LabelCollection,
  Label,
  LabelStyle,
  NearFarScalar,
  PointPrimitive,
  PointPrimitiveCollection,
  PrimitiveCollection,
  Scene,
  Cartesian2,
  VerticalOrigin,
} from 'cesium';
import type { Vehicle, VehicleKind } from '../data/types';
import { VEHICLE_KINDS } from '../data/types';
import type { VehicleStore } from '../data/store';
import { ICON_DATA_URIS, KIND_COLORS } from './icons';

/** Camera-to-object distance (m) at which icons hand over to plain dots. */
const BILLBOARD_MAX_DIST: Record<VehicleKind, number> = {
  satellite: 3_000_000,
  aircraft: 1_200_000,
  ship: 800_000,
  train: 800_000,
};

const BILLBOARD_BASE_SCALE: Record<VehicleKind, number> = {
  satellite: 0.4,
  aircraft: 0.55,
  ship: 0.45,
  train: 0.45,
};

/** Below this camera height density thinning is always off — you see it all. */
const THINNING_MIN_HEIGHT_M = 250_000;
/** Max rendered vehicles per grid cell (per kind) when thinning. */
const CELL_QUOTA = 2;
/** Labels appear below this camera height. */
const LABEL_MAX_HEIGHT_M = 1_500_000;
const LABEL_POOL_SIZE = 60;
/** Don't extrapolate a stale report further than this. */
const MAX_EXTRAPOLATION_MS = 90_000;

const EARTH_RADIUS_M = 6_371_000;
const scratchCartesian = new Cartesian3();

interface Entry {
  id: string;
  kind: VehicleKind;
  point: PointPrimitive;
  billboard: Billboard;
  // Telemetry snapshot used for extrapolation between store updates.
  lat: number;
  lon: number;
  altM: number;
  headingRad: number;
  speedMS: number;
  vRateMS: number;
  updatedAt: number;
  name: string;
  /** Currently visible after the declutter pass. */
  visible: boolean;
  label: Label | null;
}

/**
 * Owns all vehicle primitives: per-kind point + billboard collections and a
 * shared label pool. Positions are extrapolated from the last report along
 * heading/speed so motion stays smooth between telemetry updates.
 */
export class VehicleLayer {
  private containers = {} as Record<VehicleKind, PrimitiveCollection>;
  private points = {} as Record<VehicleKind, PointPrimitiveCollection>;
  private billboards = {} as Record<VehicleKind, BillboardCollection>;
  private labels: LabelCollection;
  private labelPool: Label[] = [];
  private entries = new Map<string, Entry>();
  private colors = {} as Record<VehicleKind, Color>;
  private prevSelectedId: string | null = null;

  constructor(
    private scene: Scene,
    private store: VehicleStore,
  ) {
    for (const kind of VEHICLE_KINDS) {
      const container = scene.primitives.add(new PrimitiveCollection()) as PrimitiveCollection;
      this.containers[kind] = container;
      this.points[kind] = container.add(new PointPrimitiveCollection()) as PointPrimitiveCollection;
      this.billboards[kind] = container.add(new BillboardCollection({ scene })) as BillboardCollection;
      this.colors[kind] = Color.fromCssColorString(KIND_COLORS[kind]);
    }
    this.labels = scene.primitives.add(new LabelCollection()) as LabelCollection;
    for (let i = 0; i < LABEL_POOL_SIZE; i++) {
      this.labelPool.push(
        this.labels.add({
          show: false,
          position: Cartesian3.ZERO,
          text: '',
          font: '600 12px system-ui, -apple-system, sans-serif',
          fillColor: Color.WHITE,
          outlineColor: Color.fromCssColorString('#0b0e14'),
          outlineWidth: 4,
          style: LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cartesian2(0, -20),
          horizontalOrigin: HorizontalOrigin.CENTER,
          verticalOrigin: VerticalOrigin.BOTTOM,
        }),
      );
    }
  }

  /** Reconcile primitives with the store. Called ~1 Hz on store change. */
  sync(): void {
    const seen = new Set<string>();
    for (const v of this.store.all()) {
      seen.add(v.id);
      const entry = this.entries.get(v.id);
      if (entry) {
        entry.lat = v.lat;
        entry.lon = v.lon;
        entry.altM = v.altM;
        entry.headingRad = ((v.heading ?? 0) * Math.PI) / 180;
        entry.speedMS = v.speedMS ?? 0;
        entry.vRateMS = v.vRateMS ?? 0;
        entry.updatedAt = v.updatedAt;
        entry.name = v.name;
        entry.billboard.rotation = -entry.headingRad;
      } else {
        this.entries.set(v.id, this.createEntry(v));
      }
    }
    for (const [id, entry] of this.entries) {
      if (!seen.has(id)) {
        this.points[entry.kind].remove(entry.point);
        this.billboards[entry.kind].remove(entry.billboard);
        if (entry.label) {
          entry.label.show = false;
          entry.label = null;
        }
        this.entries.delete(id);
      }
    }
  }

  private createEntry(v: Vehicle): Entry {
    const color = this.colors[v.kind];
    const position = Cartesian3.fromDegrees(v.lon, v.lat, v.altM);
    const point = this.points[v.kind].add({
      id: v.id,
      position,
      color,
      pixelSize: v.kind === 'satellite' ? 2.6 : 3.4,
      scaleByDistance: new NearFarScalar(2e5, 1.7, 2.5e7, 0.7),
      translucencyByDistance: new NearFarScalar(2e6, 1.0, 5e7, 0.55),
      distanceDisplayCondition: new DistanceDisplayCondition(BILLBOARD_MAX_DIST[v.kind], Number.MAX_VALUE),
    }) as PointPrimitive;
    const headingRad = ((v.heading ?? 0) * Math.PI) / 180;
    const billboard = this.billboards[v.kind].add({
      id: v.id,
      position,
      image: ICON_DATA_URIS[v.kind],
      color,
      scale: BILLBOARD_BASE_SCALE[v.kind],
      rotation: -headingRad,
      alignedAxis: Cartesian3.UNIT_Z,
      scaleByDistance: new NearFarScalar(5e3, 1.15, BILLBOARD_MAX_DIST[v.kind], 0.5),
      distanceDisplayCondition: new DistanceDisplayCondition(0, BILLBOARD_MAX_DIST[v.kind]),
      verticalOrigin: VerticalOrigin.CENTER,
      horizontalOrigin: HorizontalOrigin.CENTER,
    }) as Billboard;
    return {
      id: v.id,
      kind: v.kind,
      point,
      billboard,
      lat: v.lat,
      lon: v.lon,
      altM: v.altM,
      headingRad,
      speedMS: v.speedMS ?? 0,
      vRateMS: v.vRateMS ?? 0,
      updatedAt: v.updatedAt,
      name: v.name,
      visible: true,
      label: null,
    };
  }

  /**
   * Visibility pass: kind toggles, density thinning (unless "show everything"),
   * label assignment. Runs every ~500 ms and on toggle changes — cheap enough
   * to iterate all entries.
   */
  declutter(opts: {
    enabledKinds: Record<VehicleKind, boolean>;
    showEverything: boolean;
    selectedId: string | null;
    cameraLat: number;
    cameraLon: number;
    cameraHeightM: number;
  }): void {
    const { enabledKinds, showEverything, selectedId, cameraLat, cameraLon, cameraHeightM } = opts;

    for (const kind of VEHICLE_KINDS) {
      this.containers[kind].show = enabledKinds[kind];
    }

    const thinning = !showEverything && cameraHeightM > THINNING_MIN_HEIGHT_M;
    // Grid cell grows with altitude ≈ constant on-screen dot spacing.
    const cellDeg = Math.max(cameraHeightM / 1000 / 4000, 0.02);
    const cellCounts = thinning ? new Map<string, number>() : null;

    const labelsOn = cameraHeightM < LABEL_MAX_HEIGHT_M;
    const labelCandidates: { entry: Entry; dist2: number }[] = [];
    const cosCam = Math.cos((cameraLat * Math.PI) / 180);

    for (const entry of this.entries.values()) {
      if (!enabledKinds[entry.kind]) {
        entry.visible = false;
        this.releaseLabel(entry);
        continue;
      }
      let visible = true;
      if (cellCounts && entry.id !== selectedId) {
        const key =
          entry.kind + '|' + Math.floor(entry.lat / cellDeg) + '|' + Math.floor(entry.lon / cellDeg);
        const n = cellCounts.get(key) ?? 0;
        if (n >= CELL_QUOTA) visible = false;
        else cellCounts.set(key, n + 1);
      }
      entry.visible = visible;
      entry.point.show = visible;
      entry.billboard.show = visible;

      if (labelsOn && visible) {
        const dLat = entry.lat - cameraLat;
        const dLon = (entry.lon - cameraLon) * cosCam;
        labelCandidates.push({ entry, dist2: dLat * dLat + dLon * dLon });
      } else {
        this.releaseLabel(entry);
      }
    }

    // Hand the label pool to the vehicles nearest the camera center.
    if (labelsOn) {
      labelCandidates.sort((a, b) => a.dist2 - b.dist2);
      const keep = new Set<Entry>();
      for (let i = 0; i < labelCandidates.length && keep.size < LABEL_POOL_SIZE; i++) {
        keep.add(labelCandidates[i].entry);
      }
      // Release labels no longer in the near set, then assign free ones.
      for (const entry of this.entries.values()) {
        if (entry.label && !keep.has(entry)) this.releaseLabel(entry);
      }
      const free = this.labelPool.filter((l) => !l.show);
      let fi = 0;
      for (const entry of keep) {
        if (entry.label) continue;
        if (fi >= free.length) break;
        const label = free[fi++];
        label.text = entry.name;
        label.show = true;
        entry.label = label;
      }
    } else {
      for (const l of this.labelPool) l.show = false;
      for (const entry of this.entries.values()) entry.label = null;
    }

    this.applySelectionStyle(selectedId);
  }

  private releaseLabel(entry: Entry): void {
    if (entry.label) {
      entry.label.show = false;
      entry.label = null;
    }
  }

  private applySelectionStyle(selectedId: string | null): void {
    if (this.prevSelectedId === selectedId) return;
    const prev = this.prevSelectedId ? this.entries.get(this.prevSelectedId) : undefined;
    if (prev) {
      prev.point.pixelSize = prev.kind === 'satellite' ? 2.6 : 3.4;
      prev.point.outlineWidth = 0;
      prev.billboard.scale = BILLBOARD_BASE_SCALE[prev.kind];
      prev.billboard.color = this.colors[prev.kind];
    }
    const sel = selectedId ? this.entries.get(selectedId) : undefined;
    if (sel) {
      sel.point.pixelSize = 7;
      sel.point.outlineColor = Color.WHITE;
      sel.point.outlineWidth = 1.5;
      sel.billboard.scale = BILLBOARD_BASE_SCALE[sel.kind] * 1.5;
      sel.billboard.color = Color.WHITE;
      sel.point.show = true;
      sel.billboard.show = true;
      sel.visible = true;
    }
    this.prevSelectedId = selectedId;
  }

  /**
   * Motion pass (~15 Hz): extrapolate each visible vehicle from its last
   * report along heading/speed and update primitive positions.
   */
  tick(nowMs: number): void {
    for (const entry of this.entries.values()) {
      if (!entry.visible) continue;
      const pos = this.extrapolate(entry, nowMs, scratchCartesian);
      entry.point.position = pos;
      entry.billboard.position = pos;
      if (entry.label) entry.label.position = pos;
    }
    this.scene.requestRender();
  }

  /** Current extrapolated Cartesian position of a vehicle (for camera use). */
  positionOf(id: string, nowMs: number, result: Cartesian3): Cartesian3 | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    return Cartesian3.clone(this.extrapolate(entry, nowMs, scratchCartesian), result);
  }

  geodeticOf(id: string, nowMs: number): { lat: number; lon: number; altM: number } | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    const dt = Math.min(Math.max(nowMs - entry.updatedAt, 0), MAX_EXTRAPOLATION_MS) / 1000;
    const { lat, lon, altM } = this.deadReckon(entry, dt);
    return { lat, lon, altM };
  }

  private extrapolate(entry: Entry, nowMs: number, result: Cartesian3): Cartesian3 {
    const dt = Math.min(Math.max(nowMs - entry.updatedAt, 0), MAX_EXTRAPOLATION_MS) / 1000;
    if (entry.speedMS < 0.5 || dt === 0) {
      return Cartesian3.fromDegrees(entry.lon, entry.lat, entry.altM, undefined, result);
    }
    const { lat, lon, altM } = this.deadReckon(entry, dt);
    return Cartesian3.fromDegrees(lon, lat, altM, undefined, result);
  }

  private deadReckon(entry: Entry, dtS: number): { lat: number; lon: number; altM: number } {
    const dist = entry.speedMS * dtS;
    const latRad = (entry.lat * Math.PI) / 180;
    const r = EARTH_RADIUS_M + entry.altM;
    const dLat = ((dist * Math.cos(entry.headingRad)) / r) * (180 / Math.PI);
    const cosLat = Math.max(Math.cos(latRad), 0.01);
    const dLon = ((dist * Math.sin(entry.headingRad)) / (r * cosLat)) * (180 / Math.PI);
    let lat = entry.lat + dLat;
    let lon = entry.lon + dLon;
    if (lat > 90) lat = 90;
    if (lat < -90) lat = -90;
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    return { lat, lon, altM: entry.altM + entry.vRateMS * dtS };
  }
}
