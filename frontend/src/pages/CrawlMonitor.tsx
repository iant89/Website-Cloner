import { useEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api';
import { wsClient } from '../ws';
import { Card, Badge, Progress, Empty } from '../components/ui';
import { fmtBytes, type CrawlJob, type Snapshot, type CrawlLog, type WsProgress } from '../types';

// Crawl Monitor (spec §30) + Realtime Log Viewer (spec §62).
function LogViewer({ crawlId }: { crawlId: string }) {
  const [logs, setLogs] = useState<CrawlLog[]>([]);
  const [level, setLevel] = useState('INFO');
  const [q, setQ] = useState('');
  const [paused, setPaused] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.logs(`?crawlId=${crawlId}&pageSize=500`).then(r => setLogs(r.items)).catch(() => {});
    const unsub = wsClient.subscribe('crawl.logs', (msg: any) => {
      if (msg.crawlId !== crawlId || paused) return;
      setLogs(prev => [...prev.slice(-999), { id: Math.random().toString(36), crawlId, ...msg }]);
    });
    return unsub;
  }, [crawlId, paused]);

  useEffect(() => {
    if (autoScroll && boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight;
  }, [logs, autoScroll]);

  const filtered = logs.filter(l => {
    const order = ['DEBUG', 'INFO', 'WARN', 'ERROR'];
    const passLevel = level === 'ALL' || order.indexOf(l.level) >= order.indexOf(level);
    const passQ = !q || l.message.toLowerCase().includes(q.toLowerCase());
    return passLevel && passQ;
  });

  const download = () => {
    const text = filtered.map(l => `${l.timestamp} ${l.level.padEnd(5)} ${l.message}`).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = `crawl-${crawlId}.log`;
    a.click();
  };

  return (
    <Card title="Realtime Logs (§31 / §62)">
      <div className="row mb">
        <select className="select" style={{ width: 130 }} value={level} onChange={e => setLevel(e.target.value)}>
          {['ALL', 'DEBUG', 'INFO', 'WARN', 'ERROR'].map(l => <option key={l}>{l}</option>)}
        </select>
        <input className="input" style={{ width: 200 }} placeholder="Filter…" value={q} onChange={e => setQ(e.target.value)} />
        <div className="grow" />
        <button className={`btn btn-sm ${paused ? 'btn-primary' : ''}`} onClick={() => setPaused(p => !p)}>{paused ? '▶ Resume' : '⏸ Pause'}</button>
        <button className="btn btn-sm" onClick={() => setAutoScroll(a => !a)}>{autoScroll ? 'Auto-scroll: ON' : 'Auto-scroll: OFF'}</button>
        <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(filtered.map(l => l.message).join('\n'))}>Copy</button>
        <button className="btn btn-sm" onClick={download}>Download</button>
      </div>
      <div className="log-viewer" ref={boxRef}>
        {filtered.length === 0 ? <span className="muted">No log entries yet…</span> : filtered.map((l, i) => (
          <div key={l.id || i} className={`log-line log-${l.level}`}>
            {new Date(l.timestamp).toLocaleTimeString('en-GB')} [{l.level}] {l.message}
          </div>
        ))}
      </div>
    </Card>
  );
}

export function CrawlLogViewer({ crawlId }: { crawlId: string }) {
  return <LogViewer crawlId={crawlId} />;
}

export default function CrawlMonitor({ listMode, setToast }: { listMode?: boolean; setToast: (m: string) => void }) {
  const { id } = useParams();
  const [progress, setProgress] = useState<WsProgress | null>(null);
  const [job, setJob] = useState<CrawlJob | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [list, setList] = useState<CrawlJob[]>([]);

  const loadCrawl = () => {
    if (!id) return;
    api.crawl(id).then(r => { setJob(r.crawl); setSnapshot(r.snapshot); }).catch(e => setToast(e.message));
  };

  useEffect(() => {
    if (listMode) {
      api.crawls().then(r => setList(r.items)).catch(e => setToast(e.message));
      const t = setInterval(() => api.crawls().then(r => setList(r.items)).catch(() => {}), 5000);
      return () => clearInterval(t);
    }
    loadCrawl();
    const t = setInterval(loadCrawl, 5000);
    const unsub = wsClient.onProgress(p => { if (p.crawlId === id) setProgress(p); });
    const unsub2 = wsClient.onStatus((s: any) => { if (s.crawlId === id) { loadCrawl(); } });
    return () => { clearInterval(t); unsub(); unsub2(); };
  }, [id, listMode]);

  const act = async (fn: () => Promise<any>, done: string) => {
    try { await fn(); setToast(done); loadCrawl(); } catch (e: any) { setToast(e.message); }
  };

  if (listMode) {
    return (
      <>
        <div className="topbar"><h1 className="page-title">Crawl Monitor</h1></div>
        <Card>
          {list.length === 0 ? <Empty text="No crawls yet" /> : (
            <table className="table">
              <thead><tr><th>Crawl</th><th>Status</th><th>Snapshot</th><th>Created</th><th /></tr></thead>
              <tbody>
                {list.map(j => (
                  <tr key={j.id}>
                    <td className="mono small">{j.id}</td>
                    <td><Badge status={j.status} /></td>
                    <td className="mono small">{j.snapshotId}</td>
                    <td className="small muted">{new Date(j.createdAt).toLocaleString()}</td>
                    <td style={{ textAlign: 'right' }}><Link to={`/crawls/${j.id}`} className="btn btn-sm">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </>
    );
  }

  if (!job) return <div className="empty"><span className="spinner" /></div>;

  const pct = progress?.progress ?? (snapshot ? Math.min(100, Math.round((snapshot.pageCount / Math.max(1, 1)) * 100)) : 0);
  const status = progress?.status || job.status;

  return (
    <>
      <div className="topbar">
        <div>
          <h1 className="page-title">Crawl Monitor</h1>
          <div className="small muted mono">{job.id}</div>
        </div>
        <div className="grow" />
        <Badge status={status} />
        {status === 'RUNNING' && <button className="btn" onClick={() => act(() => api.pauseCrawl(job.id), 'Pause requested')}>⏸ Pause</button>}
        {status === 'PAUSED' && <button className="btn" onClick={() => act(() => api.resumeCrawl(job.id), 'Resume requested')}>▶ Resume</button>}
        {['RUNNING', 'QUEUED', 'PAUSED'].includes(status) && (
          <button className="btn btn-danger" onClick={() => { if (confirm('Cancel this crawl? A partial snapshot will remain inspectable (§70).')) act(() => api.cancelCrawl(job.id), 'Cancellation requested'); }}>■ Cancel Crawl</button>
        )}
        {snapshot && <Link to={`/snapshots/${snapshot.id}`} className="btn">Snapshot</Link>}
      </div>

      <div className="grid-stats mb">
        <Card><div className="stat-value">{progress?.pages ?? snapshot?.pageCount ?? 0}</div><div className="stat-label">Pages</div></Card>
        <Card><div className="stat-value">{progress?.assets ?? snapshot?.assetCount ?? 0}</div><div className="stat-label">Assets</div></Card>
        <Card><div className="stat-value">{fmtBytes(progress?.bytes ?? snapshot?.bytesDownloaded ?? 0)}</div><div className="stat-label">Bytes</div></Card>
        <Card><div className="stat-value" style={{ color: 'var(--err)' }}>{progress?.errors ?? snapshot?.failedRequests ?? 0}</div><div className="stat-label">Errors</div></Card>
        <Card><div className="stat-value" style={{ color: 'var(--warn)' }}>{progress?.warnings ?? 0}</div><div className="stat-label">Warnings</div></Card>
        <Card><div className="stat-value">{progress?.performance.requestsPerSecond?.toFixed(1) ?? '—'}</div><div className="stat-label">Requests/s</div></Card>
        <Card><div className="stat-value">{progress?.performance.avgLatencyMs ?? '—'}{progress && ' ms'}</div><div className="stat-label">Avg latency</div></Card>
        <Card>
          <div className="stat-value">{progress?.queue.pending ?? '—'}</div>
          <div className="stat-label">Queue pending · {progress?.queue.active ?? 0} active · {progress?.queue.complete ?? 0} done</div>
        </Card>
      </div>

      <Card title="Overall Progress" className="mb">
        <div className="row-between mb">
          <strong>{pct}%</strong>
          <span className="small muted">{snapshot?.requestedUrl || '—'}</span>
        </div>
        <Progress value={pct} status={status} />
      </Card>

      {id && <LogViewer crawlId={id} />}
    </>
  );
}
