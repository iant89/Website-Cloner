// WebSocket client (spec §50): subscribes to crawl channels with reconnect.
import type { WsProgress } from './types';

type Handler = (payload: any) => void;

export class WsClient {
  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<Handler>>();
  private reconnectTimer: number | null = null;
  private closed = false;

  connect() {
    if (this.ws) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.ws = new WebSocket(`${proto}//${location.host}/ws`);
    this.ws.onopen = () => {
      this.emit('__connected', {});
      for (const ch of this.handlers.keys()) {
        if (ch.startsWith('__')) continue;
        this.ws?.send(JSON.stringify({ type: 'subscribe', channel: ch }));
      }
    };
    this.ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        this.emit(msg.channel || msg.type, msg);
        if (msg.type) this.emit(msg.type, msg);
      } catch { /* ignore */ }
    };
    this.ws.onclose = () => {
      this.ws = null;
      if (!this.closed) this.reconnectTimer = window.setTimeout(() => this.connect(), 2000);
    };
    this.ws.onerror = () => this.ws?.close();
  }

  subscribe(channel: string, handler: Handler): () => void {
    if (!this.handlers.has(channel)) this.handlers.set(channel, new Set());
    this.handlers.get(channel)!.add(handler);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'subscribe', channel }));
    }
    return () => { this.handlers.get(channel)?.delete(handler); };
  }

  onProgress(handler: (p: WsProgress) => void): () => void {
    return this.subscribe('crawl.progress', handler);
  }
  onLog(handler: (l: any) => void): () => void {
    return this.subscribe('crawl.logs', handler);
  }
  onStatus(handler: (s: any) => void): () => void {
    return this.subscribe('crawl.status', handler);
  }

  private emit(channel: string, payload: any) {
    this.handlers.get(channel)?.forEach(h => h(payload));
  }

  close() {
    this.closed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }
}

export const wsClient = new WsClient();
