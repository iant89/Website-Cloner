// Security primitives (spec §44, §45, §76, §95): SSRF guard, AES-256-GCM secret
// encryption, secret masking/redaction, safe path handling.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { config, encryptionKey } from './config.js';

const key = encryptionKey();

// ---------- AES-256-GCM (spec §45) ----------
export function encryptSecret(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}
export function decryptSecret(stored) {
  if (!stored) return '';
  const [v, iv, tag, ct] = String(stored).split(':');
  if (v !== 'v1') return '';
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
}

// ---------- Secret masking / redaction (spec §8, §31, §45) ----------
const SECRET_KEYS = /password|passwd|secret|token|authorization|cookie|api[-_]?key|session/i;
export function mask(value) {
  if (value === null || value === undefined || value === '') return value;
  const s = String(value);
  return s.length <= 4 ? '****' : s.slice(0, 2) + '****' + s.slice(-2);
}
export function redact(obj) {
  if (Array.isArray(obj)) return obj.map(redact);
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = SECRET_KEYS.test(k) ? (v ? '********' : v) : redact(v);
    }
    return out;
  }
  if (typeof obj === 'string') {
    return obj
      .replace(/(Authorization:\s*Bearer\s+)\S+/gi, '$1********')
      .replace(/(Cookie:\s*)[^\r\n]+/gi, '$1********')
      .replace(/(password["']?\s*[:=]\s*["']?)[^"'\s,;]+/gi, '$1********');
  }
  return obj;
}
export function safeLog(...args) {
  // All application logging goes through here so secrets never reach logs (§45).
  console.log(...args.map(a => (typeof a === 'string' ? redact(a) : JSON.stringify(redact(a)))));
}

// ---------- SSRF protection (spec §44, §76) ----------
// Blocks localhost, loopback, RFC1918, link-local, CGNAT, multicast, unspecified
// and cloud-metadata addresses. DNS is resolved and every A/AAAA record checked
// (DNS-rebinding defence: the validated IP is what the fetcher connects to).
function ipToInt(ip) {
  const p = ip.split('.').map(Number);
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}
export function isPrivateIp(ip) {
  if (!net.isIP(ip)) return false;
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')) return true; // fe80::/10
    if (v.startsWith('fc') || v.startsWith('fd')) return true; // fc00::/7 unique-local
    if (v.startsWith('ff')) return true; // multicast
    if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7)); // IPv4-mapped
    return false;
  }
  const n = ipToInt(ip);
  const inRange = (base, bits) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) === (ipToInt(base) & mask);
  };
  return (
    inRange('127.0.0.0', 8) ||        // loopback
    inRange('10.0.0.0', 8) ||         // RFC1918
    inRange('172.16.0.0', 12) ||      // RFC1918
    inRange('192.168.0.0', 16) ||     // RFC1918
    inRange('169.254.0.0', 16) ||     // link-local (incl. 169.254.169.254 metadata)
    inRange('100.64.0.0', 10) ||      // CGNAT
    inRange('0.0.0.0', 8) ||          // unspecified / "this network"
    inRange('192.0.0.0', 24) ||       // IETF protocol assignments
    inRange('198.18.0.0', 15) ||      // benchmarking
    inRange('224.0.0.0', 4) ||        // multicast
    inRange('240.0.0.0', 4)            // reserved
  );
}

export class SsrfError extends Error {
  constructor(message) { super(message); this.code = 'SSRF_BLOCKED'; }
}

function hostAllowlisted(hostname) {
  return config.ssrfAllowlist.some(entry => {
    if (entry === hostname) return true;
    if (entry.startsWith('*.')) return hostname.endsWith(entry.slice(1));
    return false;
  });
}

/**
 * Validate a URL for crawling. Returns { url, ips } where ips are the validated
 * addresses the HTTP layer should pin the connection to.
 * Throws SsrfError for blocked targets.
 */
export async function validateUrlForFetch(rawUrl, { allowPrivate = config.allowPrivateNetworks } = {}) {
  let u;
  try { u = new URL(rawUrl); } catch { throw new SsrfError(`Invalid URL: ${rawUrl}`); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new SsrfError(`Unsupported scheme: ${u.protocol}`);
  if (u.username || u.password) throw new SsrfError('URLs with embedded credentials are not allowed');
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) throw new SsrfError('URL has no host');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    if (!allowPrivate && !hostAllowlisted(host)) throw new SsrfError(`Blocked internal hostname: ${host}`);
  }
  let ips = [];
  if (net.isIP(host)) {
    ips = [host];
  } else {
    try {
      const [a, aaaa] = await Promise.all([
        dns.resolve4(host).catch(() => []),
        dns.resolve6(host).catch(() => []),
      ]);
      ips = [...a, ...aaaa];
    } catch { /* resolution failure handled by fetcher as DNS_FAILURE */ }
  }
  if (!allowPrivate && !hostAllowlisted(host)) {
    for (const ip of ips) {
      if (isPrivateIp(ip)) throw new SsrfError(`Blocked: ${host} resolves to private address ${ip}`);
    }
  }
  return { url: u, ips };
}

// ---------- Path safety (spec §78 path/zip traversal tests) ----------
export function safeJoin(base, ...parts) {
  const resolved = path.resolve(base, ...parts);
  const root = path.resolve(base);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`Path traversal blocked: ${parts.join('/')}`);
  }
  return resolved;
}

// Map a URL path to a safe local file path inside the snapshot site directory.
export function urlPathToLocalPath(urlPath, contentType = '') {
  let p = decodeURIComponent(urlPath || '/');
  p = p.replace(/\\/g, '/');
  if (p === '/' || p === '') p = '/index.html';
  else if (!/\.[a-zA-Z0-9]{1,10}$/.test(p)) {
    p = p.endsWith('/') ? p + 'index.html' : p + '/index.html';
  }
  const segments = p.split('/').filter(s => s && s !== '.' && s !== '..');
  return segments.join('/') || 'index.html';
}
