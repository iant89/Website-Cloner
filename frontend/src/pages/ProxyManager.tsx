import { useEffect, useState } from 'react';
import { api } from '../api';
import { Card, Badge, Modal, Field, Empty, Spinner } from '../components/ui';
import type { Proxy } from '../types';

// Proxy Management (§12-13): passwords encrypted at rest, masked in UI/API.
export default function ProxyManager({ setToast }: { setToast: (m: string) => void }) {
  const [proxies, setProxies] = useState<Proxy[] | null>(null);
  const [editing, setEditing] = useState<Partial<Proxy> | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () => api.proxies().then(setProxies).catch(e => setToast(e.message));
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!editing?.name || !editing.host || !editing.port) return setToast('Name, host and port are required');
    setBusy(true);
    try {
      if (editing.id) await api.updateProxy(editing.id, editing);
      else await api.createProxy(editing as any);
      setToast('Proxy saved');
      setEditing(null);
      setShowPassword(false);
      load();
    } catch (e: any) { setToast(e.message); } finally { setBusy(false); }
  };

  const test = async (p: Proxy) => {
    try {
      const r = await api.testProxy(p.id);
      setToast(`${p.name}: ${r.status} (${r.latencyMs ?? '—'} ms)`);
      load();
    } catch (e: any) { setToast(e.message); }
  };

  const remove = async (p: Proxy) => {
    if (!confirm(`Delete proxy "${p.name}"?`)) return;
    try { await api.deleteProxy(p.id); setToast('Deleted'); load(); } catch (e: any) { setToast(e.message); }
  };

  const duplicate = async (p: Proxy) => {
    try { await api.duplicateProxy(p.id); setToast('Duplicated'); load(); } catch (e: any) { setToast(e.message); }
  };

  const toggle = async (p: Proxy) => {
    try { await api.updateProxy(p.id, { enabled: !p.enabled }); load(); } catch (e: any) { setToast(e.message); }
  };

  return (
    <>
      <div className="topbar">
        <h1 className="page-title">Proxies</h1>
        <div className="grow" />
        <button className="btn btn-primary" onClick={() => { setEditing({ enabled: true, port: 8080 }); setShowPassword(false); }}>+ New Proxy</button>
      </div>

      <Card>
        {!proxies ? <Empty text={<Spinner /> as any} /> : proxies.length === 0 ? (
          <Empty text="No proxies configured. Add an HTTP proxy to route crawl traffic (§12)." />
        ) : (
          <table className="table">
            <thead><tr><th>Name</th><th>Host</th><th>Port</th><th>Auth</th><th>Status</th><th>Last Test</th><th>Enabled</th><th style={{ width: 320 }} /></tr></thead>
            <tbody>
              {proxies.map(p => (
                <tr key={p.id}>
                  <td><strong>{p.name}</strong></td>
                  <td className="mono small">{p.host}</td>
                  <td>{p.port}</td>
                  <td>{p.username ? <><span className="mono">{p.username}</span> <span className="muted mono">:{p.hasPassword ? '************' : '—'}</span></> : <span className="muted">None</span>}</td>
                  <td><Badge status={p.status} /></td>
                  <td className="small muted">{p.lastTest ? new Date(p.lastTest).toLocaleString() : '—'}</td>
                  <td><span className={`switch ${p.enabled ? 'on' : ''}`} onClick={() => toggle(p)} /></td>
                  <td>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn btn-sm" onClick={() => test(p)}>Test</button>
                      <button className="btn btn-sm" onClick={() => { setEditing(p); setShowPassword(false); }}>Edit</button>
                      <button className="btn btn-sm" onClick={() => duplicate(p)}>Duplicate</button>
                      <button className="btn btn-sm btn-danger" onClick={() => remove(p)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={!!editing} title={editing?.id ? 'Edit Proxy' : 'New Proxy'} onClose={() => setEditing(null)}>
        <Field label="Name"><input className="input" value={editing?.name || ''} onChange={e => setEditing({ ...editing!, name: e.target.value })} /></Field>
        <div className="field-row">
          <Field label="Hostname"><input className="input mono" value={editing?.host || ''} onChange={e => setEditing({ ...editing!, host: e.target.value })} /></Field>
          <Field label="Port"><input className="input" type="number" value={editing?.port || 8080} onChange={e => setEditing({ ...editing!, port: +e.target.value })} /></Field>
        </div>
        <Field label="Username (optional)"><input className="input" value={editing?.username || ''} onChange={e => setEditing({ ...editing!, username: e.target.value })} /></Field>
        <Field label="Password" hint="Encrypted at rest (AES-256-GCM), never returned by APIs or shown in logs.">
          <div className="row">
            <input className="input" type={showPassword ? 'text' : 'password'} placeholder="************"
              onChange={e => setEditing({ ...editing!, password: e.target.value })} />
            <button className="btn btn-sm" onClick={() => setShowPassword(s => !s)}>{showPassword ? 'Hide' : 'Show'}</button>
          </div>
        </Field>
        <div className="checkbox-row mb">
          <span className={`switch ${editing?.enabled ? 'on' : ''}`} onClick={() => setEditing({ ...editing!, enabled: !editing!.enabled })} />
          <span>Enabled</span>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? <Spinner /> : 'Save'}</button>
        </div>
      </Modal>
    </>
  );
}
