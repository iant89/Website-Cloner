import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api';
import { Card, Badge, Empty } from '../components/ui';
import { fmtBytes, fmtDate, type Snapshot, type UrlRecord } from '../types';

// Snapshot details (§53, §56-58): stats, diff, asset graph, search, download.
export default function SnapshotDetail({ setToast }: { setToast: (m: string) => void }) {
  const { id } = useParams();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [tab, setTab] = useState<'overview' | 'graph' | 'diff' | 'search'>('overview');
  const [graph, setGraph] = useState<{ nodes: any[]; edges: any[] } | null>(null);
  const [diff, setDiff] = useState<any>(null);
  const [otherId, setOtherId] = useState('');
  const [siblings, setSiblings] = useState<Snapshot[]>([]);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any>(null);
  const [iframeKey, setIframeKey] = useState(0);

  useEffect(() => {
    if (!id) return;
    api.snapshot(id).then(setSnap).catch(e => setToast(e.message));
    api.snapshotGraph(id).then(setGraph).catch(() => setGraph({ nodes: [], edges: [] }));
  }, [id]);

  useEffect(() => {
    if (snap) api.projectSnapshots(snap.projectId).then(r => setSiblings(r.items)).catch(() => {});
  }, [snap?.projectId]);

  const doDiff = async () => {
    if (!otherId || !id) return;
    try { setDiff(await api.snapshotDiff(id, otherId)); } catch (e: any) { setToast(e.message); }
  };

  const doSearch = async () => {
    if (!q) return;
    try { setResults(await api.search(q)); } catch (e: any) { setToast(e.message); }
  };

  if (!snap) return <div className="empty"><span className="spinner" /></div>;

  const counts: Array<[string, number]> = [
    ['HTML', snap.htmlCount], ['CSS', snap.cssCount], ['JS', snap.jsCount],
    ['Images', snap.imageCount], ['Fonts', snap.fontCount], ['SVG', snap.svgCount], ['Media', snap.mediaCount],
  ];

  return (
    <>
      <div className="topbar">
        <div>
          <h1 className="page-title">Snapshot</h1>
          <div className="small muted mono">{snap.requestedUrl}</div>
        </div>
        <div className="grow" />
        <Badge status={snap.status} />
        <a href={api.downloadUrl(snap.id)} className="btn">⬇ ZIP (§83)</a>
        <a href={api.downloadUrl(snap.id, 'tar.gz')} className="btn">⬇ TAR.GZ</a>
        <Link to={`/snapshots/${snap.id}/assets`} className="btn">Asset Explorer</Link>
      </div>

      <div className="tabs">
        {[['overview', 'Overview'], ['graph', 'URL Graph (§64)'], ['diff', 'Diff (§57)'], ['search', 'Search (§58)']].map(([k, label]) => (
          <div key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k as any)}>{label}</div>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <div className="grid-stats mb">
            <Card><div className="stat-value">{snap.pageCount}</div><div className="stat-label">Pages</div></Card>
            <Card><div className="stat-value">{snap.assetCount}</div><div className="stat-label">Assets</div></Card>
            <Card><div className="stat-value">{fmtBytes(snap.bytesDownloaded)}</div><div className="stat-label">Downloaded</div></Card>
            <Card><div className="stat-value">{snap.failedRequests}</div><div className="stat-label">Failed</div></Card>
            <Card><div className="stat-value">{snap.blockedRequests}</div><div className="stat-label">Blocked (SSRF/robots)</div></Card>
            <Card><div className="stat-value">{snap.skippedRequests}</div><div className="stat-label">Skipped</div></Card>
          </div>
          <Card title="Counts by type" className="mb">
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {counts.map(([label, n]) => <span key={label} className="badge">{label}: {n}</span>)}
            </div>
          </Card>
          <Card title="Local Preview (§53)">
            <div className="row-between mb">
              <span className="small muted">Serves the rewritten, offline-capable copy.</span>
              <a className="btn btn-sm" href={`/preview/${snap.id}/`} target="_blank" rel="noreferrer">Open Preview ↗</a>
            </div>
            <iframe key={iframeKey} title="preview" src={`/preview/${snap.id}/`} style={{ width: '100%', height: 360, border: '1px solid var(--border)', borderRadius: 6, background: '#fff' }} />
          </Card>
          <Card title="Execution Record (§94)" className="mt">
            <dl className="kv">
              <dt>Started</dt><dd>{fmtDate(snap.startedAt)}</dd>
              <dt>Completed</dt><dd>{fmtDate(snap.completedAt)}</dd>
              <dt>Artifact</dt><dd className="mono small">{snap.artifactPath || '—'}</dd>
            </dl>
          </Card>
        </>
      )}

      {tab === 'graph' && (
        <Card title="Asset Dependency Graph (§52)">
          {!graph || graph.nodes.length === 0 ? <Empty text="No graph data" /> : (
            <>
              <div className="small muted mb">Hover a node to see dependencies. Edges point from referrer to reference.</div>
              <div style={{ overflow: 'auto', maxHeight: 480 }}>
                <table className="table">
                  <thead><tr><th>Node</th><th>Type</th><th>Size</th><th>Depends on</th></tr></thead>
                  <tbody>
                    {graph.nodes.slice(0, 300).map((n: any) => (
                      <tr key={n.id}>
                        <td className="mono small">{n.label}</td>
                        <td><span className="badge">{n.kind || n.type}</span></td>
                        <td>{n.size ? fmtBytes(n.size) : '—'}</td>
                        <td className="mono small muted">{(graph.edges.filter(e => e.from === n.id).map(e => e.to).slice(0, 5).join(', ') || '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}

      {tab === 'diff' && (
        <Card title="Snapshot Differences">
          <div className="row mb">
            <select className="select" style={{ width: 360 }} value={otherId} onChange={e => setOtherId(e.target.value)}>
              <option value="">Compare with…</option>
              {siblings.filter(s => s.id !== snap.id).map(s => <option key={s.id} value={s.id}>{s.requestedUrl} · {fmtDate(s.completedAt)}</option>)}
            </select>
            <button className="btn" onClick={doDiff} disabled={!otherId}>Compare</button>
          </div>
          {diff ? (
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <span className="badge ok">+ {diff.added?.length ?? 0} added</span>
              <span className="badge err">− {diff.removed?.length ?? 0} removed</span>
              <span className="badge warn">~ {diff.changed?.length ?? 0} modified</span>
              {(diff.changed || []).slice(0, 30).map((c: any) => (
                <div key={c.path} className="mono small" style={{ width: '100%' }}>~ {c.path}</div>
              ))}
            </div>
          ) : <Empty text="Select another snapshot to compare" />}
        </Card>
      )}

      {tab === 'search' && (
        <Card title="Search projects, snapshots, URLs, assets, logs">
          <div className="row mb">
            <input className="input" style={{ width: 360 }} placeholder='e.g. "logo.svg"' value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && doSearch()} />
            <button className="btn" onClick={doSearch}>Search</button>
          </div>
          {results && (
            ['projects', 'snapshots', 'urls', 'assets', 'logs'].map(section => (
              <div key={section} className="mb">
                <div className="card-title">{section} ({(results as any)[section]?.length ?? 0})</div>
                {((results as any)[section] || []).slice(0, 10).map((r: any, i: number) => (
                  <div key={i} className="mono small">{r.name || r.url || r.message || r.id}</div>
                ))}
              </div>
            ))
          )}
        </Card>
      )}
    </>
  );
}
