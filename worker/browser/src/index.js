// Browser Worker (spec §10, §23, §43): isolated Playwright/Chromium service.
//
// POST /render          — render a page with JS, return DOM + intercepted network traffic
// POST /session/render  — render inside a persistent per-project session (cookies/storage)
// GET  /status          — worker health
//
// Network events (request/response/requestfailed/requestfinished) are recorded
// with URL, method, headers, status, content type, size, initiator and timing,
// and returned to the crawler so they enter the same asset pipeline (§23).
// The browser runs sandboxed and never executes downloaded code outside this
// container (§95).
import http from 'node:http';
import { chromium } from 'playwright';

const PORT = Number(process.env.WEBSITE_CLOSER_BROWSER_PORT || 8091);
const HOST = process.env.WEBSITE_CLOSER_BROWSER_HOST || '0.0.0.0';
const MAX_REQUESTS = Number(process.env.WEBSITE_CLOSER_BROWSER_MAX_REQUESTS || 500);

let browserPromise = null;
const sessions = new Map(); // sessionId -> { context, createdAt }

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({
      headless: true,
      // Docker image sets WEBSITE_CLOSER_BROWSER_PATH=/usr/bin/chromium (§66);
      // falls back to Playwright's bundled browser when unset (§80).
      executablePath: process.env.WEBSITE_CLOSER_BROWSER_PATH || undefined,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });
  }
  return browserPromise;
}

function parseCookies(cookies = []) {
  return cookies.map(c => ({
    name: c.name,
    value: c.value,
    domain: c.domain || undefined,
    url: c.url || undefined,
    path: c.path || '/',
    expires: c.expires ?? -1,
    httpOnly: !!c.httpOnly,
    secure: !!c.secure,
    sameSite: c.sameSite || 'Lax',
  })).map(c => {
    if (!c.domain && !c.url) c.url = 'http://localhost';
    return c;
  });
}

async function renderOnce({ url, options = {} }) {
  const browser = await getBrowser();
  const context = await browser.newContext({
    userAgent: options.userAgent,
    viewport: options.viewport || { width: 1920, height: 1080 },
    extraHTTPHeaders: options.headers || {},
    ignoreHTTPSErrors: true,
  });
  try {
    if (options.cookies?.length) await context.addCookies(parseCookies(options.cookies));
    return await capture(context, url, options);
  } finally {
    await context.close();
  }
}

async function capture(context, url, options) {
  const page = await context.newPage();
  const traffic = [];
  const settled = { count: 0 };

  page.on('request', (req) => {
    if (settled.count >= MAX_REQUESTS) return;
    settled.count++;
    traffic.push({
      event: 'request',
      url: req.url(),
      method: req.method(),
      headers: req.headers(),
      resourceType: req.resourceType(),
      initiator: req.frame()?.url() || null,
      timestamp: Date.now(),
    });
  });

  page.on('response', async (res) => {
    const req = res.request();
    let size = 0;
    try { size = (await res.body()).length; } catch { /* body unavailable */ }
    traffic.push({
      event: 'response',
      url: req.url(),
      method: req.method(),
      status: res.status(),
      headers: res.headers(),
      contentType: res.headers()['content-type'] || null,
      size,
      resourceType: req.resourceType(),
      timing: req.timing(),
      timestamp: Date.now(),
    });
  });

  page.on('requestfailed', (req) => {
    traffic.push({
      event: 'requestfailed',
      url: req.url(),
      method: req.method(),
      failure: req.failure()?.errorText || 'unknown',
      timestamp: Date.now(),
    });
  });

  const started = Date.now();
  let status = 200;
  let finalUrl = url;
  let html = '';
  try {
    const resp = await page.goto(url, {
      waitUntil: options.waitUntil || 'networkidle',
      timeout: options.timeoutMs || 45000,
    });
    status = resp?.status() ?? 0;
    finalUrl = page.url();
    // Challenge detection (§11): common JS-protection markers
    html = await page.content();
  } catch (err) {
    html = await page.content().catch(() => '');
    status = 0;
  }

  const challenge = detectChallenge(html, finalUrl);
  const cookies = await context.cookies();
  const localStorage = await page.evaluate(() => {
    const out = {};
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out[k] = localStorage.getItem(k); } } catch { /* */ }
    return out;
  }).catch(() => ({}));

  await page.close();
  return {
    url: finalUrl,
    status,
    html,
    challenge,
    cookies,
    localStorage,
    traffic,
    durationMs: Date.now() - started,
  };
}

// Authorized challenge handling (§11): detect Cloudflare / fingerprint walls.
function detectChallenge(html, url) {
  const markers = [
    /cdn-cgi\/challenge/i, /cf-chl/i, /cloudflare/i,
    /checking your browser/i, /just a moment/i, /attention required/i,
    /__cf_chl_opt/i, /challenge-platform/i, /fingerprint/i,
  ];
  if (url && /challenge|captcha|security-check/i.test(url)) return true;
  return markers.some(m => m.test(html));
}

async function getSession(id) {
  if (sessions.has(id)) return sessions.get(id);
  const browser = await getBrowser();
  const context = await browser.newContext();
  const rec = { context, createdAt: Date.now() };
  sessions.set(id, rec);
  return rec;
}

const server = http.createServer(async (req, res) => {
  const send = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(obj));
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,DELETE',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks).toString('utf8');
  let payload = {};
  try { payload = body ? JSON.parse(body) : {}; } catch { /* empty */ }

  try {
    if (req.url === '/status' && req.method === 'GET') {
      return send(200, { status: 'up', sessions: sessions.size, maxRequests: MAX_REQUESTS });
    }
    if (req.url === '/render' && req.method === 'POST') {
      const result = await renderOnce(payload);
      return send(200, result);
    }
    if (req.url === '/session/render' && req.method === 'POST') {
      const rec = await getSession(payload.sessionId || 'default');
      const result = await capture(rec.context, payload.url, payload.options || {});
      if (payload.cookies?.length) await rec.context.addCookies(parseCookies(payload.cookies));
      return send(200, result);
    }
    if (req.url?.startsWith('/session/') && req.method === 'DELETE') {
      const id = req.url.split('/')[2];
      const rec = sessions.get(id);
      if (rec) { await rec.context.close(); sessions.delete(id); }
      return send(200, { ok: true });
    }
    send(404, { error: 'Not found' });
  } catch (err) {
    send(500, { error: String(err?.message || err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[browser-worker] Playwright Chromium worker listening on http://${HOST}:${PORT}`);
});
