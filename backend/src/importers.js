// Fetch / curl import (spec §8): parse a pasted fetch() or curl command into a
// RequestConfiguration. Sensitive values are masked in the UI and never logged.
import { redact } from './security.js';

export function parseFetchImport(text) {
  const src = String(text || '').trim();
  if (!src) throw new Error('Empty import');
  if (/^\s*curl\b/.test(src)) return parseCurl(src);
  if (/\bfetch\s*\(/.test(src)) return parseFetch(src);
  // Bare URL fallback
  if (/^https?:\/\//.test(src)) return { url: src.split(/\s+/)[0], method: 'GET', headers: {}, cookies: [], body: null, contentType: null, referrer: null, userAgent: null };
  throw new Error('Unrecognised import: expected fetch(...) or curl ...');
}

function parseFetch(src) {
  const urlMatch = src.match(/\bfetch\s*\(\s*["'`]([^"'`]+)["'`]/);
  if (!urlMatch) throw new Error('Could not find URL in fetch() call');
  const url = urlMatch[1];
  const cfg = { url, method: 'GET', headers: {}, cookies: [], body: null, contentType: null, referrer: null, userAgent: null };
  // Options object: { method: 'POST', headers: {...}, body: '...' }
  const optsMatch = src.match(/\bfetch\s*\([^,]+,\s*(\{[\s\S]*\})\s*\)/);
  if (optsMatch) {
    const opts = optsMatch[1];
    const method = opts.match(/method\s*:\s*["'`]([A-Z]+)["'`]/i);
    if (method) cfg.method = method[1].toUpperCase();
    const headersBlock = opts.match(/headers\s*:\s*\{([\s\S]*?)\}/);
    if (headersBlock) {
      const re = /["']?([A-Za-z0-9_-]+)["']?\s*:\s*["'`]([^"'`]*)["'`]/g;
      let m;
      while ((m = re.exec(headersBlock[1])) !== null) cfg.headers[m[1]] = m[2];
    }
    const bodyMatch = opts.match(/body\s*:\s*["'`]([\s\S]*?)["'`]\s*[,}]/);
    if (bodyMatch) cfg.body = bodyMatch[1];
  }
  return finalize(cfg);
}

function parseCurl(src) {
  // Tokenise respecting quotes
  const tokens = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(src)) !== null) tokens.push(m[1] ?? m[2] ?? m[3]);
  const cfg = { url: null, method: 'GET', headers: {}, cookies: [], body: null, contentType: null, referrer: null, userAgent: null };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'curl') continue;
    if (t === '-X' || t === '--request') { cfg.method = (tokens[++i] || 'GET').toUpperCase(); continue; }
    if (t === '-H' || t === '--header') {
      const h = tokens[++i] || '';
      const idx = h.indexOf(':');
      if (idx > 0) cfg.headers[h.slice(0, idx).trim()] = h.slice(idx + 1).trim();
      continue;
    }
    if (t === '-d' || t === '--data' || t === '--data-raw' || t === '--data-binary') { cfg.body = tokens[++i] || ''; if (cfg.method === 'GET') cfg.method = 'POST'; continue; }
    if (t === '-b' || t === '--cookie') { cfg.headers.Cookie = tokens[++i] || ''; continue; }
    if (t === '-A' || t === '--user-agent') { cfg.userAgent = tokens[++i] || ''; continue; }
    if (t === '-e' || t === '--referer') { cfg.referrer = tokens[++i] || ''; continue; }
    if (t === '-o' || t === '--output' || t === '-I' || t === '--head' || t.startsWith('-')) continue;
    if (/^https?:\/\//.test(t) && !cfg.url) cfg.url = t;
  }
  if (!cfg.url) throw new Error('Could not find URL in curl command');
  return finalize(cfg);
}

function finalize(cfg) {
  // Extract cookies from Cookie header into structured jar entries (spec §9)
  const cookieHeader = cfg.headers.Cookie || cfg.headers.cookie;
  if (cookieHeader) {
    for (const pair of String(cookieHeader).split(';')) {
      const eq = pair.indexOf('=');
      if (eq > 0) cfg.cookies.push({ name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim() });
    }
  }
  cfg.contentType = cfg.headers['Content-Type'] || cfg.headers['content-type'] || null;
  cfg.userAgent = cfg.userAgent || cfg.headers['User-Agent'] || cfg.headers['user-agent'] || null;
  cfg.referrer = cfg.referrer || cfg.headers.Referer || cfg.headers.referer || null;
  // Masked view for UI/logs — secrets never leave the server in clear text (§8)
  cfg.masked = redact({ ...cfg, headers: cfg.headers, cookies: cfg.cookies.map(c => ({ ...c, value: '********' })) });
  return cfg;
}
