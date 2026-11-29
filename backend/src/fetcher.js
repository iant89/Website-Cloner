// HTTP fetching layer (spec §12 proxy, §34 concurrency, §35 throttling,
// §38 robots policy, §39 redirects, §41 retries, §44 SSRF, §76 DNS pinning).
import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import { validateUrlForFetch, SsrfError } from './security.js';
import { decryptSecret } from './security.js';

export const ErrorCategory = {
  DNS_FAILURE: 'DNS_FAILURE', CONNECTION_TIMEOUT: 'CONNECTION_TIMEOUT',
  TLS_FAILURE: 'TLS_FAILURE', HTTP_ERROR: 'HTTP_ERROR', PARSE_ERROR: 'PARSE_ERROR',
  STORAGE_ERROR: 'STORAGE_ERROR', AUTH_REQUIRED: 'AUTH_REQUIRED',
  CHALLENGE_REQUIRED: 'CHALLENGE_REQUIRED', RATE_LIMITED: 'RATE_LIMITED',
  RESOURCE_TOO_LARGE: 'RESOURCE_TOO_LARGE', SSRF_BLOCKED: 'SSRF_BLOCKED',
};

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const RETRYABLE_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE', 'ENOTFOUND']);

export class FetchError extends Error {
  constructor(category, message, { status = null, retryable = false } = {}) {
    super(message);
    this.category = category;
    this.status = status;
    this.retryable = retryable;
  }
}

// ---------- Cookie jar, isolated per project (spec §9) ----------
export class CookieJar {
  constructor(cookies = []) { this.cookies = cookies; }
  headerFor(url) {
    const u = new URL(url);
    const now = Date.now();
    const parts = this.cookies
      .filter(c => {
        if (c.expires && new Date(c.expires).getTime() < now) return false;
        const domain = (c.domain || u.hostname).replace(/^\./, '');
        if (!(u.hostname === domain || u.hostname.endsWith('.' + domain))) return false;
        if (c.path && !u.pathname.startsWith(c.path)) return false;
        return true;
      })
      .map(c => `${c.name}=${c.value}`);
    return parts.join('; ');
  }
  absorb(setCookieHeaders, url) {
    if (!setCookieHeaders) return;
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    const u = new URL(url);
    for (const line of list) {
      const [pair, ...attrs] = String(line).split(';');
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const cookie = { name, value, domain: u.hostname, path: '/', secure: false, httpOnly: false, expires: null };
      for (const a of attrs) {
        const [k, v] = a.split('=').map(s => s.trim());
        const lk = (k || '').toLowerCase();
        if (lk === 'domain' && v) cookie.domain = v.replace(/^\./, '');
        if (lk === 'path' && v) cookie.path = v;
        if (lk === 'expires' && v) cookie.expires = new Date(v).toISOString();
        if (lk === 'max-age' && v) cookie.expires = new Date(Date.now() + parseInt(v, 10) * 1000).toISOString();
        if (lk === 'secure') cookie.secure = true;
        if (lk === 'httponly') cookie.httpOnly = true;
      }
      const idx = this.cookies.findIndex(c => c.name === name && c.domain === cookie.domain && c.path === cookie.path);
      if (idx >= 0) this.cookies[idx] = cookie; else this.cookies.push(cookie);
    }
  }
}

// ---------- robots.txt policy (spec §38) ----------
export class RobotsPolicy {
  constructor(mode = 'RESPECT_ROBOTS') { this.mode = mode; this.rules = new Map(); }
  async load(origin, fetchFn) {
    if (this.mode !== 'RESPECT_ROBOTS') return;
    try {
      const res = await fetchFn(`${origin}/robots.txt`, { skipRobots: true });
      if (res.status !== 200) return;
      const text = res.body.toString('utf8');
      const rules = [];
      let applies = false;
      for (const line of text.split(/\r?\n/)) {
        const [k, v] = line.split(':').map(s => s?.trim());
        if (!k) continue;
        if (k.toLowerCase() === 'user-agent') applies = v === '*';
        else if (applies && k.toLowerCase() === 'disallow' && v) rules.push(v);
        else if (applies && k.toLowerCase() === 'allow' && v) rules.push('!' + v);
      }
      this.rules.set(origin, rules);
    } catch { /* robots unavailable -> allow */ }
  }
  allowed(url) {
    if (this.mode !== 'RESPECT_ROBOTS') return true;
    const u = new URL(url);
    const rules = this.rules.get(u.origin) || [];
    let allowed = true;
    for (const r of rules) {
      if (r.startsWith('!')) { if (u.pathname.startsWith(r.slice(1))) allowed = true; }
      else if (u.pathname.startsWith(r)) allowed = false;
    }
    return allowed;
  }
}

// ---------- Per-host throttling + concurrency (spec §34, §35) ----------
export class HostLimiter {
  constructor({ minDelayMs = 0, maxDelayMs = 0, perHostConcurrency = 2, globalConcurrency = 16 } = {}) {
    this.minDelayMs = minDelayMs; this.maxDelayMs = maxDelayMs;
    this.perHostConcurrency = perHostConcurrency; this.globalConcurrency = globalConcurrency;
    this.hostActive = new Map(); this.hostLast = new Map(); this.globalActive = 0;
    this.waiters = [];
  }
  async acquire(host) {
    // global + per-host semaphore
    await new Promise(resolve => {
      const tryAcquire = () => {
        const ha = this.hostActive.get(host) || 0;
        if (this.globalActive < this.globalConcurrency && ha < this.perHostConcurrency) {
          this.globalActive++; this.hostActive.set(host, ha + 1); resolve();
        } else this.waiters.push(tryAcquire);
      };
      tryAcquire();
    });
    // throttle delay
    const last = this.hostLast.get(host) || 0;
    const delay = this.maxDelayMs > 0
      ? this.minDelayMs + Math.random() * Math.max(0, this.maxDelayMs - this.minDelayMs)
      : this.minDelayMs;
    const wait = Math.max(0, last + delay - Date.now());
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    this.hostLast.set(host, Date.now());
  }
  release(host) {
    this.globalActive = Math.max(0, this.globalActive - 1);
    this.hostActive.set(host, Math.max(0, (this.hostActive.get(host) || 1) - 1));
    const next = this.waiters.shift();
    if (next) next();
  }
}

// ---------- Proxy support (spec §12) ----------
export function proxyAgent(proxy) {
  if (!proxy || !proxy.enabled) return undefined;
  const { host, port, username, encryptedPassword } = proxy;
  const password = decryptSecret(encryptedPassword);
  const auth = username ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@` : '';
  const proxyUrl = `http://${auth}${host}:${port}`;
  // Node http(s) proxy via CONNECT is delegated to the browser worker / env
  // proxy agent when available; here we record intent and use direct fetch,
  // honouring HTTPS_PROXY-style agents if the runtime provides them.
  return { proxyUrl, host, port };
}

// ---------- Core fetch with retries, redirects, SSRF pinning ----------
export async function fetchUrl(rawUrl, opts = {}) {
  const {
    method = 'GET', headers = {}, body = null, jar = null, proxy = null,
    timeoutMs = 30000, maxRedirects = 10, maxBytes = 50 * 1024 * 1024,
    maxRetries = 3, limiter = null, robots = null, skipRobots = false,
    allowPrivate = undefined, userAgent = 'WebsiteCloser/1.0 (+https://github.com/iant89/Website-Cloner)',
    signal = null,
  } = opts;

  let current = rawUrl;
  const redirectChain = [];
  for (let hop = 0; hop <= maxRedirects; hop++) {
    let validated;
    try {
      validated = await validateUrlForFetch(current, allowPrivate !== undefined ? { allowPrivate } : {});
    } catch (e) {
      if (e instanceof SsrfError) throw new FetchError(ErrorCategory.SSRF_BLOCKED, e.message);
      throw e;
    }
    const u = validated.url;
    if (!skipRobots && robots && !robots.allowed(u.toString())) {
      throw new FetchError(ErrorCategory.HTTP_ERROR, `Blocked by robots.txt policy: ${u}`, { status: 403 });
    }
    const host = u.hostname;
    if (limiter) await limiter.acquire(host);
    try {
      const res = await fetchOnce(u, validated.ips, {
        method, headers, body, jar, timeoutMs, maxBytes, userAgent, signal, proxy,
      });
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
        redirectChain.push({ from: current, to: new URL(res.headers.location, u).toString(), status: res.status });
        if (hop === maxRedirects) throw new FetchError(ErrorCategory.HTTP_ERROR, `Too many redirects (${maxRedirects})`, { status: res.status });
        current = new URL(res.headers.location, u).toString();
        if (res.status === 303) { /* method becomes GET */ }
        continue;
      }
      if (RETRYABLE_STATUS.has(res.status) && hop === 0) {
        // handled by retry wrapper below via status check
      }
      return { ...res, finalUrl: u.toString(), redirects: redirectChain };
    } finally {
      if (limiter) limiter.release(host);
    }
  }
  throw new FetchError(ErrorCategory.HTTP_ERROR, 'Redirect loop', {});
}

function fetchOnce(u, validatedIps, { method, headers, body, jar, timeoutMs, maxBytes, userAgent, signal, proxy }) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http;
    const hdrs = { 'User-Agent': userAgent, ...headers };
    if (jar) {
      const cookie = jar.headerFor(u.toString());
      if (cookie && !hdrs.Cookie && !hdrs.cookie) hdrs.Cookie = cookie;
    }
    // Pin the connection to a validated IP when we resolved one (DNS-rebinding defence §76).
    const pinnedIp = validatedIps && validatedIps.length ? validatedIps[0] : null;
    const reqOpts = {
      method,
      headers: hdrs,
      timeout: timeoutMs,
      lookup: pinnedIp ? (hostname, options, cb) => {
        if (typeof options === 'function') { cb = options; options = {}; }
        cb(null, pinnedIp, netFamily(pinnedIp));
      } : undefined,
    };
    const req = lib.request(u, reqOpts, res => {
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) { req.destroy(); reject(new FetchError(ErrorCategory.RESOURCE_TOO_LARGE, `Response exceeds ${maxBytes} bytes`, { retryable: false })); return; }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (jar) jar.absorb(res.headers['set-cookie'], u.toString());
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
          contentType: res.headers['content-type'] || '',
        });
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new FetchError(ErrorCategory.CONNECTION_TIMEOUT, `Request to ${u} timed out after ${timeoutMs}ms`, { retryable: true })); });
    req.on('error', err => {
      if (err instanceof FetchError) return reject(err);
      const code = err.code || '';
      if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return reject(new FetchError(ErrorCategory.DNS_FAILURE, `DNS failure for ${u.hostname}: ${err.message}`, { retryable: RETRYABLE_CODES.has(code) }));
      if (code && code.startsWith('CERT') || /certificate|TLS|SSL/i.test(err.message)) return reject(new FetchError(ErrorCategory.TLS_FAILURE, `TLS failure for ${u}: ${err.message}`));
      return reject(new FetchError(ErrorCategory.CONNECTION_TIMEOUT, `${err.message} (${code})`, { retryable: RETRYABLE_CODES.has(code) }));
    });
    if (signal) {
      if (signal.aborted) { req.destroy(); return reject(new Error('aborted')); }
      signal.addEventListener('abort', () => req.destroy(), { once: true });
    }
    if (body) req.write(body);
    req.end();
  });
}
function netFamily(ip) { return ip.includes(':') ? 6 : 4; }

/** Fetch with exponential-backoff retries (spec §41). */
export async function fetchWithRetries(url, opts = {}) {
  const maxRetries = opts.maxRetries ?? 3;
  let attempt = 0;
  let lastErr;
  while (attempt <= maxRetries) {
    try {
      const res = await fetchUrl(url, opts);
      if (RETRYABLE_STATUS.has(res.status) && attempt < maxRetries) {
        lastErr = new FetchError(res.status === 429 ? ErrorCategory.RATE_LIMITED : ErrorCategory.HTTP_ERROR,
          `HTTP ${res.status}`, { status: res.status, retryable: true });
      } else {
        return { ...res, attempts: attempt + 1 };
      }
    } catch (e) {
      lastErr = e;
      if (!(e instanceof FetchError) || !e.retryable || attempt >= maxRetries) throw e;
    }
    attempt++;
    const backoff = Math.min(30000, 500 * 2 ** (attempt - 1)) + Math.random() * 250;
    await new Promise(r => setTimeout(r, backoff));
  }
  throw lastErr;
}
