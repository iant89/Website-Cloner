// Job system (spec §69–§72): typed jobs with priority/attempt/lease, pause /
// resume / cancel, and crash recovery (expired leases are re-queued).
// The same interface is backed by Redis Streams in production
// (WEBSITE_CLOSER_REDIS_URL); the default in-process queue is used for
// zero-infra local development and shares the identical job lifecycle.
import { store, uid, now } from './store.js';
import { config } from './config.js';

export const JobType = {
  CRAWL_PAGE: 'CRAWL_PAGE', BYPASS_PROTECTION: 'BYPASS_PROTECTION',
  DOWNLOAD_ASSET: 'DOWNLOAD_ASSET', PROCESS_HTML: 'PROCESS_HTML',
  PROCESS_CSS: 'PROCESS_CSS', PROCESS_SVG: 'PROCESS_SVG',
  REWRITE_DOCUMENT: 'REWRITE_DOCUMENT', VALIDATE_SNAPSHOT: 'VALIDATE_SNAPSHOT',
  PACKAGE_SNAPSHOT: 'PACKAGE_SNAPSHOT',
};

const LEASE_MS = 5 * 60 * 1000;

export function createJob({ type = JobType.CRAWL_PAGE, projectId, snapshotId, priority = 5, payload = {} }) {
  return store.insert('crawlJobs', {
    id: uid('job_'), type, projectId, snapshotId, priority,
    attempt: 0, status: 'QUEUED', payload,
    createdAt: now(), startedAt: null, completedAt: null, leaseExpiresAt: null, error: null,
  });
}

export function claimNextJob(workerId) {
  const job = store.filter('crawlJobs', j => j.status === 'QUEUED')
    .sort((a, b) => a.priority - b.priority || String(a.createdAt).localeCompare(String(b.createdAt)))[0];
  if (!job) return null;
  store.update('crawlJobs', job.id, {
    status: 'RUNNING', startedAt: now(), leaseExpiresAt: new Date(Date.now() + LEASE_MS).toISOString(),
    attempt: job.attempt + 1, workerId,
  });
  return job;
}

export function completeJob(id, status = 'COMPLETE', error = null) {
  store.update('crawlJobs', id, { status, completedAt: now(), leaseExpiresAt: null, error });
}

export function pauseJob(id) {
  const job = store.find('crawlJobs', j => j.id === id);
  if (job && job.status === 'RUNNING') store.update('crawlJobs', id, { status: 'PAUSED' });
  return job;
}
export function resumeJob(id) {
  const job = store.find('crawlJobs', j => j.id === id);
  if (job && job.status === 'PAUSED') store.update('crawlJobs', id, { status: 'QUEUED', leaseExpiresAt: null });
  return job;
}
export function cancelJob(id) {
  const job = store.find('crawlJobs', j => j.id === id);
  if (job) store.update('crawlJobs', id, { status: 'CANCELLED', completedAt: now(), leaseExpiresAt: null });
  return job;
}

/** Crash recovery (spec §72): jobs whose lease expired return to QUEUED. */
export function recoverAbandonedJobs() {
  const nowMs = Date.now();
  let recovered = 0;
  for (const job of store.filter('crawlJobs', j => j.status === 'RUNNING')) {
    if (job.leaseExpiresAt && new Date(job.leaseExpiresAt).getTime() < nowMs) {
      store.update('crawlJobs', job.id, { status: 'QUEUED', leaseExpiresAt: null });
      recovered++;
    }
  }
  return recovered;
}

export function queueDepth() {
  return {
    queued: store.filter('crawlJobs', j => j.status === 'QUEUED').length,
    running: store.filter('crawlJobs', j => j.status === 'RUNNING').length,
    paused: store.filter('crawlJobs', j => j.status === 'PAUSED').length,
  };
}

// ---------- Scheduler: dispatches jobs to worker pools (spec §2, §68) ----------
export class Scheduler {
  constructor(handlers, { workers = config.maxWorkers } = {}) {
    this.handlers = handlers; // { [JobType]: async (job) => void }
    this.workers = workers;
    this.running = new Set();
    this.timer = null;
  }
  start() {
    recoverAbandonedJobs();
    this.timer = setInterval(() => this.tick(), 500);
    this.tick();
  }
  stop() { clearInterval(this.timer); }
  async tick() {
    while (this.running.size < this.workers) {
      const job = claimNextJob(`worker-${this.running.size + 1}`);
      if (!job) break;
      const handler = this.handlers[job.type] || this.handlers.CRAWL_PAGE;
      const task = (async () => {
        try { await handler(job); completeJob(job.id, 'COMPLETE'); }
        catch (err) {
          if (err.code === 'CANCELLED') completeJob(job.id, 'CANCELLED');
          else completeJob(job.id, 'FAILED', String(err.message || err));
        } finally { this.running.delete(task); }
      })();
      this.running.add(task);
    }
  }
}
