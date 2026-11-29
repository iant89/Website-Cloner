import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { api } from '../api';
import { Card, Badge, Field, Modal, Empty } from '../components/ui';
import { fmtDate, fmtBytes, type Project, type Snapshot } from '../types';

export default function ProjectDetail({ setToast }: { setToast: (m: string) => void }) {
  const { id } = useParams();
  const nav = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: '', description: '' });
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);

  const load = () => {
    if (!id) return;
    api.project(id).then(p => { setProject(p); setForm({ name: p.name, description: p.description }); }).catch(e => setToast(e.message));
    api.projectSnapshots(id).then(r => setSnapshots(r.items)).catch(() => {});
  };
  useEffect(load, [id]);

  const save = async () => {
    try { await api.updateProject(id!, form); setToast('Project updated'); setEditing(false); load(); } catch (e: any) { setToast(e.message); }
  };

  const deleteSnapshot = async (sid: string) => {
    if (!confirm('Delete this snapshot?')) return;
    try { await api.deleteSnapshot(sid); setToast('Snapshot deleted'); load(); } catch (e: any) { setToast(e.message); }
  };

  const doExport = async () => {
    try { const cfg = await api.exportProject(id!); navigator.clipboard.writeText(JSON.stringify(cfg, null, 2)); setToast('Project configuration copied (secrets excluded)'); } catch (e: any) { setToast(e.message); }
  };

  const doImport = async () => {
    try {
      const p = await api.importProject(JSON.parse(importText));
      setToast(`Imported as project "${p.name}"`);
      setShowImport(false);
      nav(`/projects/${p.id}`);
    } catch (e: any) { setToast(e.message); }
  };

  const clearCookies = async () => {
    if (!confirm('Clear this project\'s cookie jar?')) return;
    try { await api.clearProjectCookies(id!); setToast('Cookie jar cleared'); } catch (e: any) { setToast(e.message); }
  };

  if (!project) return <div className="empty"><span className="spinner" /></div>;

  return (
    <>
      <div className="topbar">
        <div>
          <h1 className="page-title">{project.name}</h1>
          <div className="small muted mono">{project.rootUrl}</div>
        </div>
        <div className="grow" />
        <Badge status={project.status} />
        <Link to={`/projects/${id}/crawl`} className="btn btn-primary">▶ New Crawl</Link>
        <button className="btn" onClick={() => setEditing(true)}>Edit</button>
        <button className="btn" onClick={doExport}>Export</button>
        <button className="btn" onClick={() => setShowImport(true)}>Import</button>
        <button className="btn" onClick={clearCookies}>Clear Cookies</button>
      </div>

      <div className="grid-stats mb">
        <Card><div className="stat-value">{snapshots.length}</div><div className="stat-label">Snapshots</div></Card>
        <Card><div className="stat-value">{fmtBytes(snapshots.reduce((a, s) => a + s.bytesDownloaded, 0))}</div><div className="stat-label">Total Downloaded</div></Card>
        <Card><div className="stat-value">{snapshots.reduce((a, s) => a + s.pageCount, 0)}</div><div className="stat-label">Pages Crawled</div></Card>
        <Card><div className="stat-value">{snapshots.reduce((a, s) => a + s.assetCount, 0)}</div><div className="stat-label">Assets Captured</div></Card>
      </div>

      <Card title="Snapshots (version history — §56)">
        {snapshots.length === 0 ? <Empty text="No snapshots yet. Start a crawl to create one." /> : (
          <table className="table">
            <thead><tr><th>#</th><th>Status</th><th>Requested URL</th><th>Pages</th><th>Assets</th><th>Size</th><th>Completed</th><th style={{ width: 260 }} /></tr></thead>
            <tbody>
              {snapshots.map((s, i) => (
                <tr key={s.id}>
                  <td>{snapshots.length - i}</td>
                  <td><Badge status={s.status} /></td>
                  <td className="mono small">{s.requestedUrl}</td>
                  <td>{s.pageCount}</td>
                  <td>{s.assetCount}</td>
                  <td>{fmtBytes(s.bytesDownloaded)}</td>
                  <td className="small muted">{fmtDate(s.completedAt)}</td>
                  <td>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <Link to={`/snapshots/${s.id}`} className="btn btn-sm">Details</Link>
                      <Link to={`/snapshots/${s.id}/assets`} className="btn btn-sm">Assets</Link>
                      <a href={api.downloadUrl(s.id)} className="btn btn-sm">ZIP</a>
                      <a href={api.downloadUrl(s.id, 'tar.gz')} className="btn btn-sm">TAR</a>
                      <button className="btn btn-sm btn-danger" onClick={() => deleteSnapshot(s.id)}>✕</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={editing} title="Edit Project" onClose={() => setEditing(false)}>
        <Field label="Name"><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Description"><textarea className="input" rows={3} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => setEditing(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={save}>Save</button>
        </div>
      </Modal>

      <Modal open={showImport} title="Import Project Configuration" onClose={() => setShowImport(false)}>
        <Field label="Paste project.json (exported configuration — secrets excluded)">
          <textarea className="input" rows={10} value={importText} onChange={e => setImportText(e.target.value)} placeholder='{ "name": "...", "rootUrl": "..." }' />
        </Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => setShowImport(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={doImport}>Import</button>
        </div>
      </Modal>
    </>
  );
}
