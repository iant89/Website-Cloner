// REST API (spec §49) + audit (§48), search (§58), webhooks (§93),
// notifications (§92), import/export (§84), health & metrics (§74).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import { store, uid, now } from './store.js';
import { config } from './config.js';
import { Storage } from './storage.js';
import { encryptSecret, decryptSecret, redact, safeLog, safeJoin } from './security.js';
import { login, logout, userFromToken, publicUser, requireRole, Role, sessionCookie, clearSessionCookie, parseCookies } from './auth.js';
import { createJob, pauseJob, resumeJob, cancelJob } from './queue.js';
import { parseFetchImport } from './importers.js';
import { DEFAULT_CRAWL_CONFIG } from './crawler.js';
import { browserClient } from './browserClient.js';

const storage = new Storage();
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.wasm': 'application/wasm', '.xml': 'application/xml',
  '.txt': 'text/plain', '.pdf': 'application/pdf', '.zip': 'application/zip',
  '.tar': 'application/x-tar', '.gz': 'application/gzip', '.md': 'text/markdown',
};

export function audit(actor, action, target, metadata = {}) {
  store.insert('audit', { id: uid('audit_'), actor: actor?.username || 'system', actorId: actor?.id || null, timestamp: now(), action, target, metadata: redact(metadata) });
}

export function notify(title, message, level = 'INFO') {
  store.insert('notifications', { id: uid('ntf_'), title, message, level, timestamp: now(), read: false });
}

export async function fireWebhook(event, payload) {
  const hooks = store.filter('webhooks', w => w.enabled && (w.events || []).includes(event));
  for (const hook of hooks) {
    try {
      const body = JSON.stringify({ event, timestamp: now(), ...payload });
      const sig = hook.secret ? crypto.createHmac('sha256', hook.secret).update(body).digest('hex') : '';
      await fetch(hook.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': sig }, body, signal: AbortSignal.timeout(5000) });
    } catch (err) { safeLog(`[webhook] delivery failed for ${hook.url}: ${err.message}`); }
  }
}

// ---------- helpers ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}
function sendError(res, status, message) { sendJson(res, status, { error: message }); }
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return { _raw: raw }; }
}
function paginate(items, query) {
  const page = Math.max(1, parseInt(query.page || '1', 10));
  const size = Math.min(200, Math.max(1, parseInt(query.pageSize || '50', 10)));
  const total = items.length;
  return { items: items.slice((page - 1) * size, page * size), page, pageSize: size, total, totalPages: Math.ceil(total / size) };
}
function maskProxy(p) {
  return { ...p, encryptedPassword: undefined, hasPassword: !!p.encryptedPassword, password: p.encryptedPassword ? '********' : '' };
}
function publicProject(p) { return p; }
function publicSnapshot(s) { return s; }

// simple per-IP rate limiter for auth endpoints (spec §75)
const rateBuckets = new Map();
function rateLimited(ip, key, limit = 20, windowMs = 60000) {
  const nowMs = Date.now();
  const bucket = rateBuckets.get(key) || { count: 0, reset: nowMs + windowMs };
  if (nowMs > bucket.reset) { bucket.count = 0; bucket.reset = nowMs + windowMs; }
  bucket.count++;
  rateBuckets.set(key, bucket);
  return bucket.count > limit;
}

export function createApiServer({ wsHub, crawlerRunner }) {
  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    try { await route(req, res); }
    catch (err) { safeLog(`[api] ${req.method} ${req.url} -> ${err.message}`); sendError(res, 500, 'Internal server error'); }
    res.on('finish', () => { /* access log without secrets */ });
    void started;
  });

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const query = Object.fromEntries(url.searchParams.entries());
    const method = req.method;

    // Security headers (spec §75)
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // Health & metrics (spec §74) — unauthenticated
    if (pathname === '/health' || pathname === '/health/live') return sendJson(res, 200, { status: 'UP', timestamp: now() });
    if (pathname === '/health/ready') {
      const ready = fs.existsSync(config.storagePath);
      return sendJson(res, ready ? 200 : 503, { status: ready ? 'UP' : 'DOWN', storage: ready, database: 'UP', redis: config.redisUrl ? 'UP' : 'IN_PROCESS' });
    }
    if (pathname === '/metrics') return metrics(res);
    if (pathname.startsWith('/preview/')) return servePreview(req, res, pathname, query);
    if (pathname.startsWith('/sites/')) return serveSite(req, res, pathname, query);

    // Static SPA hosting (all-in-one Docker image, §87): serves the built
    // frontend when WEBSITE_CLOSER_STATIC_DIR points at it, with history
    // fallback. API routes always take precedence above.
    if (!pathname.startsWith('/api/v1')) return serveStatic(req, res, pathname);

    const sub = pathname.slice('/api/v1'.length) || '/';
    const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await readBody(req) : {};

    // Auth endpoints
    if (sub === '/auth/login' && method === 'POST') {
      const ip = req.socket.remoteAddress || 'unknown';
      if (rateLimited(ip, 'login:' + ip)) return sendError(res, 429, 'Too many login attempts');
      const { username, password } = body;
      const result = login(username, password);
      if (!result) { audit({ username }, 'LOGIN_FAILED', username); return sendError(res, 401, 'Invalid credentials'); }
      audit(result.user, 'LOGIN', result.user.id);
      res.setHeader('Set-Cookie', [sessionCookie(result.token, result.expiresAt), `wc_csrf=${crypto.randomBytes(16).toString('hex')}; Path=/; SameSite=Lax`]);
      return sendJson(res, 200, { user: publicUser(result.user), expiresAt: result.expiresAt });
    }
    if (sub === '/auth/logout' && method === 'POST') {
      const user = currentUser(req);
      const cookies = parseCookies(req.headers.cookie);
      logout(cookies.wc_session);
      if (user) audit(user, 'LOGOUT', user.id);
      res.setHeader('Set-Cookie', clearSessionCookie());
      return sendJson(res, 200, { ok: true });
    }
    if (sub === '/auth/me' && method === 'GET') {
      const user = currentUser(req);
      if (!user) return sendError(res, 401, 'Unauthorized');
      return sendJson(res, 200, { user: publicUser(user) });
    }

    // Everything below requires authentication
    const user = currentUser(req);
    if (!user) return sendError(res, 401, 'Unauthorized');
    // CSRF check for cookie-authenticated mutations (spec §75)
    if (['POST', 'PATCH', 'DELETE'].includes(method) && !req.headers.authorization) {
      const cookies = parseCookies(req.headers.cookie);
      const csrf = req.headers['x-csrf-token'];
      if (cookies.wc_csrf && csrf && csrf !== cookies.wc_csrf) return sendError(res, 403, 'CSRF validation failed');
    }

    const seg = sub.split('/').filter(Boolean);

    // ---------- Dashboard / stats (spec §28) ----------
    if (sub === '/dashboard' && method === 'GET') {
      const crawls = store.all('crawlJobs');
      return sendJson(res, 200, {
        activeCrawls: crawls.filter(c => c.status === 'RUNNING').length,
        completedCrawls: crawls.filter(c => c.status === 'COMPLETE').length,
        failedCrawls: crawls.filter(c => c.status === 'FAILED').length,
        totalProjects: store.all('projects').length,
        totalSnapshots: store.all('snapshots').length,
        storageUsedBytes: storage.usageBytes(),
        assetsStored: store.all('assets').length,
        pagesCrawled: store.all('snapshots').reduce((a, s) => a + (s.pageCount || 0), 0),
        queue: { queued: crawls.filter(c => c.status === 'QUEUED').length, running: crawls.filter(c => c.status === 'RUNNING').length },
        activeCrawlList: crawls.filter(c => c.status === 'RUNNING').slice(0, 10).map(c => {
          const snap = store.find('snapshots', s => s.id === c.snapshotId);
          const proj = store.find('projects', p => p.id === c.projectId);
          return { crawlId: c.id, projectId: c.projectId, name: proj?.name, rootUrl: proj?.rootUrl, status: c.status, pages: snap?.pageCount || 0, assets: snap?.assetCount || 0, bytes: snap?.bytesDownloaded || 0 };
        }),
      });
    }

    // ---------- Search (spec §58) ----------
    if (sub === '/search' && method === 'GET') {
      const q = (query.q || '').toLowerCase();
      if (!q) return sendJson(res, 200, { projects: [], snapshots: [], urls: [], assets: [], logs: [] });
      return sendJson(res, 200, {
        projects: store.filter('projects', p => p.name.toLowerCase().includes(q) || p.rootUrl.toLowerCase().includes(q)).slice(0, 20),
        snapshots: store.filter('snapshots', s => s.id.includes(q)).slice(0, 20),
        urls: store.filter('urls', u => u.url.toLowerCase().includes(q)).slice(0, 50),
        assets: store.filter('assets', a => a.hash.includes(q) || (a.contentType || '').includes(q)).slice(0, 50),
        logs: store.filter('crawlLogs', l => l.message.toLowerCase().includes(q)).slice(-50),
      });
    }

    // ---------- Projects (spec §49) ----------
    if (seg[0] === 'projects') {
      if (seg.length === 1 && method === 'GET') {
        let items = store.all('projects');
        if (query.q) items = items.filter(p => p.name.toLowerCase().includes(query.q.toLowerCase()) || p.rootUrl.toLowerCase().includes(query.q.toLowerCase()));
        if (query.status) items = items.filter(p => p.status === query.status);
        return sendJson(res, 200, paginate(items, query));
      }
      if (seg.length === 1 && method === 'POST') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        if (!body.rootUrl || !/^https?:\/\//.test(body.rootUrl)) return sendError(res, 400, 'rootUrl must be an http(s) URL');
        const project = store.insert('projects', {
          id: uid('proj_'), name: body.name || new URL(body.rootUrl).hostname, description: body.description || '',
          rootUrl: body.rootUrl, ownerId: user.id, status: 'CREATED',
          configurationId: body.configurationId || null, activeSnapshotId: null,
          createdAt: now(), updatedAt: now(),
        });
        audit(user, 'PROJECT_CREATED', project.id, { rootUrl: project.rootUrl });
        return sendJson(res, 201, publicProject(project));
      }
      const project = store.find('projects', p => p.id === seg[1]);
      if (!project) return sendError(res, 404, 'Project not found');
      if (seg.length === 2 && method === 'GET') return sendJson(res, 200, publicProject(project));
      if (seg.length === 2 && method === 'PATCH') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        const patch = { ...body, updatedAt: now() };
        delete patch.id; delete patch.ownerId;
        store.update('projects', project.id, patch);
        return sendJson(res, 200, publicProject(store.find('projects', p => p.id === seg[1])));
      }
      if (seg.length === 2 && method === 'DELETE') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        store.remove('projects', p => p.id === project.id);
        audit(user, 'PROJECT_DELETED', project.id);
        return sendJson(res, 200, { ok: true });
      }
      // Project snapshots
      if (seg[2] === 'snapshots' && seg.length === 3 && method === 'GET') {
        return sendJson(res, 200, paginate(store.filter('snapshots', s => s.projectId === project.id), query));
      }
      // Start crawl (spec §49 POST /projects/{id}/crawls)
      if (seg[2] === 'crawls' && seg.length === 3 && method === 'POST') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        const crawlConfig = { ...DEFAULT_CRAWL_CONFIG, ...(body.config || body || {}) };
        const snapshot = store.insert('snapshots', {
          id: uid('snap_'), projectId: project.id, status: 'QUEUED', startedAt: now(), completedAt: null,
          requestedUrl: project.rootUrl, pageCount: 0, assetCount: 0,
          htmlCount: 0, cssCount: 0, jsCount: 0, imageCount: 0, fontCount: 0, svgCount: 0, mediaCount: 0,
          bytesDownloaded: 0, bytesProcessed: 0, failedRequests: 0, blockedRequests: 0, skippedRequests: 0,
          artifactPath: null,
        });
        const job = createJob({ projectId: project.id, snapshotId: snapshot.id, payload: { config: crawlConfig } });
        store.update('projects', project.id, { status: 'QUEUED', updatedAt: now() });
        audit(user, 'CRAWL_STARTED', job.id, { projectId: project.id, rootUrl: project.rootUrl });
        notify('Crawl started', `${project.name} — ${project.rootUrl}`);
        fireWebhook('crawl.started', { project: publicProject(project), snapshot: publicSnapshot(snapshot) });
        wsHub?.crawlStatus(job.id, 'QUEUED', { projectId: project.id, snapshotId: snapshot.id });
        return sendJson(res, 202, { crawl: job, snapshot: publicSnapshot(snapshot) });
      }
      // Import / export project configuration (spec §84) — secrets excluded
      if (seg[2] === 'export' && method === 'GET') {
        const cfg = store.find('settings', s => s.projectId === project.id)?.config || DEFAULT_CRAWL_CONFIG;
        return sendJson(res, 200, { name: project.name, rootUrl: project.rootUrl, description: project.description, crawl: redact(cfg) });
      }
      if (seg[2] === 'import' && method === 'POST') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        const imported = store.insert('projects', {
          id: uid('proj_'), name: body.name || 'Imported project', description: body.description || '',
          rootUrl: body.rootUrl, ownerId: user.id, status: 'CREATED', configurationId: null, activeSnapshotId: null,
          createdAt: now(), updatedAt: now(),
        });
        if (body.crawl) store.insert('settings', { id: uid('set_'), projectId: imported.id, config: body.crawl });
        audit(user, 'PROJECT_CREATED', imported.id, { imported: true });
        return sendJson(res, 201, publicProject(imported));
      }
      // Project cookies (spec §9) — values encrypted at rest, masked in responses
      if (seg[2] === 'cookies') {
        if (method === 'GET') {
          const cookies = store.filter('cookies', c => c.projectId === project.id)
            .map(c => ({ ...c, encryptedValue: undefined, value: '********' }));
          return sendJson(res, 200, cookies);
        }
        if (method === 'POST') {
          if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
          const list = Array.isArray(body) ? body : [body];
          const saved = list.map(c => store.insert('cookies', {
            id: uid('cookie_'), projectId: project.id, name: c.name, domain: c.domain || new URL(project.rootUrl).hostname,
            encryptedValue: encryptSecret(c.value), path: c.path || '/', expires: c.expires || null,
            secure: !!c.secure, httpOnly: !!c.httpOnly, sameSite: c.sameSite || 'Lax',
          }));
          audit(user, 'COOKIES_UPDATED', project.id, { count: saved.length });
          return sendJson(res, 201, saved.map(c => ({ ...c, encryptedValue: undefined, value: '********' })));
        }
        if (method === 'DELETE') {
          store.remove('cookies', c => c.projectId === project.id);
          return sendJson(res, 200, { ok: true });
        }
      }
      return sendError(res, 404, 'Not found');
    }

    // ---------- Crawls (spec §49) ----------
    if (seg[0] === 'crawls') {
      if (seg.length === 1 && method === 'GET') return sendJson(res, 200, paginate(store.all('crawlJobs'), query));
      const job = store.find('crawlJobs', j => j.id === seg[1]);
      if (!job) return sendError(res, 404, 'Crawl not found');
      if (seg.length === 2 && method === 'GET') {
        const snapshot = store.find('snapshots', s => s.id === job.snapshotId);
        return sendJson(res, 200, { crawl: job, snapshot: snapshot ? publicSnapshot(snapshot) : null });
      }
      if (seg.length === 3 && method === 'POST') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        if (seg[2] === 'cancel') {
          cancelJob(job.id);
          store.update('snapshots', job.snapshotId, { status: 'CANCELLED' });
          audit(user, 'CRAWL_CANCELLED', job.id);
          wsHub?.crawlStatus(job.id, 'CANCELLED');
          return sendJson(res, 200, { ok: true });
        }
        if (seg[2] === 'pause') { pauseJob(job.id); wsHub?.crawlStatus(job.id, 'PAUSED'); return sendJson(res, 200, { ok: true }); }
        if (seg[2] === 'resume') { resumeJob(job.id); wsHub?.crawlStatus(job.id, 'QUEUED'); return sendJson(res, 200, { ok: true }); }
      }
      return sendError(res, 404, 'Not found');
    }

    // ---------- Snapshots (spec §49) ----------
    if (seg[0] === 'snapshots') {
      const snapshot = store.find('snapshots', s => s.id === seg[1]);
      if (!snapshot) return sendError(res, 404, 'Snapshot not found');
      if (seg.length === 2 && method === 'GET') return sendJson(res, 200, publicSnapshot(snapshot));
      if (seg.length === 2 && method === 'DELETE') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        storage.deleteSnapshot(snapshot.projectId, snapshot.id);
        store.remove('snapshots', s => s.id === snapshot.id);
        store.remove('urls', u => u.snapshotId === snapshot.id);
        store.remove('assetRefs', r => r.snapshotId === snapshot.id);
        audit(user, 'SNAPSHOT_DELETED', snapshot.id);
        return sendJson(res, 200, { ok: true });
      }
      if (seg[2] === 'download' && method === 'GET') {
        const format = (query.format || 'zip').toLowerCase();
        const project = store.find('projects', p => p.id === snapshot.projectId);
        const files = storage.listSiteFiles(snapshot.projectId, snapshot.id).map(rel => ({ name: rel, data: storage.readSiteFile(snapshot.projectId, snapshot.id, rel) }));
        const { createZip, createTarGz } = await import('./storage.js');
        const buf = format === 'tar.gz' || format === 'tgz' ? createTarGz(files) : createZip(files);
        const name = `${(project?.name || 'snapshot').replace(/[^\w-]+/g, '-')}-${snapshot.id.slice(0, 8)}.${format === 'tar.gz' || format === 'tgz' ? 'tar.gz' : 'zip'}`;
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"`, 'Content-Length': buf.length });
        return res.end(buf);
      }
      if (seg[2] === 'assets' && method === 'GET') {
        const urls = store.filter('urls', u => u.snapshotId === snapshot.id);
        return sendJson(res, 200, paginate(urls, query));
      }
      if (seg[2] === 'graph' && method === 'GET') {
        // Asset dependency graph (spec §52)
        const urls = store.filter('urls', u => u.snapshotId === snapshot.id);
        const refs = store.filter('assetRefs', r => r.snapshotId === snapshot.id);
        return sendJson(res, 200, { nodes: urls.map(u => ({ id: u.id, url: u.url, localPath: u.localPath, status: u.status, contentType: u.contentType })), edges: refs });
      }
      if (seg[2] === 'diff' && method === 'GET') {
        // Snapshot differences (spec §57)
        const otherId = query.other;
        const other = store.find('snapshots', s => s.id === otherId);
        if (!other) return sendError(res, 400, 'Query param ?other=<snapshotId> required');
        const mine = new Map(store.filter('urls', u => u.snapshotId === snapshot.id).map(u => [u.url, u]));
        const theirs = new Map(store.filter('urls', u => u.snapshotId === other.id).map(u => [u.url, u]));
        const added = [], removed = [], changed = [];
        for (const [url, u] of mine) {
          const o = theirs.get(url);
          if (!o) added.push(url);
          else if (o.assetId !== u.assetId) changed.push(url);
        }
        for (const [url] of theirs) if (!mine.has(url)) removed.push(url);
        return sendJson(res, 200, { from: other.id, to: snapshot.id, added, removed, changed, summary: { added: added.length, removed: removed.length, changed: changed.length } });
      }
      if (seg[2] === 'deploy' && method === 'POST') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        const project = store.find('projects', p => p.id === snapshot.projectId);
        const hostname = body.hostname || `${(project?.name || 'site').replace(/[^\w-]+/g, '-').toLowerCase()}.local`;
        const site = store.insert('sites', {
          id: uid('site_'), name: body.name || project?.name || hostname, hostname,
          snapshotId: snapshot.id, projectId: snapshot.projectId,
          provider: body.provider || 'STATIC', status: 'ONLINE',
          createdAt: now(), requests: 0, bandwidthBytes: 0,
        });
        audit(user, 'DEPLOYMENT_CREATED', site.id, { hostname, snapshotId: snapshot.id });
        notify('Site deployed', `${site.name} -> ${hostname}`);
        fireWebhook('deployment.created', { site });
        return sendJson(res, 201, site);
      }
      return sendError(res, 404, 'Not found');
    }

    // ---------- Assets (spec §49) ----------
    if (seg[0] === 'assets') {
      if (seg.length === 1 && method === 'GET') return sendJson(res, 200, paginate(store.all('assets'), query));
      const asset = store.find('assets', a => a.id === seg[1]);
      if (!asset) return sendError(res, 404, 'Asset not found');
      if (method === 'GET') {
        const refs = store.filter('assetRefs', r => r.targetUrl && store.find('urls', u => u.assetId === asset.id && u.url === r.targetUrl));
        return sendJson(res, 200, { ...asset, references: refs });
      }
      return sendError(res, 404, 'Not found');
    }

    // ---------- Proxies (spec §12, §13) ----------
    if (seg[0] === 'proxies') {
      if (seg.length === 1 && method === 'GET') return sendJson(res, 200, store.all('proxies').map(maskProxy));
      if (seg.length === 1 && method === 'POST') {
        if (!requireRole(user, Role.ADMIN)) return sendError(res, 403, 'Admin required');
        const proxy = store.insert('proxies', {
          id: uid('proxy_'), name: body.name || 'Proxy', host: body.host, port: body.port,
          username: body.username || '', encryptedPassword: body.password ? encryptSecret(body.password) : '',
          enabled: body.enabled !== false, status: 'OFFLINE', lastTest: null, createdAt: now(),
        });
        audit(user, 'PROXY_CREATED', proxy.id, { host: proxy.host, port: proxy.port });
        return sendJson(res, 201, maskProxy(proxy));
      }
      const proxy = store.find('proxies', p => p.id === seg[1]);
      if (!proxy) return sendError(res, 404, 'Proxy not found');
      if (seg.length === 2 && method === 'GET') return sendJson(res, 200, maskProxy(proxy));
      if (seg.length === 2 && method === 'PATCH') {
        if (!requireRole(user, Role.ADMIN)) return sendError(res, 403, 'Admin required');
        const patch = { ...body, updatedAt: now() };
        if (body.password) patch.encryptedPassword = encryptSecret(body.password);
        delete patch.password; delete patch.id;
        store.update('proxies', proxy.id, patch);
        audit(user, 'PROXY_UPDATED', proxy.id);
        return sendJson(res, 200, maskProxy(store.find('proxies', p => p.id === seg[1])));
      }
      if (seg.length === 2 && method === 'DELETE') {
        if (!requireRole(user, Role.ADMIN)) return sendError(res, 403, 'Admin required');
        store.remove('proxies', p => p.id === proxy.id);
        audit(user, 'PROXY_DELETED', proxy.id);
        return sendJson(res, 200, { ok: true });
      }
      if (seg[2] === 'duplicate' && method === 'POST') {
        const copy = store.insert('proxies', { ...proxy, id: uid('proxy_'), name: proxy.name + ' (copy)', createdAt: now() });
        return sendJson(res, 201, maskProxy(copy));
      }
      if (seg[2] === 'test' && method === 'POST') {
        const result = await testProxy(proxy);
        store.update('proxies', proxy.id, { status: result.status, lastTest: now() });
        return sendJson(res, 200, { ...result, proxy: maskProxy(store.find('proxies', p => p.id === seg[1])) });
      }
      return sendError(res, 404, 'Not found');
    }

    // ---------- Browser sessions (spec §49) ----------
    if (seg[0] === 'browser' && seg[1] === 'sessions') {
      if (seg.length === 2 && method === 'GET') return sendJson(res, 200, store.all('browserSessions'));
      if (seg.length === 2 && method === 'POST') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        const session = store.insert('browserSessions', {
          id: uid('browser_'), projectId: body.projectId || null, status: 'ACTIVE',
          browser: body.browser || 'chromium', viewport: body.viewport || { width: 1920, height: 1080 },
          createdAt: now(), lastActivity: now(),
        });
        wsHub?.browserStatus({ sessionId: session.id, status: 'ACTIVE' });
        return sendJson(res, 201, session);
      }
      const session = store.find('browserSessions', s => s.id === seg[2]);
      if (!session) return sendError(res, 404, 'Session not found');
      if (method === 'DELETE') {
        store.update('browserSessions', session.id, { status: 'CLOSED' });
        wsHub?.browserStatus({ sessionId: session.id, status: 'CLOSED' });
        return sendJson(res, 200, { ok: true });
      }
      return sendError(res, 404, 'Not found');
    }
    if (seg[0] === 'browser' && seg[1] === 'status' && method === 'GET') {
      return sendJson(res, 200, { workerAvailable: await browserClient.health(), workerUrl: config.browserWorkerUrl });
    }

    // ---------- Sites / deployments (spec §54, §55) ----------
    if (seg[0] === 'sites') {
      if (seg.length === 1 && method === 'GET') return sendJson(res, 200, store.all('sites'));
      const site = store.find('sites', s => s.id === seg[1]);
      if (!site) return sendError(res, 404, 'Site not found');
      if (method === 'GET') return sendJson(res, 200, site);
      if (method === 'PATCH') {
        store.update('sites', site.id, { ...body, updatedAt: now() });
        return sendJson(res, 200, store.find('sites', s => s.id === seg[1]));
      }
      if (method === 'DELETE') {
        store.update('sites', site.id, { status: 'OFFLINE' });
        return sendJson(res, 200, { ok: true });
      }
      return sendError(res, 404, 'Not found');
    }

    // ---------- Import request: fetch/curl (spec §8) ----------
    if (seg[0] === 'import-request' && method === 'POST') {
      if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
      try {
        const cfg = parseFetchImport(body.text || body.request || '');
        return sendJson(res, 200, { ...cfg, masked: undefined, maskedView: cfg.masked });
      } catch (err) { return sendError(res, 400, err.message); }
    }

    // ---------- Logs / audit / notifications / webhooks / settings ----------
    if (seg[0] === 'logs' && method === 'GET') {
      let items = store.all('crawlLogs');
      if (query.crawlId) items = items.filter(l => l.crawlId === query.crawlId);
      if (query.level) items = items.filter(l => l.level === query.level);
      return sendJson(res, 200, paginate(items.slice(-500), query));
    }
    if (seg[0] === 'audit' && method === 'GET') {
      if (!requireRole(user, Role.ADMIN)) return sendError(res, 403, 'Admin required');
      return sendJson(res, 200, paginate(store.all('audit').slice().reverse(), query));
    }
    if (seg[0] === 'notifications') {
      if (method === 'GET') return sendJson(res, 200, store.all('notifications').slice().reverse());
      if (method === 'PATCH') { store.update('notifications', seg[1], { read: true }); return sendJson(res, 200, { ok: true }); }
      return sendError(res, 404, 'Not found');
    }
    if (seg[0] === 'webhooks') {
      if (method === 'GET') return sendJson(res, 200, store.all('webhooks').map(w => ({ ...w, secret: w.secret ? '********' : '' })));
      if (method === 'POST') {
        if (!requireRole(user, Role.USER)) return sendError(res, 403, 'Forbidden');
        const hook = store.insert('webhooks', { id: uid('hook_'), url: body.url, events: body.events || [], secret: body.secret || '', enabled: body.enabled !== false, createdAt: now() });
        return sendJson(res, 201, { ...hook, secret: hook.secret ? '********' : '' });
      }
      if (method === 'DELETE') { store.remove('webhooks', w => w.id === seg[1]); return sendJson(res, 200, { ok: true }); }
      return sendError(res, 404, 'Not found');
    }
    if (seg[0] === 'settings') {
      if (method === 'GET') return sendJson(res, 200, store.all('settings'));
      if (method === 'POST' || method === 'PATCH') {
        if (!requireRole(user, Role.ADMIN)) return sendError(res, 403, 'Admin required');
        const existing = body.id ? store.find('settings', s => s.id === body.id) : null;
        const row = existing ? (store.update('settings', existing.id, { config: body.config }), existing)
          : store.insert('settings', { id: uid('set_'), projectId: body.projectId || null, config: body.config || {} });
        audit(user, 'SETTINGS_CHANGED', row.id);
        return sendJson(res, 200, row);
      }
      return sendError(res, 404, 'Not found');
    }
    if (seg[0] === 'users') {
      if (!requireRole(user, Role.ADMIN)) return sendError(res, 403, 'Admin required');
      if (method === 'GET') return sendJson(res, 200, store.all('users').map(publicUser));
      if (method === 'POST') {
        const { hashPassword } = await import('./auth.js');
        const created = store.insert('users', { id: uid('user_'), username: body.username, passwordHash: hashPassword(body.password), role: body.role || 'USER', createdAt: now() });
        return sendJson(res, 201, publicUser(created));
      }
      return sendError(res, 404, 'Not found');
    }

    return sendError(res, 404, 'Not found');
  }

  function currentUser(req) {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return userFromToken(auth.slice(7));
    const cookies = parseCookies(req.headers.cookie);
    return userFromToken(cookies.wc_session);
  }

  function metrics(res) {
    const crawls = store.all('crawlJobs');
    const snaps = store.all('snapshots');
    const lines = [
      '# HELP website_closer_uptime_seconds Process uptime',
      '# TYPE website_closer_uptime_seconds gauge',
      `website_closer_uptime_seconds ${Math.floor(process.uptime())}`,
      '# HELP website_closer_projects_total Total projects',
      '# TYPE website_closer_projects_total gauge',
      `website_closer_projects_total ${store.all('projects').length}`,
      '# HELP website_closer_snapshots_total Total snapshots',
      '# TYPE website_closer_snapshots_total gauge',
      `website_closer_snapshots_total ${snaps.length}`,
      '# HELP website_closer_pages_crawled_total Pages crawled',
      '# TYPE website_closer_pages_crawled_total counter',
      `website_closer_pages_crawled_total ${snaps.reduce((a, s) => a + (s.pageCount || 0), 0)}`,
      '# HELP website_closer_assets_downloaded_total Assets downloaded',
      '# TYPE website_closer_assets_downloaded_total counter',
      `website_closer_assets_downloaded_total ${snaps.reduce((a, s) => a + (s.assetCount || 0), 0)}`,
      '# HELP website_closer_bytes_downloaded_total Bytes downloaded',
      '# TYPE website_closer_bytes_downloaded_total counter',
      `website_closer_bytes_downloaded_total ${snaps.reduce((a, s) => a + (s.bytesDownloaded || 0), 0)}`,
      '# HELP website_closer_queue_depth Jobs in queue',
      '# TYPE website_closer_queue_depth gauge',
      `website_closer_queue_depth ${crawls.filter(c => c.status === 'QUEUED').length}`,
      '# HELP website_closer_worker_utilization Active workers',
      '# TYPE website_closer_worker_utilization gauge',
      `website_closer_worker_utilization ${crawls.filter(c => c.status === 'RUNNING').length}`,
    ];
    res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4' });
    res.end(lines.join('\n') + '\n');
  }

  // Static hosting for the built React frontend (all-in-one Docker image).
  // Serves WEBSITE_CLOSER_STATIC_DIR (or auto-detected frontend/dist) with
  // path-traversal protection and SPA history fallback (§53 pattern, §87).
  let staticRoot = null;
  function resolveStaticRoot() {
    if (staticRoot) return staticRoot;
    const candidates = [
      process.env.WEBSITE_CLOSER_STATIC_DIR,
      path.resolve(process.cwd(), 'frontend/dist'),
      path.resolve(process.cwd(), '../frontend/dist'),
      '/app/public',
    ].filter(Boolean);
    const found = candidates.find(d => {
      try { return fs.existsSync(path.join(d, 'index.html')); } catch { return false; }
    });
    if (found) staticRoot = found; // only cache hits — a later build is picked up
    return found;
  }
  function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendError(res, 404, 'Not found');
    const root = resolveStaticRoot();
    if (!root) return sendError(res, 404, 'Not found');
    let rel;
    try { rel = decodeURIComponent(pathname).replace(/^\/+/, ''); } catch { return sendError(res, 400, 'Bad path'); }
    let file;
    try {
      file = safeJoin(root, rel || 'index.html');
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    } catch {
      return sendError(res, 404, 'Not found'); // traversal blocked (§75)
    }
    if (!fs.existsSync(file)) {
      // SPA history fallback: extensionless routes get index.html
      if (path.extname(rel)) return sendError(res, 404, 'Not found');
      file = path.join(root, 'index.html');
      if (!fs.existsSync(file)) return sendError(res, 404, 'Not found');
    }
    const ext = path.extname(file).toLowerCase();
    const data = fs.readFileSync(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  function servePreview(req, res, pathname, query) {
    const rest = pathname.slice('/preview/'.length);
    const [snapshotId, ...fileParts] = rest.split('/');
    const snapshot = store.find('snapshots', s => s.id === snapshotId);
    if (!snapshot) return sendError(res, 404, 'Snapshot not found');
    serveSiteFile(req, res, snapshot, fileParts.join('/') || 'index.html', query);
  }
  function serveSite(req, res, pathname, query) {
    const rest = pathname.slice('/sites/'.length);
    const [hostname, ...fileParts] = rest.split('/');
    const site = store.find('sites', s => s.hostname === hostname && s.status === 'ONLINE');
    if (!site) return sendError(res, 404, 'Site not found');
    const snapshot = store.find('snapshots', s => s.id === site.snapshotId);
    if (!snapshot) return sendError(res, 404, 'Snapshot not found');
    store.update('sites', site.id, { requests: (site.requests || 0) + 1 });
    serveSiteFile(req, res, snapshot, fileParts.join('/') || 'index.html', query);
  }
  function serveSiteFile(req, res, snapshot, relPath, query) {
    let file = relPath;
    if (!file || file.endsWith('/')) file += 'index.html';
    let data = storage.readSiteFile(snapshot.projectId, snapshot.id, file);
    if (!data && query.spa === '1') data = storage.readSiteFile(snapshot.projectId, snapshot.id, 'index.html');
    if (!data) return sendError(res, 404, 'File not found in snapshot');
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'private, max-age=3600' });
    res.end(data);
  }

  return server;
}

async function testProxy(proxy) {
  const started = Date.now();
  return new Promise(resolve => {
    const socket = net.connect({ host: proxy.host, port: proxy.port, timeout: 5000 });
    socket.on('connect', () => {
      const latencyMs = Date.now() - started;
      socket.end();
      resolve({ status: 'ONLINE', latencyMs, connectivity: 'OK', authentication: proxy.username ? 'CONFIGURED' : 'NONE', httpStatus: null });
    });
    socket.on('timeout', () => { socket.destroy(); resolve({ status: 'TIMEOUT', latencyMs: Date.now() - started, connectivity: 'TIMEOUT' }); });
    socket.on('error', err => resolve({ status: 'OFFLINE', latencyMs: Date.now() - started, connectivity: err.message }));
  });
}
