import type { CameraRegion, TelemetryProvider, Vehicle } from '../types';
import type { VehicleStore } from '../store';
import { appState } from '../../state/appState';

const WS_URL = 'wss://stream.aisstream.io/v0/stream';
const KT_TO_MS = 0.514444;
/** Cap the subscribed area so a zoomed-out view doesn't open the global AIS firehose. */
const MAX_BBOX_SPAN_DEG = 60;
const FLUSH_INTERVAL_MS = 1000;
const RESUBSCRIBE_MIN_DELTA_DEG = 2;

/**
 * Live ship positions from aisstream.io (free API key required). Subscribes
 * to a bounding box around the current view and re-subscribes as the camera
 * moves. Messages are buffered and flushed to the store once per second.
 */
export class AisStreamProvider implements TelemetryProvider {
  readonly id = 'aisstream';
  readonly label = 'Ships · aisstream.io';
  readonly kind = 'ship' as const;

  private ws: WebSocket | null = null;
  private stopped = true;
  private reconnectDelay = 2000;
  private region: CameraRegion | null = null;
  private subscribedBbox: [number, number, number, number] | null = null;
  private buffer = new Map<string, Vehicle>();
  private flushTimer: number | undefined;
  private receivedCount = 0;

  constructor(
    private store: VehicleStore,
    private apiKey: string,
  ) {}

  start(): void {
    this.stopped = false;
    if (!this.apiKey) {
      this.status('disabled', 'Add a free aisstream.io API key in Settings to enable ships');
      return;
    }
    this.connect();
    this.flushTimer = window.setInterval(() => this.flush(), FLUSH_INTERVAL_MS);
  }

  stop(): void {
    this.stopped = true;
    if (this.flushTimer !== undefined) window.clearInterval(this.flushTimer);
    this.flushTimer = undefined;
    this.ws?.close();
    this.ws = null;
  }

  setRegion(region: CameraRegion): void {
    this.region = region;
    if (this.ws?.readyState === WebSocket.OPEN) {
      const next = this.currentBbox();
      const prev = this.subscribedBbox;
      const moved =
        !prev || next.some((v, i) => Math.abs(v - prev[i]) > RESUBSCRIBE_MIN_DELTA_DEG);
      if (moved) this.subscribe();
    }
  }

  private connect(): void {
    if (this.stopped) return;
    this.status('connecting', 'Connecting to AIS stream…');
    let ws: WebSocket;
    try {
      ws = new WebSocket(WS_URL);
    } catch (err) {
      this.status('error', `WebSocket failed: ${err instanceof Error ? err.message : String(err)}`);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.reconnectDelay = 2000;
      this.subscribe();
      this.status('ok', 'Streaming AIS position reports');
    };
    ws.onmessage = (e) => this.onMessage(e);
    ws.onclose = (e) => {
      if (this.stopped) return;
      this.status(
        'error',
        e.code === 1006
          ? 'Stream closed (check API key; some networks block this WebSocket)'
          : `Stream closed (${e.code})`,
      );
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose follows with the actionable detail.
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    window.setTimeout(() => this.connect(), this.reconnectDelay);
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, 60_000);
  }

  private currentBbox(): [number, number, number, number] {
    const r = this.region;
    if (!r) return [-90, -180, 90, 180];
    let { south, west, north, east } = r.bbox;
    const latSpan = north - south;
    if (latSpan > MAX_BBOX_SPAN_DEG) {
      south = r.lat - MAX_BBOX_SPAN_DEG / 2;
      north = r.lat + MAX_BBOX_SPAN_DEG / 2;
    }
    let lonSpan = east - west;
    if (lonSpan < 0) lonSpan += 360;
    if (lonSpan > MAX_BBOX_SPAN_DEG) {
      west = r.lon - MAX_BBOX_SPAN_DEG / 2;
      east = r.lon + MAX_BBOX_SPAN_DEG / 2;
    }
    return [
      Math.max(south, -90),
      Math.max(west, -180),
      Math.min(north, 90),
      Math.min(east, 180),
    ];
  }

  private subscribe(): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const bbox = this.currentBbox();
    this.subscribedBbox = bbox;
    this.ws.send(
      JSON.stringify({
        APIKey: this.apiKey,
        BoundingBoxes: [[[bbox[0], bbox[1]], [bbox[2], bbox[3]]]],
        FilterMessageTypes: ['PositionReport'],
      }),
    );
  }

  private onMessage(e: MessageEvent): void {
    let msg: AisMessage;
    try {
      msg = JSON.parse(e.data as string);
    } catch {
      return;
    }
    if (msg.MessageType === 'error') {
      this.status('error', msg.error ?? 'Stream error (check API key)');
      return;
    }
    if (msg.MessageType !== 'PositionReport') return;
    const meta = msg.MetaData;
    const pr = msg.Message?.PositionReport;
    if (!meta || !pr || typeof pr.Latitude !== 'number' || typeof pr.Longitude !== 'number') return;
    const mmsi = String(meta.MMSI);
    const sogKt = typeof pr.Sog === 'number' && pr.Sog < 102.3 ? pr.Sog : 0;
    const heading =
      typeof pr.TrueHeading === 'number' && pr.TrueHeading !== 511
        ? pr.TrueHeading
        : typeof pr.Cog === 'number' && pr.Cog < 360
          ? pr.Cog
          : undefined;
    this.receivedCount++;
    this.buffer.set(`ship:${mmsi}`, {
      id: `ship:${mmsi}`,
      kind: 'ship',
      name: meta.ShipName?.trim() || `MMSI ${mmsi}`,
      lat: pr.Latitude,
      lon: pr.Longitude,
      altM: 0,
      heading,
      speedMS: sogKt * KT_TO_MS,
      updatedAt: Date.now(),
      source: this.id,
      meta: { mmsi, cog: pr.Cog, sogKt: pr.Sog, navStatus: pr.NavigationalStatus },
    });
  }

  private flush(): void {
    if (this.buffer.size === 0) return;
    this.store.upsertBatch([...this.buffer.values()]);
    this.buffer.clear();
    this.status('ok', 'Streaming AIS position reports', this.store.countBySource(this.id), Date.now());
  }

  private status(state: 'connecting' | 'ok' | 'error' | 'disabled', detail?: string, count?: number, lastUpdate?: number): void {
    appState.setStatus({ id: this.id, label: this.label, state, detail, count, lastUpdate });
  }
}

interface AisMessage {
  MessageType?: string;
  error?: string;
  MetaData?: { MMSI: number; ShipName?: string };
  Message?: {
    PositionReport?: {
      Latitude?: number;
      Longitude?: number;
      Sog?: number;
      Cog?: number;
      TrueHeading?: number;
      NavigationalStatus?: number;
    };
  };
}
