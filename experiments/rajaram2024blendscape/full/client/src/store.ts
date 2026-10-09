// Application state: the shared room (synced over WebSocket) plus local-only state.
import { useSyncExternalStore } from 'react';
import type { ClientMsg, RoomState, ServerMsg, VideoLayout } from '../../shared/types';

type Listener = () => void;

class Store {
  room: RoomState = { participants: [], backgrounds: {}, environment: null, foreground: [], layout: {}, history: [], busy: null };
  /** participants_1: live cutout layers keyed by participant id (remote frames and local canvases). */
  layers = new Map<string, CanvasImageSource>();
  /** Local participant ids owned by this tab. */
  localIds = new Set<string>();
  /** Status of process 1 per local participant. */
  prepStatus: Record<string, string> = {};
  /** Re-runs process 1 for a local participant. */
  reprepare = new Map<string, () => void>();
  connected = false;
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private version = 0;
  private queue: ClientMsg[] = [];

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      for (const m of this.queue.splice(0)) ws.send(JSON.stringify(m));
      this.emit();
    };
    ws.onclose = () => { this.connected = false; this.emit(); setTimeout(() => this.connect(), 1500); };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data) as ServerMsg;
      if (msg.type === 'state') { this.room = msg.state; this.emit(); }
      else if (msg.type === 'frame') {
        if (this.localIds.has(msg.id)) return;
        const img = new Image();
        img.onload = () => this.layers.set(msg.id, img);
        img.src = msg.data;
      }
    };
  }

  send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    else if (msg.type !== 'frame') this.queue.push(msg);
  }

  /** Optimistic local layout update + broadcast. */
  setLayout(layout: VideoLayout) {
    this.room = { ...this.room, layout };
    this.send({ type: 'layout', layout });
    this.emit();
  }

  setPrep(id: string, s: string) { this.prepStatus = { ...this.prepStatus, [id]: s }; this.emit(); }

  subscribe = (l: Listener) => { this.listeners.add(l); return () => this.listeners.delete(l); };
  getVersion = () => this.version;
  emit() { this.version++; for (const l of this.listeners) l(); }
}

export const store = new Store();

export function useStore() {
  useSyncExternalStore(store.subscribe, store.getVersion);
  return store;
}
