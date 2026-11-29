import { useEffect, useState } from 'react';
import { api } from '../api';
import { Card, Badge, Field, Empty, Modal } from '../components/ui';
import type { User } from '../types';

// Settings (§60): system health/admin (§89), users (§47), notifications (§92),
// webhooks (§93), audit log (§48), system configuration.
export default function Settings({ user, setToast }: { user: User; setToast: (m: string) => void }) {
  const [tab, setTab] = useState<'health' | 'users' | 'notifications' | 'webhooks' | 'audit'>('health');
  const [health, setHealth] = useState<any>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [showNewUser, setShowNewUser] = useState(false);
  const [showNewHook, setShowNewHook] = useState(false);
  const [newUser, setNewUser] = useState({ username: '', password: '', role: 'USER' });
  const [newHook, setNewHook] = useState({ url: '', events: 'crawl.started,crawl.completed,crawl.failed,snapshot.created,deployment.created' });

  const isAdmin = user.role === 'ADMIN';

  const load = async () => {
    try {
      if (tab === 'health') setHealth(await api.settings().catch(() => null) || (await api.dashboard()));
      if (tab === 'users' && isAdmin) setUsers(await api.users());
      if (tab === 'notifications') setNotifications(await api.notifications());
      if (tab === 'webhooks' && isAdmin) setWebhooks(await api.webhooks());
      if (tab === 'audit' && isAdmin) setAudit((await api.audit()).items);
    } catch (e: any) { setToast(e.message); }
  };
  useEffect(() => { load(); }, [tab]);

  const markRead = async (id: string) => { try { await api.markNotificationRead(id); load(); } catch { /* */ } };

  return (
    <>
      <div className="topbar">
        <h1 className="page-title">Settings</h1>
        <div className="grow" />
        <span className="badge">{user.username} · {user.role}</span>
      </div>

      <div className="tabs">
        {[['health', 'System'], ['notifications', 'Notifications'], ['webhooks', 'Webhooks'], ['users', 'Users'], ['audit', 'Audit Log']].map(([k, label]) => (
          <div key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k as any)}>{label}</div>
        ))}
      </div>

      {tab === 'health' && (
        <div className="grid-stats">
          <Card><div className="card-title">Service</div><div className="row"><Badge status="ONLINE" /> <span className="small">API healthy</span></div></Card>
          <Card><div className="card-title">Queue</div><div className="stat-value">{health?.queue?.running ?? 0}<span className="stat-label"> running · {health?.queue?.queued ?? 0} queued</span></div></Card>
          <Card><div className="card-title">Storage</div><div className="stat-value">{health?.storageUsedBytes ? `${(health.storageUsedBytes / 1e9).toFixed(2)} GB` : '—'}</div></Card>
          <Card><div className="card-title">Workers</div><div className="stat-value">{health?.queue?.running ?? 0} / 8<span className="stat-label"> crawler</span></div></Card>
          <Card><div className="card-title">Active Crawls</div><div className="stat-value">{health?.activeCrawls ?? 0}</div></Card>
          <Card><div className="card-title">Snapshots</div><div className="stat-value">{health?.totalSnapshots ?? 0}</div></Card>
        </div>
      )}

      {tab === 'notifications' && (
        <Card title="In-app Notifications (§92)" right={<button className="btn btn-sm" onClick={load}>Refresh</button>}>
          {notifications.length === 0 ? <Empty text="No notifications" /> : notifications.map(n => (
            <div key={n.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div>
                <strong>{n.title}</strong>
                <div className="small muted">{n.message}</div>
              </div>
              <div className="row">
                <span className="small muted">{new Date(n.createdAt).toLocaleString()}</span>
                {!n.read && <button className="btn btn-sm" onClick={() => markRead(n.id)}>Mark read</button>}
              </div>
            </div>
          ))}
        </Card>
      )}

      {tab === 'webhooks' && isAdmin && (
        <Card title="Webhooks (§93)" right={<button className="btn btn-sm btn-primary" onClick={() => setShowNewHook(true)}>+ New Webhook</button>}>
          {webhooks.length === 0 ? <Empty text="No webhooks configured" /> : (
            <table className="table">
              <thead><tr><th>URL</th><th>Events</th><th>Active</th><th /></tr></thead>
              <tbody>
                {webhooks.map(w => (
                  <tr key={w.id}>
                    <td className="mono small">{w.url}</td>
                    <td className="small">{w.events.join(', ')}</td>
                    <td><Badge status={w.active ? 'ONLINE' : 'OFFLINE'} /></td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn btn-sm btn-danger" onClick={async () => { await api.deleteWebhook(w.id); load(); }}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {tab === 'users' && isAdmin && (
        <Card title="Users (§46-47)" right={<button className="btn btn-sm btn-primary" onClick={() => setShowNewUser(true)}>+ New User</button>}>
          <table className="table">
            <thead><tr><th>Username</th><th>Role</th><th>Created</th></tr></thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id}><td>{u.username}</td><td><Badge status={u.role === 'ADMIN' ? 'ACTIVE' : 'CREATED'} /> {u.role}</td><td className="small muted">{new Date(u.createdAt).toLocaleString()}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="small muted mt">Passwords are hashed with Argon2id/scrypt; sessions use secure HTTP-only cookies (§46).</div>
        </Card>
      )}

      {tab === 'audit' && isAdmin && (
        <Card title="Audit Log (§48)">
          {audit.length === 0 ? <Empty text="No audit entries" /> : (
            <table className="table">
              <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead>
              <tbody>
                {audit.map(a => (
                  <tr key={a.id}>
                    <td className="small muted">{new Date(a.timestamp).toLocaleString()}</td>
                    <td>{a.actor || 'system'}</td>
                    <td><span className="badge">{a.action}</span></td>
                    <td className="mono small">{a.target}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      <Modal open={showNewUser} title="New User" onClose={() => setShowNewUser(false)}>
        <Field label="Username"><input className="input" value={newUser.username} onChange={e => setNewUser({ ...newUser, username: e.target.value })} /></Field>
        <Field label="Password"><input className="input" type="password" value={newUser.password} onChange={e => setNewUser({ ...newUser, password: e.target.value })} /></Field>
        <Field label="Role">
          <select className="select" value={newUser.role} onChange={e => setNewUser({ ...newUser, role: e.target.value })}>
            <option value="ADMIN">ADMIN — full system control</option>
            <option value="USER">USER — manage projects</option>
            <option value="VIEWER">VIEWER — read-only</option>
          </select>
        </Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => setShowNewUser(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={async () => {
            try { await api.createUser(newUser); setToast('User created'); setShowNewUser(false); load(); } catch (e: any) { setToast(e.message); }
          }}>Create</button>
        </div>
      </Modal>

      <Modal open={showNewHook} title="New Webhook" onClose={() => setShowNewHook(false)}>
        <Field label="Target URL"><input className="input mono" value={newHook.url} onChange={e => setNewHook({ ...newHook, url: e.target.value })} placeholder="https://hooks.example.com/website-closer" /></Field>
        <Field label="Events (comma-separated)" hint="crawl.started, crawl.completed, crawl.failed, snapshot.created, deployment.created">
          <input className="input mono" value={newHook.events} onChange={e => setNewHook({ ...newHook, events: e.target.value })} />
        </Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => setShowNewHook(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={async () => {
            try {
              await api.createWebhook({ url: newHook.url, events: newHook.events.split(',').map(s => s.trim()).filter(Boolean) });
              setToast('Webhook created'); setShowNewHook(false); load();
            } catch (e: any) { setToast(e.message); }
          }}>Create</button>
        </div>
      </Modal>
    </>
  );
}
