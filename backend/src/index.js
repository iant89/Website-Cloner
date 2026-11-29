// Website Closer API server bootstrap (spec §2, §3): API + scheduler +
// crawler/browser/asset/processor worker pools in one process for local dev;
// in production these scale as separate services (see docker-compose.yml).
import http from 'node:http';
import { config } from './config.js';
import { initStore, store, now } from './store.js';
import { bootstrapAdmin } from './auth.js';
import { createApiServer, audit, notify, fireWebhook } from './api.js';
import { WsHub } from './ws.js';
import { Scheduler, JobType } from './queue.js';
import { Crawler } from './crawler.js';
import { browserClient } from './browserClient.js';

await initStore();
bootstrapAdmin();

const server = http.createServer();
const wsHub = new WsHub(server);

// Active crawl controllers for pause/cancel (spec §70, §71)
const activeCrawls = new Map(); // jobId -> AbortController

const scheduler = new Scheduler({
  [JobType.CRAWL_PAGE]: async (job) => {
    const project = store.find('projects', p => p.id === job.projectId);
    const snapshot = store.find('snapshots', s => s.id === job.snapshotId);
    if (!project || !snapshot) throw new Error('Project or snapshot not found');
    const controller = new AbortController();
    activeCrawls.set(job.id, controller);
    store.update('snapshots', snapshot.id, { status: 'CRAWLING', startedAt: now() });
    store.update('projects', project.id, { status: 'CRAWLING', updatedAt: now() });
    wsHub.crawlStatus(job.id, 'CRAWLING', { projectId: project.id, snapshotId: snapshot.id });
    const crawler = new Crawler({
      signal: controller.signal,
      onProgress: (p) => {
        wsHub.crawlProgress(p);
        // persist live stats so the monitor works over REST polling too
        store.update('snapshots', snapshot.id, {
          pageCount: p.pages, assetCount: p.assets, bytesDownloaded: p.bytes, bytesProcessed: p.bytes,
        });
      },
      onLog: (log) => {
        wsHub.crawlLog(job.id, log);
        store.insert('crawlLogs', { id: 'log_' + Math.random().toString(36).slice(2), crawlId: job.id, timestamp: log.timestamp, level: log.level, message: log.message });
      },
    });
    try {
      const result = await crawler.run(project, job.payload?.config || {}, { snapshotId: snapshot.id, jobId: job.id });
      audit(null, result.status === 'COMPLETE' ? 'SNAPSHOT_CREATED' : 'CRAWL_FINISHED', snapshot.id, { projectId: project.id, status: result.status });
      if (result.status === 'COMPLETE') {
        notify('Crawl completed', `${project.name}: ${result.stats.pages} pages, ${result.stats.assets} assets`);
        fireWebhook('crawl.completed', { project, snapshot: store.find('snapshots', s => s.id === snapshot.id) });
        fireWebhook('snapshot.created', { project, snapshot: store.find('snapshots', s => s.id === snapshot.id) });
      } else if (result.status === 'CANCELLED') {
        fireWebhook('crawl.failed', { project, snapshot });
      }
      wsHub.crawlStatus(job.id, result.status);
    } finally {
      activeCrawls.delete(job.id);
    }
  },
}, { workers: config.maxWorkers });

// Wire pause/cancel into the queue layer via job status polling: the crawler
// checks its AbortSignal; queue pause/cancel set job status, and the scheduler
// loop below translates that into aborts. (Pause preserves state in the store.)
setInterval(() => {
  for (const [jobId, controller] of activeCrawls) {
    const job = store.find('crawlJobs', j => j.id === jobId);
    if (job && (job.status === 'CANCELLED')) controller.abort();
  }
}, 1000);

const apiServer = createApiServer({ wsHub, crawlerRunner: null });
server.on('request', (req, res) => apiServer.emit('request', req, res));

server.listen(config.port, config.host, () => {
  console.log(`[api] Website Closer API listening on http://${config.host}:${config.port}`);
  console.log(`[api] WebSocket endpoint: ws://${config.host}:${config.port}/ws`);
  console.log(`[api] Preview: http://${config.host}:${config.port}/preview/{snapshotId}/`);
  scheduler.start();
  browserClient.health().then(ok => console.log(`[browser] Browser worker ${ok ? 'available' : 'unavailable (HTTP crawler active)'} at ${config.browserWorkerUrl}`));
});

process.on('SIGTERM', () => { scheduler.stop(); store.flush(); process.exit(0); });
process.on('SIGINT', () => { scheduler.stop(); store.flush(); process.exit(0); });
