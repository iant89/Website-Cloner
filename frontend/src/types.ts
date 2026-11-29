// API models (spec §5, §6, §51)
export type ProjectStatus = 'CREATED' | 'QUEUED' | 'CRAWLING' | 'PROCESSING' | 'COMPLETE' | 'PARTIAL' | 'FAILED' | 'CANCELLED';
export type CrawlStatus = 'QUEUED' | 'RUNNING' | 'PAUSED' | 'COMPLETE' | 'FAILED' | 'CANCELLED';
export type SnapshotStatus = 'QUEUED' | 'CRAWLING' | 'COMPLETE' | 'PARTIAL' | 'FAILED' | 'CANCELLED';

export interface User { id: string; username: string; role: 'ADMIN' | 'USER' | 'VIEWER'; createdAt: string; }

export interface Project {
  id: string; name: string; description: string; rootUrl: string;
  ownerId: string; status: ProjectStatus; configurationId: string | null;
  activeSnapshotId: string | null; createdAt: string; updatedAt: string;
}

export interface Snapshot {
  id: string; projectId: string; status: SnapshotStatus;
  startedAt: string; completedAt: string | null; requestedUrl: string;
  pageCount: number; assetCount: number;
  htmlCount: number; cssCount: number; jsCount: number; imageCount: number;
  fontCount: number; svgCount: number; mediaCount: number;
  bytesDownloaded: number; bytesProcessed: number;
  failedRequests: number; blockedRequests: number; skippedRequests: number;
  artifactPath: string | null;
}

export interface CrawlJob {
  id: string; type: string; projectId: string; snapshotId: string;
  priority: number; attempt: number; status: CrawlStatus;
  createdAt: string; startedAt: string | null; completedAt: string | null; error: string | null;
}

export interface UrlRecord {
  id: string; snapshotId: string; url: string; normalizedUrl: string; depth: number;
  status: string; contentType: string | null; httpStatus: number | null;
  assetId: string | null; localPath: string | null; error: string | null;
}

export interface Asset {
  id: string; hash: string; contentType: string; size: number; storagePath: string; deduplicated?: boolean;
}

export interface Proxy {
  id: string; name: string; host: string; port: number; username: string;
  enabled: boolean; status: 'ONLINE' | 'OFFLINE' | 'AUTH_FAILED' | 'TIMEOUT';
  lastTest: string | null; hasPassword?: boolean; password?: string;
}

export interface Site {
  id: string; name: string; hostname: string; snapshotId: string; projectId: string;
  provider: string; status: 'ONLINE' | 'OFFLINE'; createdAt: string;
  requests?: number; bandwidthBytes?: number;
}

export interface CrawlLog { id: string; crawlId: string; timestamp: string; level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR'; message: string; }

export interface DashboardStats {
  activeCrawls: number; completedCrawls: number; failedCrawls: number;
  totalProjects: number; totalSnapshots: number; storageUsedBytes: number;
  assetsStored: number; pagesCrawled: number;
  queue: { queued: number; running: number };
  activeCrawlList: Array<{ crawlId: string; projectId: string; name: string; rootUrl: string; status: string; pages: number; assets: number; bytes: number }>;
}

export interface CrawlConfig {
  maxDepth: number; maxPages: number; maxAssets: number; maxBytes: number;
  maxFileSize: number; maxDurationSeconds: number; maxRedirects: number;
  followExternalLinks: boolean; maxExternalDomains: number; followRedirects: boolean;
  resources: { html: boolean; css: boolean; javascript: boolean; images: boolean; fonts: boolean; svg: boolean; media: boolean };
  enableJavaScript: boolean; browser: string; viewport: { width: number; height: number };
  proxyId: string | null; minDelayMs: number; maxDelayMs: number;
  perHostConcurrency: number; concurrency: number;
  includePatterns: string[]; excludePatterns: string[];
  customHeaders: Record<string, string>; cookies: Array<{ name: string; value: string }>;
  robotsMode: 'RESPECT_ROBOTS' | 'IGNORE_ROBOTS' | 'CUSTOM_POLICY';
  timeoutMs: number; maxRetries: number; userAgent: string;
  customDataAttrs: string[]; allowPrivateNetworks: boolean;
}

export interface WsProgress {
  type: string; crawlId: string; snapshotId: string;
  pages: number; assets: number; bytes: number; progress: number; status: string;
  queue: { pending: number; active: number; complete: number };
  performance: { requestsPerSecond: number; avgLatencyMs: number };
  errors: number; warnings: number;
}

export function fmtBytes(n: number): string {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}
export function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
}
export function statusBadgeClass(status: string): string {
  switch (status) {
    case 'COMPLETE': case 'ONLINE': case 'STORED': case 'UP': return 'ok';
    case 'RUNNING': case 'CRAWLING': case 'PROCESSING': case 'ACTIVE': return 'info';
    case 'QUEUED': case 'CREATED': case 'PAUSED': case 'PARTIAL': return 'warn';
    case 'FAILED': case 'CANCELLED': case 'OFFLINE': case 'AUTH_FAILED': case 'TIMEOUT': return 'err';
    default: return '';
  }
}
