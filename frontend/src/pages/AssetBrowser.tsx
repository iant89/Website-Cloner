import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, type Page } from '../api';
import { Card, Badge, Empty, Modal } from '../components/ui';
import { fmtBytes, type UrlRecord } from '../types';

// Asset Explorer (§63): tree + detail pane with original URL, local URL,
// content type, size, hash, HTTP status, dependencies/dependents.
export default function AssetBrowser({ setToast }: { setToast: (m: string) => void }) {
  const { id } = useParams();
  const [page, setPage] = useState<Page<UrlRecord> | null>(null);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [selected, setSelected] = useState<UrlRecord | null>(null);
  const [asset, setAsset] = useState<any>(null);

  const load = () => {
    if (!id) return;
    const params = new URLSearchParams();
    params.set('pageSize', '500');
    if (q) params.set('q', q);
    if (type) params.set('type', type);
    api.snapshotAssets(id, `?${params}`).then(setPage).catch(e => setToast(e.message));
  };
  useEffect(load, [id, q, type]);

  const select = async (u: UrlRecord) => {
    setSelected(u);
    if (u.assetId) {
      try { setAsset(await api.asset(u.assetId)); } catch { setAsset(null); }
    } else setAsset(null);
  };

  const previewUrl = (u: UrlRecord) => {
    if (!u.localPath || !id) return null;
    return `/preview/${id}/${u.localPath}`;
  };

  return (
    <>
      <div className="topbar">
        <div>
          <h1 className="page-title">Asset Explorer</h1>
          <div className="small muted mono">{id}</div>
        </div>
        <div className="grow" />
        <input className="input" style={{ width: 220 }} placeholder="Filter assets…" value={q} onChange={e => setQ(e.target.value)} />
        <select className="select" style={{ width: 150 }} value={type} onChange={e => setType(e.target.value)}>
          <option value="">All types</option>
          {['HTML', 'CSS', 'JAVASCRIPT', 'IMAGE', 'SVG', 'FONT', 'VIDEO', 'AUDIO', 'JSON', 'OTHER'].map(t => <option key={t}>{t}</option>)}
        </select>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 14, alignItems: 'start' }}>
        <Card title={`Assets (${page?.total ?? 0})`}>
          {!page ? <Empty text="Loading…" /> : page.items.length === 0 ? <Empty text="No assets" /> : (
            <table className="table">
              <thead><tr><th>URL</th><th>Type</th><th>Status</th><th>Size</th><th>Depth</th></tr></thead>
              <tbody>
                {page.items.map(u => (
                  <tr key={u.id} onClick={() => select(u)} style={{ cursor: 'pointer', background: selected?.id === u.id ? 'var(--bg-3)' : undefined }}>
                    <td className="mono small">{u.url.replace(/^https?:\/\/[^/]+/, '')}</td>
                    <td><span className="badge">{(u.contentType || '?').split(';')[0]}</span></td>
                    <td>{u.httpStatus ? <span className={`badge ${u.httpStatus < 400 ? 'ok' : 'err'}`}>{u.httpStatus}</span> : u.error ? <span className="badge err">ERR</span> : '—'}</td>
                    <td>{u.assetId ? fmtBytes(asset?.size || 0) || '—' : '—'}</td>
                    <td className="muted">{u.depth}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Details">
          {!selected ? <Empty text="Select an asset" /> : (
            <dl className="kv">
              <dt>Original URL</dt><dd className="mono small">{selected.url}</dd>
              <dt>Local path</dt><dd className="mono small">{selected.localPath || '—'}</dd>
              <dt>Content type</dt><dd>{selected.contentType || '—'}</dd>
              <dt>HTTP status</dt><dd>{selected.httpStatus ?? '—'}</dd>
              <dt>Depth</dt><dd>{selected.depth}</dd>
              <dt>Size</dt><dd>{asset ? fmtBytes(asset.size) : '—'}</dd>
              <dt>SHA-256</dt><dd className="mono small">{asset?.hash || '—'}</dd>
              <dt>Deduplicated</dt><dd>{asset ? (asset.deduplicated ? 'Yes — shared object' : 'No') : '—'}</dd>
              <dt>Dependencies</dt><dd className="mono small">{asset?.dependencies?.join(', ') || '—'}</dd>
              <dt>Dependents</dt><dd className="mono small">{asset?.dependents?.join(', ') || '—'}</dd>
              <dt>Error</dt><dd>{selected.error || '—'}</dd>
            </dl>
          )}
          {selected && previewUrl(selected) && (
            <a className="btn btn-sm mt" href={previewUrl(selected)!} target="_blank" rel="noreferrer">Open resource ↗</a>
          )}
        </Card>
      </div>
    </>
  );
}
