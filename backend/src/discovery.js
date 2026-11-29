// Asset discovery (spec §16–§22): HTML tags/attributes, srcset, data attributes,
// inline CSS, <style> blocks, CSS url()/@import, SVG <use>, JS static patterns.
// The same scanners drive both discovery and rewriting so the two never drift.
import { parseSrcset, buildSrcset, rewriteCssUrls } from './rewrite.js';

export const DEFAULT_DATA_ATTRS = [
  'data-src', 'data-srcset', 'data-original', 'data-lazy-src', 'data-lazy',
  'data-background', 'data-bg', 'data-image',
];

// tag -> attributes that reference resources (spec §16)
const TAG_ATTRS = {
  img: ['src', 'srcset', 'poster'],
  script: ['src'],
  link: ['href'],
  source: ['src', 'srcset'],
  video: ['src', 'poster'],
  audio: ['src'],
  iframe: ['src'],
  object: ['data'],
  embed: ['src'],
  track: ['src'],
  input: ['src'],
  image: ['href', 'xlink:href'],
  use: ['href', 'xlink:href'],
  a: ['href'],
  area: ['href'],
  form: ['action'],
  blockquote: ['cite'],
  q: ['cite'],
  ins: ['cite'],
  del: ['cite'],
};

const SRCSET_ATTRS = new Set(['srcset', 'data-srcset']);
const TAG_RE = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^<>]*)>/g;
const ATTR_RE = /([a-zA-Z_:][a-zA-Z0-9_:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

function eachTag(html, fn) {
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(html)) !== null) {
    fn(m[1].toLowerCase(), m[2] || '', m.index, m[0].length);
  }
}

function eachAttr(attrText, fn) {
  ATTR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_RE.exec(attrText)) !== null) {
    const name = m[1].toLowerCase();
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    fn(name, value, m.index, m[0].length);
  }
}

/**
 * Discover references in an HTML document.
 * Returns [{ ref, kind, tag, attr }] where kind is 'page' | 'asset' | 'css' ...
 */
export function discoverHtml(html, baseUrl, { customDataAttrs = [] } = {}) {
  const refs = [];
  const dataAttrs = new Set([...DEFAULT_DATA_ATTRS, ...customDataAttrs.map(a => a.toLowerCase())]);
  eachTag(html, (tag, attrText) => {
    const wanted = TAG_ATTRS[tag] || [];
    eachAttr(attrText, (name, value) => {
      if (!value) return;
      if (SRCSET_ATTRS.has(name)) {
        for (const e of parseSrcset(value)) refs.push({ ref: e.url, kind: 'asset', tag, attr: name });
      } else if (wanted.includes(name)) {
        const kind = tag === 'a' || tag === 'area' ? 'page' : (tag === 'link' ? 'asset' : 'asset');
        refs.push({ ref: value, kind, tag, attr: name });
      } else if (dataAttrs.has(name)) {
        if (name === 'data-srcset') {
          for (const e of parseSrcset(value)) refs.push({ ref: e.url, kind: 'asset', tag, attr: name });
        } else {
          refs.push({ ref: value, kind: 'asset', tag, attr: name });
        }
      } else if (name === 'style') {
        for (const ref of extractCssUrls(value)) refs.push({ ref, kind: 'asset', tag, attr: 'style' });
      }
    });
  });
  // <style> blocks
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let sm;
  while ((sm = styleRe.exec(html)) !== null) {
    for (const ref of extractCssUrls(sm[1])) refs.push({ ref, kind: 'asset', tag: 'style', attr: 'css' });
    for (const ref of extractCssImports(sm[1])) refs.push({ ref, kind: 'asset', tag: 'style', attr: '@import' });
  }
  return refs;
}

export function extractCssUrls(css) {
  const out = [];
  const re = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]+))\s*\)/gi;
  let m;
  while ((m = re.exec(String(css))) !== null) {
    const v = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (v) out.push(v);
  }
  return out;
}
export function extractCssImports(css) {
  const out = [];
  const re = /@import\s+(?:url\(\s*)?["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(String(css))) !== null) out.push(m[1]);
  return out;
}

/** Discover references in a CSS document (§18). */
export function discoverCss(css) {
  return [...extractCssUrls(css), ...extractCssImports(css)]
    .map(ref => ({ ref, kind: 'asset', tag: 'css', attr: 'url()' }));
}

/** Discover references in an SVG document (§20): <use href/xlink:href>, <image>. */
export function discoverSvg(svg) {
  const refs = [];
  const re = /<(use|image)\b([^<>]*)>/gi;
  let m;
  while ((m = re.exec(String(svg))) !== null) {
    eachAttr(m[2], (name, value) => {
      if ((name === 'href' || name === 'xlink:href') && value) refs.push({ ref: value, kind: 'asset', tag: m[1].toLowerCase(), attr: name });
    });
  }
  return refs;
}

/**
 * Obvious static resource references in JavaScript (spec §22). Dynamic URL
 * construction is captured via browser network interception instead.
 */
export function discoverJs(js) {
  const refs = [];
  const patterns = [
    /\bfetch\s*\(\s*["'`]([^"'`]+)["'`]/g,
    /\bimport\s*\(\s*["'`]([^"'`]+)["'`]/g,
    /\bimport\s+["'`]([^"'`]+)["'`]/g,
    /\bnew\s+URL\s*\(\s*["'`]([^"'`]+)["'`]/g,
    /\baxios\s*\.\s*(?:get|post|put|delete)\s*\(\s*["'`]([^"'`]+)["'`]/g,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(String(js))) !== null) {
      const v = m[1];
      if (v && !v.includes('${') && !v.startsWith('data:')) refs.push({ ref: v, kind: 'asset', tag: 'script', attr: 'js-static' });
    }
  }
  return refs;
}

// ---------------- Rewriting ----------------

/**
 * Rewrite an HTML document: every discovered reference that `resolve(ref)`
 * maps to a local path is replaced with the relative local reference.
 * resolve() receives the raw reference and returns the rewritten reference
 * (including any preserved fragment) or null to leave it unchanged.
 */
export function rewriteHtml(html, baseUrl, resolve, { customDataAttrs = [] } = {}) {
  const dataAttrs = new Set([...DEFAULT_DATA_ATTRS, ...customDataAttrs.map(a => a.toLowerCase())]);
  // Rewrite <style> blocks first (they contain no tag-attribute overlap)
  let out = String(html).replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi,
    (whole, attrs, css) => `<style${attrs}>${rewriteCssUrls(css, resolve)}</style>`);

  out = out.replace(TAG_RE, (wholeTag, tagName, attrText) => {
    const tag = tagName.toLowerCase();
    const wanted = TAG_ATTRS[tag] || [];
    const newAttrText = attrText.replace(ATTR_RE, (wholeAttr, attrName, dq, sq, bare) => {
      const name = attrName.toLowerCase();
      const value = dq ?? sq ?? bare ?? '';
      if (!value) return wholeAttr;
      const quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '';
      const wrap = v => `${attrName}=${quote}${v}${quote}`;
      if (SRCSET_ATTRS.has(name)) {
        const entries = parseSrcset(value).map(e => ({ ...e, url: resolve(e.url) ?? e.url }));
        return wrap(buildSrcset(entries));
      }
      if (wanted.includes(name) || dataAttrs.has(name)) {
        const rewritten = resolve(value);
        return rewritten === null || rewritten === undefined ? wholeAttr : wrap(rewritten);
      }
      if (name === 'style') {
        return wrap(rewriteCssUrls(value, resolve));
      }
      return wholeAttr;
    });
    return `<${tagName}${newAttrText}>`;
  });
  return out;
}

/** Rewrite a CSS document (§18). */
export function rewriteCss(css, resolve) {
  return rewriteCssUrls(css, resolve);
}

/** Rewrite an SVG document, preserving fragments and namespaces (§20). */
export function rewriteSvg(svg, resolve) {
  return String(svg).replace(/<(use|image)\b([^<>]*)>/gi, (whole, tag, attrText) => {
    const newAttrText = attrText.replace(ATTR_RE, (wholeAttr, attrName, dq, sq, bare) => {
      const name = attrName.toLowerCase();
      const value = dq ?? sq ?? bare ?? '';
      if ((name === 'href' || name === 'xlink:href') && value) {
        const rewritten = resolve(value);
        if (rewritten !== null && rewritten !== undefined) {
          const quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '';
          return `${attrName}=${quote}${rewritten}${quote}`;
        }
      }
      return wholeAttr;
    });
    return `<${tag}${newAttrText}>`;
  });
}
