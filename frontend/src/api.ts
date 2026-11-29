// REST client (spec §49). Uses cookie session auth; CSRF token echoed on mutations.
import type { Project, Snapshot, CrawlJob, UrlRecord, Asset, Proxy, Site, CrawlLog, DashboardStats, CrawlConfig, User } from './types';

const BASE = '/api/v1';

function csrfToken(): string {
  const m = document.cookie.match(/wc_csrf=([^;]+)/);
  return m ? m[1] : '';
}

async function request<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(opts.headers as Record<string, string> || {}) };
  if (opts.body && typeof opts.body === 'string') headers['Content-Type'] = 'application/json';
  if (['POST', 'PATCH', 'DELETE'].includes(opts.method || 'GET')) {
    const t = csrfToken();
    if (t) headers['X-CSRF-Token'] = t;
  }
  const res = await fetch(BASE + path, { credentials: 'include', ...opts, headers });
  if (res.status === 401) {
    if (!location.pathname.startsWith('/login')) location.href = '/login';
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as any).error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

const get = <T>(p: string) => request<T>(p);
const post = <T>(p: string, body?: unknown) => request<T>(p, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined });
const patch = <T>(p: string, body?: unknown) => request<T>(p, { method: 'PATCH', body: JSON.stringify(body) });
const del = <T>(p: string) => request<T>(p, { method: 'DELETE' });

export interface Page<T> { items: T[]; page: number; pageSize: number; total: number; totalPages: number; }

export const api = {
  login: (username: string, password: string) => post<{ user: User }>('/auth/login', { username, password }),
  logout: () => post('/auth/logout'),
  me: () => get<{ user: User }>('/auth/me'),
  dashboard: () => get<DashboardStats>('/dashboard'),
  search: (q: string) => get<any>(`/search?q=${encodeURIComponent(q)}`),

  projects: (params = '') => get<Page<Project>>(`/projects${params}`),
  project: (id: string) => get<Project>(`/projects/${id}`),
  createProject: (body: Partial<Project>) => post<Project>('/projects', body),
  updateProject: (id: string, body: Partial<Project>) => patch<Project>(`/projects/${id}`, body),
  deleteProject: (id: string) => del(`/projects/${id}`),
  projectSnapshots: (id: string) => get<Page<Snapshot>>(`/projects/${id}/snapshots`),
  startCrawl: (projectId: string, config: Partial<CrawlConfig>) => post<{ crawl: CrawlJob; snapshot: Snapshot }>(`/projects/${projectId}/crawls`, { config }),
  exportProject: (id: string) => get<any>(`/projects/${id}/export`),
  importProject: (body: any) => post<Project>('/projects/import', body),
  projectCookies: (id: string) => get<any[]>(`/projects/${id}/cookies`),
  saveProjectCookies: (id: string, cookies: any[]) => post(`/projects/${id}/cookies`, cookies),
  clearProjectCookies: (id: string) => del(`/projects/${id}/cookies`),

  crawls: () => get<Page<CrawlJob>>('/crawls'),
  crawl: (id: string) => get<{ crawl: CrawlJob; snapshot: Snapshot | null }>(`/crawls/${id}`),
  cancelCrawl: (id: string) => post(`/crawls/${id}/cancel`),
  pauseCrawl: (id: string) => post(`/crawls/${id}/pause`),
  resumeCrawl: (id: string) => post(`/crawls/${id}/resume`),

  snapshot: (id: string) => get<Snapshot>(`/snapshots/${id}`),
  deleteSnapshot: (id: string) => del(`/snapshots/${id}`),
  snapshotAssets: (id: string, params = '') => get<Page<UrlRecord>>(`/snapshots/${id}/assets${params}`),
  snapshotGraph: (id: string) => get<{ nodes: any[]; edges: any[] }>(`/snapshots/${id}/graph`),
  snapshotDiff: (id: string, other: string) => get<any>(`/snapshots/${id}/diff?other=${other}`),
  deploySnapshot: (id: string, body: any) => post<Site>(`/snapshots/${id}/deploy`, body),
  downloadUrl: (id: string, format = 'zip') => `/api/v1/snapshots/${id}/download?format=${format}`,

  assets: (params = '') => get<Page<Asset>>(`/assets${params}`),
  asset: (id: string) => get<any>(`/assets/${id}`),

  proxies: () => get<Proxy[]>('/proxies'),
  createProxy: (body: Partial<Proxy> & { password?: string }) => post<Proxy>('/proxies', body),
  updateProxy: (id: string, body: Partial<Proxy> & { password?: string }) => patch<Proxy>(`/proxies/${id}`, body),
  deleteProxy: (id: string) => del(`/proxies/${id}`),
  duplicateProxy: (id: string) => post<Proxy>(`/proxies/${id}/duplicate`),
  testProxy: (id: string) => post<any>(`/proxies/${id}/test`),

  browserSessions: () => get<any[]>('/browser/sessions'),
  createBrowserSession: (body: any) => post<any>('/browser/sessions', body),
  closeBrowserSession: (id: string) => del(`/browser/sessions/${id}`),
  browserStatus: () => get<any>('/browser/status'),

  sites: () => get<Site[]>('/sites'),
  site: (id: string) => get<Site>(`/sites/${id}`),
  updateSite: (id: string, body: Partial<Site>) => patch<Site>(`/sites/${id}`, body),
  deleteSite: (id: string) => del(`/sites/${id}`),

  importRequest: (text: string) => post<any>('/import-request', { text }),
  logs: (params = '') => get<Page<CrawlLog>>(`/logs${params}`),
  audit: () => get<Page<any>>('/audit'),
  notifications: () => get<any[]>('/notifications'),
  markNotificationRead: (id: string) => patch(`/notifications/${id}`, {}),
  webhooks: () => get<any[]>('/webhooks'),
  createWebhook: (body: any) => post<any>('/webhooks', body),
  deleteWebhook: (id: string) => del(`/webhooks/${id}`),
  settings: () => get<any[]>('/settings'),
  saveSettings: (body: any) => post<any>('/settings', body),
  users: () => get<User[]>('/users'),
  createUser: (body: any) => post<User>('/users', body),
};
