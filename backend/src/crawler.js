// Crawl pipeline (spec §7 phases 1–8, §14–§41): fetch -> parse -> queue ->
// recursive crawl -> rewrite -> validate -> package. Errors never abort the
// whole crawl (§40); retries use exponential backoff (§41).
import fs from 'node:fs';
import { store, uid, now } from './store.js';
import { Storage, createZip, createTarGz } from './storage.js';
import { fetchWithRetries, FetchError, ErrorCategory, CookieJar, RobotsPolicy, HostLimiter } from './fetcher.js';
import { normalizeUrl, splitFragment, relativeRef } from './rewrite.js';
import { classifyAsset, AssetType, isPageType } from './classifier.js';
import { discoverHtml, discoverCss, discoverSvg, discoverJs, rewriteHtml, rewriteCss, rewriteSvg } from './discovery.js';
import { urlPathToLocalPath, safeLog, redact } from './security.js';
import { config } from './config.js';
import { browserClient } from './browserClient.js';

const storage = new Storage();

export const DEFAULT_CRAWL_CONFIG = {
  maxDepth: 3,
  maxPages: 500,
  maxAssets: 5000,
  maxBytes: 500 * 1024 * 1024,
  maxFileSize: 50 * 1024 * 1024,
  maxDurationSeconds: 3600,
  maxRedirects: 10,
  followExternalLinks: false,
  maxExternalDomains: 5,
  followRedirects: true,
  resources: { html: true, css: true, javascript: true, images: true, fonts: true, svg: true, media: true },
  enableJavaScript: false,
  browser: 'chromium',
  viewport: { width: 1920, height: 1080 },
  proxyId: null,
  minDelayMs: 500,
  maxDelayMs: 1500,
  perHostConcurrency: 2,
  concurrency: 8,
  includePatterns: [],
  excludePatterns: [],
  customHeaders: {},
  cookies: [],
  robotsMode: 'RESPECT_ROBOTS',
  timeoutMs: 30000,
  maxRetries: 3,
  userAgent: 'WebsiteCloser/1.0',
  customDataAttrs: [],
  allowPrivateNetworks: false,
};

function globToRegExp(glob) {
  const esc = String(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp('^' + esc + '$', 'i');
}
function matchesAny(patterns, value) {
  return (patterns || []).some(p => {
    if (p.startsWith('regex:')) return new RegExp(p.slice(6), 'i').test(value);
    return globToRegExp(p).test(value);
  });
}
function resourceEnabled(resources, type) {
  switch (type) {
    case AssetType.HTML: return resources.html !== false;
    case AssetType.CSS: return resources.css !== false;
    case AssetType.JAVASCRIPT: return resources.javascript !== false;
    case AssetType.IMAGE: case AssetType.SVG: return resources.images !== false && resources.svg !== false;
    case AssetType.FONT: return resources.fonts !== false;
    case AssetType.VIDEO: case AssetType.AUDIO: return resources.media !== false;
    default: return true;
  }
}

const CHALLENGE_MARKERS = ['cf-challenge', 'just a moment', 'attention required', 'cf-turnstile', 'challenge-platform', 'perimeterx', 'datadome'];

export class Crawler {
  constructor({ onProgress, onLog, signal } = {}) {
    this.onProgress = onProgress || (() => {});
    this.onLog = onLog || (() => {});
    this.signal = signal;
    this.stats = null;
    this.aborted = false;
  }

  log(level, message) {
    safeLog(`[${level}] ${message}`);
    this.onLog?.({ level, message, timestamp: now() });
  }
  checkAbort() {
    if (this.signal?.aborted || this.aborted) throw Object.assign(new Error('Crawl cancelled'), { code: 'CANCELLED' });
  }

  async run(project, crawlConfig, { snapshotId, jobId }) {
    const cfg = { ...DEFAULT_CRAWL_CONFIG, ...crawlConfig, resources: { ...DEFAULT_CRAWL_CONFIG.resources, ...(crawlConfig.resources || {}) } };
    const startedAt = now();
    const rootUrl = normalizeUrl(project.rootUrl);
    if (!rootUrl) throw new Error(`Invalid root URL: ${project.rootUrl}`);
    const rootOrigin = new URL(rootUrl).origin;
    const rootHost = new URL(rootUrl).hostname;

    this.stats = {
      pages: 0, assets: 0, bytes: 0, failed: 0, blocked: 0, skipped: 0,
      html: 0, css: 0, js: 0, images: 0, fonts: 0, svg: 0, media: 0,
      queuePending: 0, queueActive: 0, queueComplete: 0, requestsPerSecond: 0, avgLatencyMs: 0,
    };
    const t0 = Date.now();
    let requestCount = 0, latencyTotal = 0;

    // Phase 1: initialise (proxy, cookies, HTTP client, browser context, state)
    const proxy = cfg.proxyId ? store.find('proxies', p => p.id === cfg.proxyId) : null;
    const jar = new CookieJar([
      ...store.filter('cookies', c => c.projectId === project.id).map(c => ({ ...c, value: c.value })),
      ...(cfg.cookies || []),
    ]);
    const limiter = new HostLimiter({
      minDelayMs: cfg.minDelayMs, maxDelayMs: cfg.maxDelayMs,
      perHostConcurrency: cfg.perHostConcurrency, globalConcurrency: cfg.concurrency,
    });
    const robots = new RobotsPolicy(cfg.robotsMode);
    const fetchFn = (u, o = {}) => fetchWithRetries(u, { ...o, jar, proxy, limiter, robots, timeoutMs: cfg.timeoutMs, maxRetries: cfg.maxRetries, maxBytes: cfg.maxFileSize, userAgent: cfg.userAgent, signal: this.signal, allowPrivate: cfg.allowPrivateNetworks });
    if (cfg.robotsMode === 'RESPECT_ROBOTS') await robots.load(rootOrigin, fetchFn).catch(() => {});

    const seen = new Map(); // canonical url -> url record
    const queue = [];       // { url, depth, kind }
    const externalHosts = new Set([rootHost]);
    const enqueue = (url, depth, kind) => {
      const canon = normalizeUrl(url, rootUrl);
      if (!canon) return false;
      if (seen.has(canon)) return false;
      const u = new URL(canon);
      const isExternal = u.hostname !== rootHost;
      if (isExternal) {
        if (!cfg.followExternalLinks) { this.stats.skipped++; return false; }
        if (!externalHosts.has(u.hostname)) {
          if (externalHosts.size > cfg.maxExternalDomains) { this.stats.skipped++; return false; }
          externalHosts.add(u.hostname);
        }
      }
      if (matchesAny(cfg.excludePatterns, canon) || matchesAny(cfg.excludePatterns, u.pathname)) { this.stats.skipped++; return false; }
      if (cfg.includePatterns?.length && !matchesAny(cfg.includePatterns, canon) && !matchesAny(cfg.includePatterns, u.pathname) && kind === 'page') { this.stats.skipped++; return false; }
      seen.set(canon, { id: uid('url_'), snapshotId, url: canon, normalizedUrl: canon, depth, kind, status: 'QUEUED', contentType: null, httpStatus: null, assetId: null, localPath: null, error: null, redirects: [] });
      queue.push({ url: canon, depth, kind });
      this.stats.queuePending = queue.length;
      return true;
    };

    enqueue(rootUrl, 0, 'page');
    this.log('INFO', `Crawl initialised for ${rootUrl} (depth=${cfg.maxDepth}, maxPages=${cfg.maxPages}, JS=${cfg.enableJavaScript}, external=${cfg.followExternalLinks})`);

    const downloaded = new Map(); // canonical url -> { body, contentType, type, localPath, hash }
    const refs = [];              // asset graph edges { sourceUrl, targetUrl, originalReference, rewrittenReference }
    const errors = [];
    let bytesTotal = 0;
    let status = 'COMPLETE';

    const recordError = (url, err) => {
      const rec = {
        id: uid('err_'), snapshotId, url, timestamp: now(),
        type: err instanceof FetchError ? err.category : (err.code === 'CANCELLED' ? 'CANCELLED' : ErrorCategory.HTTP_ERROR),
        status: err.status ?? null, message: String(err.message || err),
      };
      errors.push(rec);
      this.stats.failed++;
      this.log('ERROR', `${rec.type} ${url} — ${rec.message}`);
      const row = seen.get(url);
      if (row) { row.status = 'FAILED'; row.error = rec.message; }
    };

    const storeAsset = (url, body, contentType, type) => {
      const { hash, deduplicated } = storage.putObject(body);
      const row = seen.get(url);
      const asset = store.find('assets', a => a.hash === hash && a.contentType === contentType) || store.insert('assets', {
        id: uid('asset_'), hash, contentType, size: body.length, storagePath: storage.objectPath(hash), deduplicated,
      });
      if (row) { row.assetId = asset.id; row.status = 'STORED'; row.contentType = contentType; }
      return { hash, asset };
    };

    const assignLocalPath = (url) => {
      const u = new URL(url);
      let local = urlPathToLocalPath(u.pathname, '');
      if (u.search) {
        const q = Buffer.from(u.search).toString('base64url').slice(0, 8);
        const ext = local.match(/\.[a-zA-Z0-9]+$/)?.[0] || '';
        local = local.replace(/\.[a-zA-Z0-9]+$/, '') + '.' + q + ext;
      }
      // collision handling
      const used = new Set([...downloaded.values()].map(d => d.localPath));
      if (used.has(local)) {
        const ext = local.match(/\.[a-zA-Z0-9]+$/)?.[0] || '';
        const base = local.replace(/\.[a-zA-Z0-9]+$/, '');
        let i = 2;
        while (used.has(`${base}-${i}${ext}`)) i++;
        local = `${base}-${i}${ext}`;
      }
      return local;
    };

    // Phases 2–5: fetch / parse / queue / recursive crawl
    try {
      while (queue.length) {
        this.checkAbort();
        if (Date.now() - t0 > cfg.maxDurationSeconds * 1000) { this.log('WARN', 'Maximum crawl duration reached'); status = 'PARTIAL'; break; }
        if (bytesTotal > cfg.maxBytes) { this.log('WARN', 'Maximum bytes reached'); status = 'PARTIAL'; break; }
        const item = queue.shift();
        this.stats.queuePending = queue.length;
        this.stats.queueActive = 1;
        const row = seen.get(item.url);
        if (row) row.status = 'DOWNLOADING';

        // Page budget
        if (item.kind === 'page' && this.stats.pages >= cfg.maxPages) { this.stats.skipped++; continue; }
        if (this.stats.assets >= cfg.maxAssets) { this.stats.skipped++; continue; }

        const reqStart = Date.now();
        try {
          let body, contentType, finalUrl = item.url, type;
          const isHtmlCandidate = item.kind === 'page';
          if (isHtmlCandidate && cfg.enableJavaScript) {
            // Browser rendering with network interception (spec §10, §23)
            const rendered = await browserClient.render(item.url, {
              cookies: jar.cookies, proxy, viewport: cfg.viewport, userAgent: cfg.userAgent,
              timeoutMs: cfg.timeoutMs, allowPrivate: cfg.allowPrivateNetworks,
            });
            if (rendered) {
              body = Buffer.from(rendered.html, 'utf8');
              contentType = 'text/html; charset=utf-8';
              finalUrl = rendered.finalUrl || item.url;
              // Network-captured requests enter the same asset pipeline (§23)
              for (const n of rendered.network || []) {
                if (n.url && n.status >= 200 && n.status < 300) enqueue(n.url, item.depth, 'asset');
              }
              this.log('INFO', `Rendered ${item.url} via browser (${rendered.network?.length || 0} network requests captured)`);
            }
          }
          if (!body) {
            const res = await fetchFn(item.url, { headers: { ...cfg.customHeaders } });
            requestCount++;
            latencyTotal += Date.now() - reqStart;
            body = res.body; contentType = res.contentType; finalUrl = res.finalUrl;
            if (row) { row.httpStatus = res.status; row.redirects = res.redirects || []; }
            if (res.status === 401 || res.status === 403) {
              // Challenge / auth detection (spec §11)
              const head = body.toString('utf8', 0, 4096).toLowerCase();
              if (CHALLENGE_MARKERS.some(mk => head.includes(mk))) {
                this.log('WARN', `CHALLENGE_DETECTED at ${item.url} — attempting browser bypass`);
                const rendered = await browserClient.render(item.url, { cookies: jar.cookies, proxy, viewport: cfg.viewport, userAgent: cfg.userAgent, timeoutMs: cfg.timeoutMs, allowPrivate: cfg.allowPrivateNetworks });
                if (rendered) { body = Buffer.from(rendered.html, 'utf8'); contentType = 'text/html; charset=utf-8'; this.log('INFO', 'Protection bypassed via browser worker'); }
                else { recordError(item.url, new FetchError(ErrorCategory.CHALLENGE_REQUIRED, 'Access challenge detected and browser bypass unavailable', { status: res.status })); continue; }
              } else {
                recordError(item.url, new FetchError(ErrorCategory.AUTH_REQUIRED, `HTTP ${res.status}`, { status: res.status }));
                continue;
              }
            }
            if (res.status >= 400) { recordError(item.url, new FetchError(ErrorCategory.HTTP_ERROR, `HTTP ${res.status}`, { status: res.status })); continue; }
          }
          type = classifyAsset(finalUrl, contentType, body.subarray(0, 512));
          if (!resourceEnabled(cfg.resources, type)) { this.stats.skipped++; if (row) row.status = 'SKIPPED'; continue; }

          bytesTotal += body.length;
          this.stats.bytes = bytesTotal;
          const { hash } = storeAsset(item.url, body, contentType, type);
          const localPath = assignLocalPath(item.url);
          downloaded.set(item.url, { body, contentType, type, localPath, hash });
          if (row) row.localPath = localPath;
          this.stats.queueComplete++;
          this.log('INFO', `Stored ${type} ${item.url} (${body.length} bytes, SHA256=${hash.slice(0, 12)}…)`);

          if (type === AssetType.HTML) this.stats.html++;
          else if (type === AssetType.CSS) this.stats.css++;
          else if (type === AssetType.JAVASCRIPT) this.stats.js++;
          else if (type === AssetType.IMAGE) this.stats.images++;
          else if (type === AssetType.FONT) this.stats.fonts++;
          else if (type === AssetType.SVG) this.stats.svg++;
          else if (type === AssetType.VIDEO || type === AssetType.AUDIO) this.stats.media++;
          this.stats.assets++;
          if (isPageType(type)) this.stats.pages++;

          // Parse & discover (Phase 3)
          let discovered = [];
          const text = isPageType(type) || [AssetType.CSS, AssetType.SVG, AssetType.JAVASCRIPT].includes(type)
            ? body.toString('utf8') : null;
          if (type === AssetType.HTML && text) discovered = discoverHtml(text, finalUrl, { customDataAttrs: cfg.customDataAttrs });
          else if (type === AssetType.CSS && text) discovered = discoverCss(text);
          else if (type === AssetType.SVG && text) discovered = discoverSvg(text);
          else if (type === AssetType.JAVASCRIPT && text) discovered = discoverJs(text);

          for (const d of discovered) {
            const { url: refUrl, fragment } = splitFragment(d.ref);
            if (!refUrl) continue;
            const canon = normalizeUrl(refUrl, finalUrl);
            if (!canon) continue;
            const isPageLink = d.kind === 'page';
            if (isPageLink) {
              if (item.depth < cfg.maxDepth) enqueue(canon, item.depth + 1, 'page');
              else this.stats.skipped++;
            } else {
              enqueue(canon, item.depth, 'asset');
            }
            refs.push({ id: uid('ref_'), snapshotId, sourceUrl: item.url, targetUrl: canon, originalReference: d.ref, rewrittenReference: null });
          }
        } catch (err) {
          if (err.code === 'CANCELLED') throw err;
          recordError(item.url, err);
        } finally {
          this.stats.queueActive = 0;
          const elapsed = (Date.now() - t0) / 1000;
          this.stats.requestsPerSecond = elapsed > 0 ? +(requestCount / elapsed).toFixed(1) : 0;
          this.stats.avgLatencyMs = requestCount ? Math.round(latencyTotal / requestCount) : 0;
          this.emitProgress(snapshotId, jobId, cfg);
        }
      }
    } catch (err) {
      if (err.code === 'CANCELLED') { status = 'CANCELLED'; this.log('WARN', 'Crawl cancelled by user'); }
      else throw err;
    }

    // Phase 6: rewrite local resources to relative paths
    this.log('INFO', 'Rewriting resources to local relative paths…');
    const resolve = (fromLocalPath) => (ref) => {
      const { url: refUrl, fragment } = splitFragment(ref);
      if (!refUrl) return null;
      const canon = normalizeUrl(refUrl, rootUrl);
      if (!canon) return null;
      const target = downloaded.get(canon);
      if (!target) return null;
      return relativeRef(fromLocalPath, target.localPath) + fragment;
    };
    for (const [url, d] of downloaded) {
      let out = d.body;
      const r = resolve(d.localPath);
      if (d.type === AssetType.HTML) out = Buffer.from(rewriteHtml(d.body.toString('utf8'), url, r, { customDataAttrs: cfg.customDataAttrs }), 'utf8');
      else if (d.type === AssetType.CSS) out = Buffer.from(rewriteCss(d.body.toString('utf8'), r), 'utf8');
      else if (d.type === AssetType.SVG) out = Buffer.from(rewriteSvg(d.body.toString('utf8'), r), 'utf8');
      storage.writeSiteFile(project.id, snapshotId, d.localPath, out);
      // record rewritten references for the asset graph (§52)
      for (const ref of refs.filter(x => x.targetUrl === url)) {
        ref.rewrittenReference = r(ref.originalReference);
      }
    }

    // Phase 7: validation summary
    const missing = refs.filter(r => !downloaded.has(r.targetUrl)).length;
    this.log(missing ? 'WARN' : 'INFO', `Validation: ${downloaded.size} resources stored, ${missing} unresolved references, ${errors.length} failed requests`);

    // Phase 8: package (metadata.json + ZIP artifact)
    const completedAt = now();
    const metadata = {
      project: { id: project.id, name: project.name, rootUrl: project.rootUrl },
      snapshot: { id: snapshotId, startedAt, completedAt, status },
      stats: this.stats,
      configuration: redact({ ...cfg, cookies: undefined }),
      assetMappings: [...downloaded.entries()].map(([url, d]) => ({ url, localPath: d.localPath, hash: d.hash, contentType: d.contentType, type: d.type })),
      errors,
    };
    const metaDir = storage.snapshotMetaDir(project.id, snapshotId);
    storage.writeSiteFile(project.id, snapshotId, 'metadata.json', Buffer.from(JSON.stringify(metadata, null, 2)));
    // (metadata.json also lands in the site dir root for offline use; secrets excluded §83)
    const files = storage.listSiteFiles(project.id, snapshotId).map(rel => ({
      name: rel, data: storage.readSiteFile(project.id, snapshotId, rel),
    }));
    const zip = createZip(files);
    const artifactPath = `${metaDir}/snapshot.zip`;
    fs.mkdirSync(metaDir, { recursive: true });
    fs.writeFileSync(artifactPath, zip);
    fs.writeFileSync(`${metaDir}/snapshot.tar.gz`, createTarGz(files));

    // Persist URL + ref rows
    for (const row of seen.values()) store.insert('urls', row);
    for (const ref of refs) store.insert('assetRefs', ref);
    for (const e of errors) store.insert('crawlLogs', { id: uid('log_'), crawlId: jobId, timestamp: e.timestamp, level: 'ERROR', message: `${e.type} ${e.url} — ${e.message}` });

    const finalStats = { ...this.stats, bytesDownloaded: bytesTotal, bytesProcessed: bytesTotal, failedRequests: this.stats.failed, blockedRequests: this.stats.blocked, skippedRequests: this.stats.skipped };
    store.update('snapshots', snapshotId, {
      status, completedAt, ...finalStats, artifactPath,
      pageCount: this.stats.pages, assetCount: this.stats.assets,
    });
    store.update('projects', project.id, { status: status === 'COMPLETE' ? 'COMPLETE' : status, activeSnapshotId: snapshotId, updatedAt: now() });
    this.log('INFO', `Crawl ${status.toLowerCase()}: ${this.stats.pages} pages, ${this.stats.assets} assets, ${(bytesTotal / 1048576).toFixed(1)} MB`);
    this.emitProgress(snapshotId, jobId, cfg, true);
    return { status, stats: finalStats, metadata };
  }

  emitProgress(snapshotId, jobId, cfg, done = false) {
    const total = Math.max(1, cfg.maxPages);
    const progress = done ? 100 : Math.min(99, Math.round((this.stats.pages / total) * 100));
    this.onProgress?.({
      type: 'crawl.progress', crawlId: jobId, snapshotId,
      pages: this.stats.pages, assets: this.stats.assets, bytes: this.stats.bytes,
      progress, status: done ? 'COMPLETE' : 'RUNNING',
      queue: { pending: this.stats.queuePending, active: this.stats.queueActive, complete: this.stats.queueComplete },
      performance: { requestsPerSecond: this.stats.requestsPerSecond, avgLatencyMs: this.stats.avgLatencyMs },
      errors: this.stats.failed, warnings: 0,
    });
  }
}
