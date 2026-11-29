// Browser worker client (spec §10, §23): delegates JavaScript rendering and
// network interception to the Playwright browser worker (worker/browser/).
// Degrades gracefully when the worker is unavailable — the HTTP crawler still runs.
import { config } from './config.js';
import { decryptSecret } from './security.js';

export const browserClient = {
  available: null, // null = unknown, true/false after first probe
  async health() {
    try {
      const res = await fetch(`${config.browserWorkerUrl}/health`, { signal: AbortSignal.timeout(2000) });
      this.available = res.ok;
    } catch { this.available = false; }
    return this.available;
  },
  /**
   * Render a page. Returns { html, finalUrl, network: [{url, method, status, contentType, size}] }
   * or null when the browser worker is unavailable.
   */
  async render(url, opts = {}) {
    if (this.available === false) return null;
    try {
      const payload = {
        url,
        cookies: (opts.cookies || []).map(c => ({
          name: c.name, value: c.value, domain: c.domain, path: c.path || '/',
          expires: c.expires ? Math.floor(new Date(c.expires).getTime() / 1000) : undefined,
          secure: !!c.secure, httpOnly: !!c.httpOnly,
        })),
        proxy: opts.proxy ? {
          host: opts.proxy.host, port: opts.proxy.port, username: opts.proxy.username,
          password: decryptSecret(opts.proxy.encryptedPassword),
        } : null,
        viewport: opts.viewport || { width: 1920, height: 1080 },
        userAgent: opts.userAgent,
        timeoutMs: opts.timeoutMs || 30000,
        allowPrivate: !!opts.allowPrivate,
      };
      const res = await fetch(`${config.browserWorkerUrl}/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout((opts.timeoutMs || 30000) + 15000),
      });
      if (!res.ok) { this.available = false; return null; }
      this.available = true;
      return await res.json();
    } catch {
      this.available = false;
      return null;
    }
  },
};
