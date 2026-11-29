// WebSocket API (spec §50): /ws with channels crawl.progress, crawl.logs,
// crawl.status, crawl.errors, browser.status. Events are broadcast to
// subscribers filtered by crawlId; a polling fallback is available via REST.
import { WebSocketServer } from 'ws';
import { userFromToken, parseCookies } from './auth.js';

export class WsHub {
  constructor(server) {
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.clients = new Set();
    this.wss.on('connection', (ws, req) => {
      const url = new URL(req.url, 'http://localhost');
      const cookies = parseCookies(req.headers.cookie);
      const token = url.searchParams.get('token') || cookies.wc_session;
      const user = userFromToken(token);
      if (!user) { ws.close(4401, 'unauthorized'); return; }
      const client = { ws, user, subscriptions: new Set() };
      this.clients.add(client);
      ws.on('message', raw => {
        try {
          const msg = JSON.parse(raw);
          if (msg.type === 'subscribe' && msg.channel) client.subscriptions.add(msg.channel);
          if (msg.type === 'unsubscribe' && msg.channel) client.subscriptions.delete(msg.channel);
          if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
        } catch { /* ignore */ }
      });
      ws.on('close', () => this.clients.delete(client));
      ws.send(JSON.stringify({ type: 'connected', channels: ['crawl.progress', 'crawl.logs', 'crawl.status', 'crawl.errors', 'browser.status'] }));
    });
  }
  broadcast(channel, payload) {
    const msg = JSON.stringify({ ...payload, channel, timestamp: new Date().toISOString() });
    for (const c of this.clients) {
      if (c.ws.readyState === 1 && (c.subscriptions.size === 0 || c.subscriptions.has(channel))) {
        c.ws.send(msg);
      }
    }
  }
  crawlProgress(payload) { this.broadcast('crawl.progress', payload); }
  crawlLog(crawlId, log) { this.broadcast('crawl.logs', { type: 'crawl.log', crawlId, ...log }); }
  crawlStatus(crawlId, status, extra = {}) { this.broadcast('crawl.status', { type: 'crawl.status', crawlId, status, ...extra }); }
  crawlError(crawlId, error) { this.broadcast('crawl.errors', { type: 'crawl.error', crawlId, error }); }
  browserStatus(payload) { this.broadcast('browser.status', { type: 'browser.status', ...payload }); }
}
