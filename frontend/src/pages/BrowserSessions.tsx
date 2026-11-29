import { useEffect, useState } from 'react';
import { api } from '../api';
import { Card, Badge, Modal, Field, Empty } from '../components/ui';

// Browser sessions (§10, §49): Playwright contexts per project.
export default function BrowserSessions({ setToast }: { setToast: (m: string) => void }) {
  const [sessions, setSessions] = useState<any[]>([]);
  const [status, setStatus] = useState<any>(null);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ name: '', projectId: '', viewportWidth: 1920, viewportHeight: 1080, userAgent: '' });

  const load = () => {
    api.browserSessions().then(setSessions).catch(e => setToast(e.message));
    api.browserStatus().then(setStatus).catch(() => {});
  };
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, []);

  const create = async () => {
    try {
      await api.createBrowserSession(form);
      setToast('Browser session created');
      setShowNew(false);
      load();
    } catch (e: any) { setToast(e.message); }
  };

  const close = async (id: string) => {
    try { await api.closeBrowserSession(id); setToast('Session closed'); load(); } catch (e: any) { setToast(e.message); }
  };

  return (
    <>
      <div className="topbar">
        <h1 className="page-title">Browser Sessions</h1>
        <div className="grow" />
        <Badge status={status?.available ? 'ONLINE' : 'OFFLINE'} />
        <span className="small muted">{status?.available ? `Chromium · ${status.sessions ?? 0} contexts` : 'Browser worker unreachable — HTTP-only crawling'}</span>
        <button className="btn btn-primary" onClick={() => setShowNew(true)}>+ New Session</button>
      </div>

      <Card>
        {sessions.length === 0 ? <Empty text="No persistent browser sessions. Sessions hold cookies, localStorage and cache per project (§10)." /> : (
          <table className="table">
            <thead><tr><th>Name</th><th>Project</th><th>Viewport</th><th>Created</th><th style={{ width: 120 }} /></tr></thead>
            <tbody>
              {sessions.map(s => (
                <tr key={s.id}>
                  <td><strong>{s.name}</strong><div className="mono small muted">{s.id}</div></td>
                  <td className="mono small">{s.projectId || '—'}</td>
                  <td>{s.viewport?.width}×{s.viewport?.height}</td>
                  <td className="small muted">{new Date(s.createdAt).toLocaleString()}</td>
                  <td style={{ textAlign: 'right' }}><button className="btn btn-sm btn-danger" onClick={() => close(s.id)}>Close</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={showNew} title="New Browser Session" onClose={() => setShowNew(false)}>
        <Field label="Session name"><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="staging-login" /></Field>
        <Field label="Project ID (for cookie isolation)"><input className="input mono" value={form.projectId} onChange={e => setForm({ ...form, projectId: e.target.value })} /></Field>
        <div className="field-row">
          <Field label="Viewport width"><input className="input" type="number" value={form.viewportWidth} onChange={e => setForm({ ...form, viewportWidth: +e.target.value })} /></Field>
          <Field label="Viewport height"><input className="input" type="number" value={form.viewportHeight} onChange={e => setForm({ ...form, viewportHeight: +e.target.value })} /></Field>
        </div>
        <Field label="User agent (optional)"><input className="input mono" value={form.userAgent} onChange={e => setForm({ ...form, userAgent: e.target.value })} /></Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => setShowNew(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={create} disabled={!form.name}>Create</button>
        </div>
      </Modal>
    </>
  );
}
