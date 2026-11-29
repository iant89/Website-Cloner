import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Page } from '../api';
import { Card, Badge, Modal, Field, Empty, Spinner } from '../components/ui';
import { fmtDate, type Project } from '../types';

export default function Projects({ setToast }: { setToast: (m: string) => void }) {
  const [page, setPage] = useState<Page<Project> | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ name: '', rootUrl: '', description: '' });
  const [busy, setBusy] = useState(false);

  const load = (page = 1) =>
    api.projects(`?page=${page}&pageSize=20${q ? `&q=${encodeURIComponent(q)}` : ''}`)
      .then(setPage).catch(e => setToast(e.message));

  useEffect(() => { load(); }, [q]);

  const create = async () => {
    if (!form.name || !form.rootUrl) return setToast('Name and URL are required');
    setBusy(true);
    try {
      const p = await api.createProject(form);
      setToast(`Project "${p.name}" created`);
      setShowNew(false);
      setForm({ name: '', rootUrl: '', description: '' });
      load();
    } catch (e: any) { setToast(e.message); } finally { setBusy(false); }
  };

  const remove = async (p: Project) => {
    if (!confirm(`Delete project "${p.name}" and all its snapshots?`)) return;
    try { await api.deleteProject(p.id); setToast('Project deleted'); load(); } catch (e: any) { setToast(e.message); }
  };

  return (
    <>
      <div className="topbar">
        <h1 className="page-title">Projects</h1>
        <div className="grow" />
        <input className="input" style={{ width: 240 }} placeholder="Search projects…" value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn btn-primary" onClick={() => setShowNew(true)}>+ New Project</button>
      </div>

      <Card>
        {!page ? <Empty text={<Spinner /> as any} /> : page.items.length === 0 ? (
          <Empty text="No projects yet — create one to start cloning websites." />
        ) : (
          <table className="table">
            <thead><tr><th>Name</th><th>Root URL</th><th>Status</th><th>Updated</th><th style={{ width: 240 }} /></tr></thead>
            <tbody>
              {page.items.map(p => (
                <tr key={p.id}>
                  <td><Link to={`/projects/${p.id}`}><strong>{p.name}</strong></Link>{p.description && <div className="small muted">{p.description}</div>}</td>
                  <td className="mono small">{p.rootUrl}</td>
                  <td><Badge status={p.status} /></td>
                  <td className="small muted">{fmtDate(p.updatedAt)}</td>
                  <td>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <Link to={`/projects/${p.id}/crawl`} className="btn btn-sm">Crawl</Link>
                      <Link to={`/projects/${p.id}`} className="btn btn-sm">Details</Link>
                      <button className="btn btn-sm btn-danger" onClick={() => remove(p)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {page && page.totalPages > 1 && (
          <div className="row mt">
            <button className="btn btn-sm" disabled={page.page <= 1} onClick={() => load(page.page - 1)}>← Prev</button>
            <span className="small muted">Page {page.page} of {page.totalPages}</span>
            <button className="btn btn-sm" disabled={page.page >= page.totalPages} onClick={() => load(page.page + 1)}>Next →</button>
          </div>
        )}
      </Card>

      <Modal open={showNew} title="New Project" onClose={() => setShowNew(false)}>
        <Field label="Project name"><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="example.com mirror" /></Field>
        <Field label="Root URL" hint="The website to crawl, e.g. https://example.com"><input className="input" value={form.rootUrl} onChange={e => setForm({ ...form, rootUrl: e.target.value })} placeholder="https://example.com" /></Field>
        <Field label="Description"><textarea className="input" rows={3} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => setShowNew(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={create} disabled={busy}>{busy ? <Spinner /> : 'Create'}</button>
        </div>
      </Modal>
    </>
  );
}
