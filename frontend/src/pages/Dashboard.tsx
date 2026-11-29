import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Card, Badge, Progress, Empty } from '../components/ui';
import { fmtBytes, type DashboardStats } from '../types';

export default function Dashboard({ setToast }: { setToast: (m: string) => void }) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [error, setError] = useState('');

  const load = () => api.dashboard().then(setStats).catch(e => setError(e.message));
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  if (error) return <div className="empty">{error}</div>;
  if (!stats) return <div className="empty"><span className="spinner" /></div>;

  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

  return (
    <>
      <div className="topbar">
        <h1 className="page-title">Dashboard</h1>
        <div className="grow" />
        <Link to="/projects" className="btn">Projects</Link>
        <Link to="/projects" className="btn btn-primary">+ New Project</Link>
      </div>

      <div className="grid-stats mb">
        <Card><div className="stat-value">{stats.totalProjects}</div><div className="stat-label">Projects</div></Card>
        <Card><div className="stat-value" style={{ color: stats.activeCrawls ? 'var(--accent)' : undefined }}>{stats.activeCrawls}</div><div className="stat-label">Active Crawls</div></Card>
        <Card><div className="stat-value" style={{ color: 'var(--ok)' }}>{stats.completedCrawls}</div><div className="stat-label">Completed</div></Card>
        <Card><div className="stat-value" style={{ color: stats.failedCrawls ? 'var(--err)' : undefined }}>{stats.failedCrawls}</div><div className="stat-label">Failed</div></Card>
        <Card><div className="stat-value">{stats.totalSnapshots}</div><div className="stat-label">Snapshots</div></Card>
        <Card><div className="stat-value">{fmtBytes(stats.storageUsedBytes)}</div><div className="stat-label">Storage Used</div></Card>
        <Card><div className="stat-value">{stats.assetsStored}</div><div className="stat-label">Assets Stored</div></Card>
        <Card><div className="stat-value">{stats.pagesCrawled}</div><div className="stat-label">Pages Crawled</div></Card>
      </div>

      <Card title={`Active Crawls (${stats.queue.queued} queued · ${stats.queue.running} running)`}>
        {stats.activeCrawlList.length === 0 ? <Empty text="No active crawls" /> : (
          <table className="table">
            <thead><tr><th>Project</th><th>Status</th><th style={{ width: 180 }}>Progress</th><th>Pages</th><th>Assets</th><th>Bytes</th></tr></thead>
            <tbody>
              {stats.activeCrawlList.map(c => (
                <tr key={c.crawlId}>
                  <td><Link to={`/crawls/${c.crawlId}`}>{c.name}</Link><div className="small muted mono">{c.rootUrl}</div></td>
                  <td><Badge status={c.status} /></td>
                  <td><Progress value={pct(c.pages, 200)} status={c.status} /></td>
                  <td>{c.pages}</td>
                  <td>{c.assets}</td>
                  <td>{fmtBytes(c.bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
