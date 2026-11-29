// Unit tests (spec §78): URL normalization, CSS/HTML/SRCSET parsing, SVG
// rewriting, URL rewriting, hashing, SSRF, secret masking, import parsing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUrl, relativeRef, parseSrcset, buildSrcset, rewriteCssUrls } from '../src/rewrite.js';
import { discoverHtml, discoverCss, discoverSvg, discoverJs, rewriteHtml, rewriteCss, rewriteSvg } from '../src/discovery.js';
import { classifyAsset, AssetType } from '../src/classifier.js';
import { sha256, createZip, createTarGz } from '../src/storage.js';
import { isPrivateIp, encryptSecret, decryptSecret, redact, urlPathToLocalPath, safeJoin } from '../src/security.js';
import { parseFetchImport } from '../src/importers.js';
import { CookieJar } from '../src/fetcher.js';

test('URL normalization: canonical identity', () => {
  assert.equal(normalizeUrl('/images/a.png', 'https://example.com/pages/'), 'https://example.com/images/a.png');
  assert.equal(normalizeUrl('../images/a.png', 'https://example.com/pages/deep/'), 'https://example.com/pages/images/a.png');
  assert.equal(normalizeUrl('//cdn.example.com/a.png', 'https://example.com/'), 'https://cdn.example.com/a.png');
  assert.equal(normalizeUrl('HTTPS://EXAMPLE.COM:443/A.PNG#frag'), 'https://example.com/A.PNG');
  assert.equal(normalizeUrl('https://example.com/a?b=2&a=1'), 'https://example.com/a?a=1&b=2');
  assert.equal(normalizeUrl('data:image/png;base64,xxx'), null);
  assert.equal(normalizeUrl('mailto:a@b.c'), null);
});

test('relativeRef understands filesystem depth', () => {
  assert.equal(relativeRef('index.html', 'assets/logo.png'), './assets/logo.png');
  assert.equal(relativeRef('pages/about.html', 'assets/logo.png'), '../assets/logo.png');
  assert.equal(relativeRef('pages/deep/x.html', 'css/main.css'), '../../css/main.css');
});

test('srcset parsing preserves descriptors', () => {
  const entries = parseSrcset('image-small.jpg 480w, image-medium.jpg 768w, image-large.jpg 1200w');
  assert.equal(entries.length, 3);
  assert.equal(entries[1].descriptor, '768w');
  assert.equal(buildSrcset(entries.map(e => ({ ...e, url: '../assets/' + e.url }))),
    '../assets/image-small.jpg 480w, ../assets/image-medium.jpg 768w, ../assets/image-large.jpg 1200w');
});

test('HTML discovery covers spec tags/attrs', () => {
  const html = `<img src="/a.png" srcset="/s.jpg 480w, /l.jpg 1200w" data-src="/lazy.png">
    <script src="/js/app.js"></script><link rel="stylesheet" href="/css/main.css">
    <video poster="/p.jpg" src="/v.mp4"></video><iframe src="/frame.html"></iframe>
    <a href="/about">About</a><div style="background-image:url('/bg.png')"></div>
    <style>.x{background:url(/inline.png)}</style>
    <svg><use href="sprite.svg#icon"></use></svg>`;
  const refs = discoverHtml(html, 'https://example.com/');
  const urls = refs.map(r => r.ref);
  for (const expected of ['/a.png', '/s.jpg', '/l.jpg', '/lazy.png', '/js/app.js', '/css/main.css', '/p.jpg', '/v.mp4', '/frame.html', '/about', '/bg.png', '/inline.png', 'sprite.svg#icon']) {
    assert.ok(urls.includes(expected), `missing ${expected} in ${urls}`);
  }
});

test('HTML rewriting produces local relative paths', () => {
  const html = `<img src="https://example.com/images/logo.png"><script src="/js/app.js"></script>`;
  const out = rewriteHtml(html, 'https://example.com/', (ref) => {
    const canon = normalizeUrl(ref, 'https://example.com/');
    if (canon === 'https://example.com/images/logo.png') return '../assets/images/logo.png';
    if (canon === 'https://example.com/js/app.js') return '../js/app.js';
    return null;
  });
  assert.ok(out.includes('src="../assets/images/logo.png"'));
  assert.ok(out.includes('src="../js/app.js"'));
});

test('CSS discovery + rewriting incl. @font-face and @import', () => {
  const css = `@import url("theme.css"); @font-face{src:url("../fonts/font.woff2")} .a{background-image:url("https://example.com/bg.png")}`;
  const refs = discoverCss(css);
  assert.ok(refs.some(r => r.ref === 'theme.css'));
  assert.ok(refs.some(r => r.ref === '../fonts/font.woff2'));
  const out = rewriteCss(css, (ref) => ref === 'https://example.com/bg.png' ? '../assets/bg.png' : null);
  assert.ok(out.includes('url("../assets/bg.png")'));
  assert.ok(out.includes('url("../fonts/font.woff2")')); // unresolved left intact
});

test('SVG rewriting preserves fragments and xlink', () => {
  const svg = `<svg><use href="sprite.svg#logo"></use><use xlink:href="/icons.svg#menu"></use></svg>`;
  const refs = discoverSvg(svg);
  assert.equal(refs.length, 2);
  const out = rewriteSvg(svg, (ref) => ref === 'sprite.svg#logo' ? '../assets/sprite.svg#logo' : null);
  assert.ok(out.includes('href="../assets/sprite.svg#logo"'));
  assert.ok(out.includes('xlink:href="/icons.svg#menu"'));
});

test('JS static pattern discovery', () => {
  const js = `fetch("/api/data"); import("/chunks/x.js"); const u = new URL("/img.png", import.meta.url);`;
  const refs = discoverJs(js);
  assert.ok(refs.some(r => r.ref === '/api/data'));
  assert.ok(refs.some(r => r.ref === '/chunks/x.js'));
  assert.ok(refs.some(r => r.ref === '/img.png'));
});

test('asset classification by content-type, extension, signature', () => {
  assert.equal(classifyAsset('https://x/a', 'text/css'), AssetType.CSS);
  assert.equal(classifyAsset('https://x/a.woff2', ''), AssetType.FONT);
  assert.equal(classifyAsset('https://x/a', 'image/svg+xml'), AssetType.SVG);
  assert.equal(classifyAsset('https://x/a', '', Buffer.from([0x89, 0x50, 0x4e, 0x47])), AssetType.IMAGE);
  assert.equal(classifyAsset('https://x/a', 'application/wasm'), AssetType.WASM);
  assert.equal(classifyAsset('https://x/a.unknown', ''), AssetType.OTHER);
});

test('SHA-256 hashing + ZIP/TAR.GZ packaging', () => {
  assert.equal(sha256(Buffer.from('hello')), '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  const zip = createZip([{ name: 'index.html', data: Buffer.from('<h1>hi</h1>') }]);
  assert.equal(zip.subarray(0, 4).toString('hex'), '504b0304'); // PK\x03\x04
  const tgz = createTarGz([{ name: 'index.html', data: Buffer.from('x') }]);
  assert.equal(tgz[0], 0x1f); assert.equal(tgz[1], 0x8b); // gzip magic
});

test('SSRF: private ranges blocked, public allowed', () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '172.16.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fe80::1', 'fd00::1', '0.0.0.0']) {
    assert.ok(isPrivateIp(ip), `${ip} should be private`);
  }
  for (const ip of ['8.8.8.8', '93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']) {
    assert.ok(!isPrivateIp(ip), `${ip} should be public`);
  }
});

test('secret encryption round-trip + redaction', () => {
  const enc = encryptSecret('hunter2');
  assert.notEqual(enc, 'hunter2');
  assert.equal(decryptSecret(enc), 'hunter2');
  const redacted = redact({ password: 'x', nested: { Authorization: 'Bearer abc' }, msg: 'Cookie: session=abc' });
  assert.equal(redacted.password, '********');
  assert.ok(!JSON.stringify(redacted).includes('abc'));
});

test('path traversal protection', () => {
  assert.throws(() => safeJoin('/data/site', '../../etc/passwd'));
  assert.equal(urlPathToLocalPath('/'), 'index.html');
  assert.equal(urlPathToLocalPath('/about/'), 'about/index.html');
  assert.equal(urlPathToLocalPath('/css/main.css'), 'css/main.css');
});

test('fetch/curl import parsing with masking', () => {
  const curl = parseFetchImport(`curl 'https://example.com/api/data' -H 'Authorization: Bearer secret123' -H 'Cookie: session=abc' -X POST -d '{"a":1}'`);
  assert.equal(curl.url, 'https://example.com/api/data');
  assert.equal(curl.method, 'POST');
  assert.equal(curl.headers.Authorization, 'Bearer secret123');
  assert.equal(curl.cookies.length, 1);
  assert.ok(!JSON.stringify(curl.masked).includes('secret123'));
  const f = parseFetchImport(`fetch("https://example.com/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })`);
  assert.equal(f.method, 'POST');
  assert.equal(f.contentType, 'application/json');
});

test('cookie jar isolation + domain matching', () => {
  const jar = new CookieJar([{ name: 'a', value: '1', domain: 'example.com', path: '/' }]);
  assert.equal(jar.headerFor('https://example.com/x'), 'a=1');
  assert.equal(jar.headerFor('https://other.com/x'), '');
  jar.absorb(['b=2; Path=/; HttpOnly'], 'https://example.com/login');
  assert.ok(jar.headerFor('https://example.com/').includes('b=2'));
});
