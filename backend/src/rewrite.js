// URL normalization (spec §14) and smart URL rewriting (spec §15, §17).
import path from 'node:path';

/**
 * Canonicalise a URL: resolve against base, lowercase scheme/host, drop
 * fragment, sort query params, normalise dot-segments. The canonical URL is
 * the asset identity.
 */
export function normalizeUrl(raw, base) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:') ||
      trimmed.startsWith('javascript:') || trimmed.startsWith('mailto:') ||
      trimmed.startsWith('tel:') || trimmed.startsWith('#')) return null;
  let u;
  try { u = new URL(trimmed, base); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  u.protocol = u.protocol.toLowerCase();
  u.hostname = u.hostname.toLowerCase();
  u.hash = '';
  // Remove default ports
  if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) u.port = '';
  // Sort query parameters for a stable identity
  if (u.search) {
    const params = [...u.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    u.search = '';
    for (const [k, v] of params) u.searchParams.append(k, v);
  }
  return u.toString();
}

/** Split a reference into URL part + preserved fragment (spec §20 SVG sprites). */
export function splitFragment(ref) {
  const i = String(ref).indexOf('#');
  return i === -1 ? { url: String(ref), fragment: '' } : { url: String(ref).slice(0, i), fragment: String(ref).slice(i) };
}

/**
 * Compute the local relative reference from a document at `fromLocalPath`
 * (e.g. "pages/about.html") to a downloaded asset at `toLocalPath`
 * (e.g. "assets/logo.png"). The rewrite engine understands filesystem depth.
 */
export function relativeRef(fromLocalPath, toLocalPath) {
  const fromDir = path.posix.dirname(fromLocalPath);
  let rel = path.posix.relative(fromDir === '.' ? '' : fromDir, toLocalPath);
  if (!rel.startsWith('.')) rel = './' + rel;
  return rel;
}

/** Parse a srcset attribute into [{ url, descriptor }] (spec §17). */
export function parseSrcset(srcset) {
  const out = [];
  if (!srcset) return out;
  // Split on commas that are not inside data: URLs
  const parts = String(srcset).split(/,(?![^()]*\))/).map(s => s.trim()).filter(Boolean);
  for (const part of parts) {
    const m = part.match(/^(\S+)(?:\s+(.+))?$/);
    if (m) out.push({ url: m[1], descriptor: (m[2] || '').trim() });
  }
  return out;
}

/** Rebuild a srcset with rewritten URLs, preserving descriptors (§17). */
export function buildSrcset(entries) {
  return entries.map(e => e.descriptor ? `${e.url} ${e.descriptor}` : e.url).join(', ');
}

/** Rewrite every url(...) in CSS text using the supplied resolver (§18). */
export function rewriteCssUrls(css, resolve) {
  return String(css).replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]+))\s*\)/gi,
    (whole, dq, sq, bare) => {
      const ref = (dq ?? sq ?? bare ?? '').trim();
      const rewritten = resolve(ref);
      return rewritten === null || rewritten === undefined ? whole : `url("${rewritten}")`;
    });
}

/** Rewrite url(...) references inside inline style attributes / <style> blocks (§19). */
export function rewriteInlineCss(text, resolve) {
  return rewriteCssUrls(text, resolve);
}
